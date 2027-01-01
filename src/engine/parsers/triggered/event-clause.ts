import { AbilityDefinition, Card, GameEvent, generateAbilityId } from '../parser-utils';
import { parseStaticEffects, parseTemporaryKeywords } from '../static-effect-parser';
import { parseGift } from '../character-changes';
import { parseNameAndReveal } from '../name-and-reveal';
import { parseChosenCards } from '../chosen-cards';
import { parseCardBody } from '../whole-bodies';
import { parseSteps } from '../steps';
import { parseClause } from '../../conditions';
import { describeExactly } from '../pattern-matchers';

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
    oncePerTurn?: boolean;
}

/** Ink colours look like subtypes: "your other Emerald characters". */
const INKS = /^(?:Amber|Amethyst|Emerald|Ruby|Sapphire|Steel)$/;

const SUBJECT = new RegExp(
    '^(?:(?<yours>(?:one|one or more) of your )(?<yourOther>other )?|(?<opposing>an opposing )|(?<another>another )|an? )'
    + '(?<subtype>[A-Z][\\w\'’-]*(?: [A-Z][\\w\'’-]*)* )?'
    + '(?<type>character|item|location)s?(?<ofYours> of yours)?'
    + '(?: named (?<name>[A-Z]\\w+))?(?: with (?:cost (?<maxCost>\\d+) or less|(?<minStrength>\\d+) ¤ or more|(?<keyword>[A-Z]\\w+)))?$');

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
        ...(g.name && { name: g.name }),
        ...(g.maxCost && { maxCost: Number(g.maxCost) }),
        ...(g.minStrength && { minStrength: Number(g.minStrength) }),
        ...(g.keyword && { keyword: g.keyword }),
    };
}

const HERE = [{ type: 'while_here' }];
const YOUR_TURN = [{ type: 'during_your_turn' }];

/** What happens to the subject. */
const HAPPENS: [RegExp, GameEvent, Record<string, any>?, any[]?][] = [
    [/ is banished$/, GameEvent.CARD_BANISHED],
    [/ is banished while here$/, GameEvent.CARD_BANISHED, {}, HERE],
    [/ leaves play$/, GameEvent.CARD_LEAVES_PLAY],
    [/ is banished in a challenge$/, GameEvent.CHARACTER_BANISHED_IN_CHALLENGE],
    [/ is banished in a challenge while here$/, GameEvent.CHARACTER_BANISHED_IN_CHALLENGE, {}, HERE],
    [/ is challenged and banished$/, GameEvent.CHARACTER_CHALLENGED_AND_BANISHED],
    [/ banishes (?:a|another) character in a challenge$/, GameEvent.CHALLENGE_BANISH],
    [/ banishes another character in a challenge during your turn$/, GameEvent.CHALLENGE_BANISH, {}, YOUR_TURN],
    [/ deals damage to another character in a challenge$/, GameEvent.CARD_DEALS_DAMAGE],
    [/ (?:takes|is dealt) damage$| is damaged$/, GameEvent.CHARACTER_DAMAGED],
    [/ (?:exerts|becomes exerted|is exerted)$/, GameEvent.CARD_EXERTED],
    [/ enters play exerted$/, GameEvent.CARD_ENTERS_PLAY, { exerted: true }],
    [/ challenges another character$/, GameEvent.CARD_CHALLENGES],
    [/ challenges another character while here$/, GameEvent.CARD_CHALLENGES, {}, HERE],
    [/ is challenged$/, GameEvent.CARD_CHALLENGED],
    [/ is chosen for an action or an item['’]s ability$/, GameEvent.CARD_CHOSEN, { chosenFor: ['Action', 'Item'] }],
    [/^you ready this character$/, GameEvent.CARD_READIED],
    [/ quests$/, GameEvent.CARD_QUESTED],
    [/ sings a song$/, GameEvent.CARD_SINGS_SONG],
    [/ sings a song with Sing Together$/, GameEvent.CARD_SINGS_SONG, { singTogether: true }],
    [/ quests while here$/, GameEvent.CARD_QUESTED, { at_location: 'self' }],
    [/ moves here$/, GameEvent.CARD_MOVED_TO_LOCATION, { destination: 'self' }],
    [/ moves to a location$/, GameEvent.CARD_MOVED_TO_LOCATION],
];

/** What a player does. The subject, if any, is the captured group. */
const YOU: [RegExp, GameEvent, Record<string, any>][] = [
    [/^(?:a card is put|you put a card) into your inkwell$/, GameEvent.CARD_INKED, { player: 'self' }],
    [/^a card leaves your discard$/, GameEvent.CARD_LEFT_DISCARD, { player: 'self' }],
    [/^you discard (.+) card$/, GameEvent.CARD_DISCARDED, { player: 'self' }],
    [/^you put a card under (.+)$/, GameEvent.CARD_PUT_UNDER, { player: 'self' }],
    [/^you use the Boost ability of (.+)$/, GameEvent.BOOST_USED, { player: 'self' }],
    [/^you put 1 or more cards into your discard from your deck$/, GameEvent.CARDS_MILLED, { player: 'self', milled: 'mine' }],
    [/^this card is put into your discard from your deck$/, GameEvent.CARDS_MILLED, { milled: 'self' }],
    [/^you remove an ink drop$/, GameEvent.INK_DROPS_REMOVED, { player: 'self' }],
    [/^you draw a card$/, GameEvent.CARD_DRAWN, { player: 'self' }],
    [/^you remove (?:1 or more )?damage from (.+)$/, GameEvent.CARD_HEALED, { by: 'self' }],
    [/^you move (.+) here$/, GameEvent.CARD_MOVED_TO_LOCATION, { player: 'self', destination: 'self' }],
];

export function parseTrigger(clause: string): Trigger | null {
    // Héctor Rivera - Worldwide Sensation
    const first = clause.match(/^(.+ sings a song) for the first time each turn$/);
    const each = first && parseTrigger(first[1]);
    if (each) return { ...each, oncePerTurn: true };
    if (/^at the start of your turn$/i.test(clause)) {
        return { event: GameEvent.TURN_START, triggerFilter: {}, eventConditions: YOUR_TURN };
    }
    if (/^you play this (?:character|item)$/i.test(clause)) {
        return { event: GameEvent.CARD_PLAYED, triggerFilter: { target: 'self' } };
    }
    if (/^you shift a character on top of this character$/i.test(clause)) {
        return { event: GameEvent.CARD_PLAYED, triggerFilter: { playedOn: 'self' } };
    }
    if (/^one of your actions deals damage to an opposing character$/i.test(clause)) {
        return { event: GameEvent.CHARACTER_DAMAGED, triggerFilter: { cardType: 'character', owner: 'opponent', dealtBy: 'action' } };
    }
    // Before the damage of the challenge. The event's card is the one that is challenged.
    if (/^an opposing character challenges$/i.test(clause)) {
        return { event: GameEvent.CARD_CHALLENGED, triggerFilter: { owner: 'self' } };
    }
    if (clause === 'you play this or another item') return { event: GameEvent.CARD_PLAYED, triggerFilter: { cardType: 'item', owner: 'self' } };
    // Only for a card that is an X character itself, so that "this" adds nothing.
    const played = clause.match(/^you play this or another ([A-Z]\w+) character$/);
    if (played) {
        return { event: GameEvent.CARD_PLAYED, triggerFilter: { cardType: 'character', owner: 'self', subtype: played[1] } };
    }
    // One event per singer, but one trigger however many of them there are.
    const sung = clause.match(/^(one or more of your .+) sings? a song$/);
    if (sung) {
        const subject = parseSubject(sung[1]);
        return subject && { event: GameEvent.CARD_SINGS_SONG, triggerFilter: { ...subject, oncePerSong: true } };
    }
    const paid = clause.match(/^you pay (\d+) ⬡ or less to play an? (card|non-character|character|action|item|location)$/);
    if (paid) {
        const cardType = paid[2] === 'non-character' ? 'non_character' : paid[2];
        return { event: GameEvent.CARD_PLAYED, triggerFilter: { player: 'self', maxCostPaid: Number(paid[1]), ...(cardType !== 'card' && { cardType }) } };
    }
    if (/^you play a location$/i.test(clause)) return { event: GameEvent.CARD_PLAYED, triggerFilter: { cardType: 'location', owner: 'self' } };
    const theirs = clause.match(/^an opponent plays (.+)$/);
    if (theirs) {
        const subject = parseSubject(theirs[1]);
        return subject && { event: GameEvent.CARD_PLAYED, triggerFilter: { ...subject, player: 'opponent' } };
    }
    for (const [pattern, event, filter] of YOU) {
        const m = clause.match(pattern);
        if (!m) continue;
        const subject = m[1] ? parseSubject(m[1]) : {};
        return subject && { event, triggerFilter: { ...subject, ...filter } };
    }
    const challenge = clause.match(/^(.+) challenges (?:a|an|another) (.+)$/);
    const challenged = challenge && !/ while here$/.test(clause) && challenge[2] !== 'character' && describeExactly(challenge[2]);
    if (challenged) {
        const subject = parseSubject(challenge[1]);
        const challenger = subject?.target === 'self' ? { source: 'self' } : subject;
        return challenger && { event: GameEvent.CARD_CHALLENGES, triggerFilter: { ...challenger, target: challenged } };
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
    [/^this character gains (\w+) until the start of your next turn$/i, m => [
        { type: 'grant_keyword', keyword: m[1], target: { type: 'self' }, duration: 'next_turn_start' },
    ]],
    [/^chosen opposing character gains Reckless during their next turn$/i, () => [
        // It lasts until your next turn starts, which is when their next turn is over.
        { type: 'grant_keyword', keyword: 'Reckless', target: { type: 'chosen_opposing_character' }, duration: 'next_turn_start' },
    ]],
    [/^(exert|banish) chosen damaged character$/i, m => [
        { type: m[1].toLowerCase(), target: { type: 'chosen_character', filter: { damaged: true } } },
    ]],
    [/^[Dd]eal (\d+) damage to chosen ([A-Z]\w+) character$/, m => [
        { type: 'damage', amount: Number(m[1]), target: { type: 'chosen_character', filter: { subtype: m[2] } } },
    ]],
    [/^(you may )?deal (\d+) damage to (?:that|the (challenging)) character$/i, m => [{
        type: 'damage', amount: Number(m[2]), target: { type: m[3] ? 'challenging_character' : 'trigger_card' }, ...(m[1] && { optional: true }),
    }]],
    [/^deal (\d+) damage to each of your other characters$/i, m => [
        { type: 'damage', amount: Number(m[1]), target: { type: 'all_characters', filter: { mine: true, other: true } } },
    ]],
    [/^put (\d+) damage counters? on (?:all opposing characters|each opposing character)$/i, m => [
        { type: 'put_damage_counter', amount: Number(m[1]), target: { type: 'all_opposing_characters' } },
    ]],
    [/^banish all opposing (item|location)s$/i, m => [
        { type: 'banish', target: { type: `all_${m[1].toLowerCase()}s`, filter: { opposing: true } } },
    ]],
    [/^(you may )?return that card to your hand$/i, m => [
        { type: 'return_to_hand', target: { type: 'trigger_card' }, ...(m[1] && { optional: true }) },
    ]],
    [/^(you may )?remove up to (\d+) damage from them$/i, m => [
        { type: 'heal', amount: Number(m[2]), target: { type: 'trigger_card' }, ...(m[1] && { optional: true }) },
    ]],
    [/^you may exert chosen opposing character\. That character can't ready at the start of their next turn unless they're at a location$/i, () => [
        { type: 'exert', target: { type: 'chosen_opposing_character', upTo: true } },
        {
            type: 'cant_ready', target: { type: 'same_target' }, duration: 'next_turn_start',
            whileCondition: parseClause('unless this character is at a location'),
        },
    ]],
    [/^play a character with the same name as this character for free$/i, () => [
        { type: 'play_for_free', target: { type: 'card_from_hand', filter: { name: 'same_name_as_self' } } },
    ]],
    [/^each opponent loses (\d+) lore and you gain (\d+) lore$/i, m => [
        { type: 'lore_loss', amount: Number(m[1]), target: { type: 'all_opponents' } },
        { type: 'gain_lore', amount: Number(m[2]) },
    ]],
    [/^each player chooses and discards a card$/i, () => [
        { type: 'choose_and_discard', amount: 1 },
        { type: 'opponent_does', effect: { type: 'choose_and_discard', amount: 1 } },
    ]],
    [/^you may return chosen character of yours to your hand$/i, () => [
        { type: 'return_to_hand', target: { type: 'chosen_character', filter: { mine: true } }, optional: true },
    ]],
    [/^exert chosen opposing item\. It can't ready at the start of its next turn$/i, () => [
        { type: 'exert', target: { type: 'chosen_opposing_item' } },
        { type: 'cant_ready', target: { type: 'same_target' }, duration: 'next_turn_start' },
    ]],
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
    [/^return this character to your hand$/i, () => [{ type: 'return_to_hand', target: { type: 'self' } }]],
    [/^you may ready (?:him|her)$/i, () => [{ type: 'ready', target: { type: 'self' }, optional: true }]],
    [/^exert all opposing characters$/i, () => [{ type: 'exert', target: { type: 'all_opposing_characters' } }]],
    [/^you may return chosen character to their player's hand$/i, () => [
        { type: 'return_to_hand', target: { type: 'chosen_character' }, optional: true },
    ]],
    [/^return chosen character, item, or location with cost (\d+) or less to their player's hand$/i, m => [
        { type: 'return_to_hand', target: { type: 'chosen_character_item_or_location', filter: { maxCost: Number(m[1]) } } },
    ]],
    [/^put up to (\d+) cards from chosen player['’]s discard on the bottom of their deck in any order$/i, m => [
        { type: 'discard_to_deck_bottom', amount: Number(m[1]) },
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

/** "[You may] [pay 2 ⬡ to] choose one: • X. • Y. • Z." Null unless every mode is understood. */
function parseModes(text: string): any[] | null {
    const m = text.match(/^(you may )?(?:pay (\d+) ⬡ to )?choose one: •(.+)$/i);
    if (!m) return null;
    const options = m[3].split('•').map(mode => mode.trim())
        .map(mode => ({ text: mode, effects: parseChosenCards(mode) ?? parseCardBody(mode) ?? parseSteps(mode) ?? knownEffects(mode) ?? parseStaticEffects(mode) }));
    if (options.length < 2 || options.some(option => option.effects.length === 0)) return null;
    const optional = m[1] && { optional: true };
    const modes = { type: 'choose_one', options };
    return [m[2] ? { type: 'pay_to_resolve', cost: Number(m[2]), effect: modes, ...optional } : { ...modes, ...optional }];
}

/** The effects of a text that is understood as a whole, or null. */
export function knownEffects(text: string): any[] | null {
    const unresisted = text.match(/^(deal .+?)\. This damage can't be reduced by Resist\.?$/i);
    if (unresisted) return parseStaticEffects(unresisted[1]).map(effect => ({ ...effect, ignoresResist: true }));
    const whole = parseModes(text) ?? parseNameAndReveal(text);
    if (whole) return whole;
    const gift = parseGift(text);
    if (gift) return gift;
    const keywords = parseTemporaryKeywords(text);
    if (keywords.length > 0) return keywords;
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
    const m = text.match(/^(?:when(?:ever)? |(?=at the start of))([^,.]+), (.+)$/i);
    const trigger = m && parseTrigger(m[1]);
    if (!trigger) return null;
    const effects = knownEffects(m[2]) ?? (onlyKnown || HAS_A_PRICE.test(m[2]) ? [] : parseStaticEffects(m[2]));
    if (effects.length === 0) return null;
    return { id: generateAbilityId(), cardId: card.id.toString(), type: 'triggered', ...trigger, effects, rawText } as any;
}
