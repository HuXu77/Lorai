import { AbilityDefinition, Card, GameEvent, generateAbilityId } from '../parser-utils';
import { parseStaticEffects } from '../static-effect-parser';
import { parseClause } from '../../conditions';

/**
 * "When(ever) <something happens>, <effect>" for the triggers no pattern lists as a whole.
 *
 * The pattern table pairs one wording of a trigger with one wording of an effect. This reads the
 * trigger as a subject ("one of your other Toy characters") and what happens to it ("is banished"),
 * so a new combination needs no new pattern. A clause it does not fully understand is refused: a
 * trigger with part of its condition missing fires when it should not.
 */
interface Trigger {
    event: GameEvent;
    triggerFilter: Record<string, any>;
    eventConditions?: any[];
}

/** Ink colours look like subtypes: "your other Emerald characters". */
const INKS = /^(?:Amber|Amethyst|Emerald|Ruby|Sapphire|Steel)$/;

const SUBJECT = new RegExp(
    '^(?:(?<yours>(?:one|one or more) of your )(?<yourOther>other )?|(?<opposing>an opposing )|(?<another>another )|an? )'
    + '(?<subtype>[A-Z][\\w\'’-]*(?: [A-Z][\\w\'’-]*)* )?'
    + '(?<type>character|item|location)s?(?<ofYours> of yours)?'
    + '(?: with (?:cost (?<maxCost>\\d+) or less|(?<minStrength>\\d+) ¤ or more))?$');

/** A subject as a filter on the event's card. */
function parseSubject(text: string): Record<string, any> | null {
    if (/^(?:this (?:character|item|location|card)|he|she|they|it)$/i.test(text)) return { target: 'self' };
    const g = text.match(SUBJECT)?.groups;
    if (!g) return null;
    const kind = g.subtype?.trim();
    return {
        cardType: g.type,
        ...((g.yours || g.ofYours) && { owner: 'self' }),
        ...(g.opposing && { owner: 'opponent' }),
        ...((g.yourOther || g.another) && { other: true }),
        ...(kind && { [INKS.test(kind) ? 'color' : 'subtype']: kind }),
        ...(g.maxCost && { maxCost: Number(g.maxCost) }),
        ...(g.minStrength && { minStrength: Number(g.minStrength) }),
    };
}

const HERE = [{ type: 'while_here' }];

/** What happens to the subject. */
const HAPPENS: [RegExp, GameEvent, Record<string, any>?, any[]?][] = [
    [/ is banished$/, GameEvent.CARD_BANISHED],
    [/ is banished while here$/, GameEvent.CARD_BANISHED, {}, HERE],
    [/ is banished in a challenge$/, GameEvent.CHARACTER_BANISHED_IN_CHALLENGE],
    [/ is challenged and banished$/, GameEvent.CHARACTER_CHALLENGED_AND_BANISHED],
    [/ banishes (?:a|another) character in a challenge$/, GameEvent.CHALLENGE_BANISH],
    [/ (?:takes|is dealt) damage$| is damaged$/, GameEvent.CHARACTER_DAMAGED],
    [/ (?:exerts|becomes exerted|is exerted)$/, GameEvent.CARD_EXERTED],
    [/ enters play exerted$/, GameEvent.CARD_ENTERS_PLAY, { exerted: true }],
    [/ challenges another character$/, GameEvent.CARD_CHALLENGES],
    [/^you ready this character$/, GameEvent.CARD_READIED],
    [/ quests$/, GameEvent.CARD_QUESTED],
    [/ moves here$/, GameEvent.CARD_MOVED_TO_LOCATION, { destination: 'self' }],
    [/ moves to a location$/, GameEvent.CARD_MOVED_TO_LOCATION],
];

/** What a player does. The subject, if any, is the captured group. */
const YOU: [RegExp, GameEvent, Record<string, any>][] = [
    [/^(?:a card is put|you put a card) into your inkwell$/, GameEvent.CARD_INKED, { player: 'self' }],
    [/^a card leaves your discard$/, GameEvent.CARD_LEFT_DISCARD, { player: 'self' }],
    [/^you draw a card$/, GameEvent.CARD_DRAWN, { player: 'self' }],
    [/^you remove (?:1 or more )?damage from (.+)$/, GameEvent.CARD_HEALED, { by: 'self' }],
    [/^you move (.+) here$/, GameEvent.CARD_MOVED_TO_LOCATION, { player: 'self', destination: 'self' }],
];

function parseTrigger(clause: string): Trigger | null {
    // One event per singer, but one trigger however many of them there are.
    const sung = clause.match(/^(one or more of your .+) sings? a song$/);
    if (sung) {
        const subject = parseSubject(sung[1]);
        return subject && { event: GameEvent.CARD_SINGS_SONG, triggerFilter: { ...subject, oncePerSong: true } };
    }
    for (const [pattern, event, filter] of YOU) {
        const m = clause.match(pattern);
        if (!m) continue;
        const subject = m[1] ? parseSubject(m[1]) : {};
        return subject && { event, triggerFilter: { ...subject, ...filter } };
    }
    for (const [pattern, event, filter, eventConditions] of HAPPENS) {
        const m = clause.match(pattern);
        if (!m) continue;
        const subject = parseSubject(clause.slice(0, m.index) || 'this character');
        return subject && { event, triggerFilter: { ...subject, ...filter }, ...(eventConditions && { eventConditions }) };
    }
    return null;
}

/** Effects whose text `parseStaticEffects` reads only in part. Whole texts only. */
const EFFECTS: [RegExp, (m: RegExpMatchArray) => any[]][] = [
    [/^this character gains Resist \+(\d+) until the start of your next turn$/i, m => [
        { type: 'grant_keyword', keyword: 'Resist', amount: Number(m[1]), target: { type: 'self' }, duration: 'next_turn_start' },
    ]],
    [/^chosen character of yours gains (\w+) until the start of your next turn$/i, m => [
        { type: 'grant_keyword', keyword: m[1], target: { type: 'chosen_character', filter: { mine: true } }, duration: 'next_turn_start' },
    ]],
    [/^you may ready a character here\. If you do, they can't quest for the rest of this turn$/i, () => [
        { type: 'ready', target: { type: 'chosen_character', filter: { at_location: 'self' } }, optional: true },
        { type: 'restriction', restriction: 'cant_quest', target: { type: 'same_target' }, duration: 'turn' },
    ]],
    [/^(chosen opposing character|chosen character|each opposing character) gets -(\d+) ¤ until the start of your next turn$/i, m => [{
        type: 'modify_stats', stat: 'strength', amount: -Number(m[2]), duration: 'next_turn_start',
        target: { type: { 'chosen character': 'chosen_character', 'each opposing character': 'all_opposing_characters' }[m[1].toLowerCase()] ?? 'chosen_opposing_character' },
    }]],
    [/^each opponent chooses and banishes one of their characters$/i, () => [{ type: 'opponent_choice_banish', amount: 1 }]],
    [/^you may return chosen character to their player's hand$/i, () => [
        { type: 'return_to_hand', target: { type: 'chosen_character' }, optional: true },
    ]],
    [/^you may return chosen character, item, or location with cost (\d+) or less to their player's hand, then that player draws a card$/i, m => [
        { type: 'return_to_hand', target: { type: 'chosen_character_item_or_location', filter: { maxCost: Number(m[1]) } }, optional: true },
        { type: 'for_owner_of', step: 'returned', effect: { type: 'draw', amount: 1 } },
    ]],
    [/^gain (\d+) lore for each other (un)?damaged character you have in play$/i, m => [{
        type: 'for_each',
        variable: 'character',
        in: { type: 'all_characters', filter: { mine: true, other: true, damaged: !m[2] } },
        effect: { type: 'gain_lore', amount: Number(m[1]) },
    }]],
    [/^gain 1 lore for each 1 damage removed$/i, () => [
        { type: 'gain_lore', amount: { type: 'variable', name: 'damage_removed' } },
    ]],
    [/^you may draw a card for each card that was under them$/i, () => [
        { type: 'draw', amount: { type: 'variable', name: 'cards_under' }, optional: true },
    ]],
    [/^you may put the top card of your deck into your inkwell facedown\. Then, put this card into your inkwell facedown$/i, () => [
        { type: 'put_into_inkwell', target: { type: 'top_card_of_deck' }, exerted: false, optional: true },
        { type: 'put_into_inkwell', target: { type: 'self' } },
    ]],
    [/^you may exert chosen character\. If you do and you have a character named (\w+) in play, the chosen character can't ready at the start of their next turn$/i, m => [
        { type: 'exert', target: { type: 'chosen_character' }, optional: true },
        {
            type: 'conditional',
            condition: { type: 'gate', gate: parseClause(`you have a character named ${m[1]} in play`) },
            effect: { type: 'cant_ready', target: { type: 'same_target' }, duration: 'next_turn_start' },
        },
    ]],
];

/** `parseStaticEffects` reads the reward and drops the price: "… unless their player pays 1 ⬡". */
const HAS_A_PRICE = /\bunless\b|\bbanish this \w+ to\b/i;

/** The effects of a text in the table above, or null. */
function knownEffects(text: string): any[] | null {
    for (const [pattern, build] of EFFECTS) {
        const m = text.replace(/\.$/, '').match(pattern);
        if (m) return build(m);
    }
    return null;
}

/**
 * @param onlyKnown refuse effects that are not in the table above, for the caller that tries this
 *   before the pattern table.
 */
export function parseEventClause(text: string, card: Card, rawText: string, onlyKnown = false): AbilityDefinition | null {
    const m = text.match(/^when(?:ever)? ([^,.]+), (.+)$/i);
    const trigger = m && parseTrigger(m[1]);
    if (!trigger) return null;
    const effects = knownEffects(m[2]) ?? (onlyKnown || HAS_A_PRICE.test(m[2]) ? [] : parseStaticEffects(m[2]));
    if (effects.length === 0) return null;
    return { id: generateAbilityId(), cardId: card.id.toString(), type: 'triggered', ...trigger, effects, rawText } as any;
}
