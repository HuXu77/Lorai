import { parseCount } from '../conditions/for-each';
import { outcome, when, type Effect } from './whole-bodies';

/**
 * What happens to one chosen card, where the ordinary parsers would read who may be chosen wrongly:
 * "chosen character, item, or location with cost 2 or less" (they saw a character), "chosen opposing
 * character" as something to exert (they saw a subtype), "chosen Robot or Villain character".
 *
 * Read whole or not at all. A target the other parsers do read is left to them.
 */
const KIND = '(?:character|item|location)';
const CHOSEN = new RegExp('^chosen (?<opposing>opposing )?(?<state>damaged |exerted )?(?<subtypes>[A-Z]\\w+(?: or [A-Z]\\w+)* )?'
    + `(?<kinds>${KIND}(?:, ${KIND})*(?:,? or ${KIND})?)(?<mine> of yours)?(?: with cost (?<maxCost>\\d+) or less| with (?<maxStrength>\\d+) ¤ or less)?$`);

interface Chosen { target: any; opposing: boolean; misread: boolean }

/** @param declinable "you may": choosing nothing declines, with no extra yes/no prompt. */
function parseChosen(text: string, declinable: boolean): Chosen | null {
    const g = text.match(CHOSEN)?.groups;
    if (!g) return null;
    const kinds = ['character', 'item', 'location'].filter(kind => g.kinds.includes(kind));
    const subtypes = g.subtypes?.trim().split(' or ') ?? [];
    // No target type means "character or item".
    const anyCard = kinds.join() === 'character,item';
    const opposing = g.opposing && kinds.length === 1 ? 'opposing_' : '';
    const type = anyCard ? 'chosen_card' : `chosen_${opposing}${kinds.join('_or_').replace('_or_item_or_', '_item_or_')}`;
    const filter = {
        ...(anyCard && { type: kinds, zone: 'play' }),
        ...(g.opposing && !opposing && { opposing: true }),
        ...(g.mine && { mine: true }),
        ...(g.state && { [g.state.trim()]: true }),
        ...(subtypes.length === 1 && { subtype: subtypes[0] }),
        ...(subtypes.length > 1 && { subtypes }),
        ...(g.maxCost && { maxCost: Number(g.maxCost) }),
        ...(g.maxStrength && { maxStrength: Number(g.maxStrength) }),
    };
    return {
        target: { type, ...(Object.keys(filter).length > 0 && { filter }), ...(declinable && { upTo: true }) },
        opposing: !!g.opposing,
        misread: kinds.length > 1 || subtypes.length > 1 || !!g.maxStrength,
    };
}

const CANT_READY: Effect = { type: 'cant_ready', target: { type: 'same_target' }, duration: 'next_turn_start' };

/** One sentence. Each pattern's last group is the target. */
const SENTENCES: [RegExp, (target: any, m: RegExpMatchArray) => Effect][] = [
    [/^deal (\d+) damage to (.+)$/i, (target, m) => ({ type: 'damage', amount: Number(m[1]), target })],
    [/^remove up to (\d+) damage from (.+)$/i, (target, m) => ({ type: 'heal', amount: Number(m[1]), target })],
    [/^return (.+) to their player's hand$/i, target => ({ type: 'return_to_hand', target })],
    [/^banish (.+)$/i, target => ({ type: 'banish', target })],
    [/^exert (.+)$/i, target => ({ type: 'exert', target })],
    [/^shuffle (.+) into their player's deck$/i, target => ({ type: 'shuffle_into_deck', target })],
    [/^put (.+) into (?:its|their) player's inkwell facedown and exerted$/i,
        target => ({ type: 'put_into_inkwell', target, exerted: true })],
];

/** What another sentence says about the card, or besides it. */
const OTHERS: [RegExp, (m: RegExpMatchArray) => Effect][] = [
    [/^draw a card$/i, () => ({ type: 'draw', amount: 1 })],
    [/^(?:they|it) can't ready at the start of (?:their|its) next turn$/i, () => CANT_READY],
    [/^that player draws (\d+) cards$/i,
        m => ({ type: 'for_owner_of', step: 'chosen', effect: { type: 'draw', amount: Number(m[1]) } })],
];

/** "Deal 1 damage to chosen opposing character, gain 1 lore, and draw a card": what may follow a comma. */
const ALSO: [RegExp, (m: RegExpMatchArray) => Effect][] = [
    [/^gain (\d+) lore$/i, m => ({ type: 'gain_lore', amount: Number(m[1]) })],
    [/^draw a card$/i, () => ({ type: 'draw', amount: 1 })],
];

function firstMatch<T>(table: [RegExp, (m: RegExpMatchArray) => T][], text: string): T | null {
    for (const [pattern, build] of table) {
        const m = text.match(pattern);
        if (m) return build(m);
    }
    return null;
}

/** @returns the effect, and whether only this file reads its target right. */
function parseSentence(sentence: string): { effects: Effect[]; ours: boolean } | null {
    const other = firstMatch(OTHERS, sentence);
    if (other) return { effects: [other], ours: other === CANT_READY };

    // "… to gain 2 lore": only if the banish happened
    const [, may, rest, reward] = sentence.match(/^(you may )?(.*?)(?: to gain (\d+) lore)?$/is)!;
    for (const [pattern, build] of SENTENCES) {
        const m = rest.match(pattern);
        const chosen = m && parseChosen(m[m.length - 1], !!may);
        if (!chosen) continue;
        const effect = build(chosen.target, m);
        if (reward && effect.type !== 'banish') return null;
        return {
            effects: [effect, ...(reward ? [when(outcome('banished'), { type: 'gain_lore', amount: Number(reward) })] : [])],
            ours: chosen.misread || (chosen.opposing && effect.type === 'exert'),
        };
    }
    return null;
}

export function parseChosenCards(text: string): Effect[] | null {
    const plain = text.trim().replace(/’/g, "'").replace(/\.$/, '');

    // Elinor - Renowned Diplomat
    const list = plain.match(/^([^,.]+), ([^,.]+), and ([^,.]+)$/);
    if (list) {
        const first = parseSentence(list[1]);
        const also = [firstMatch(ALSO, list[2]), firstMatch(ALSO, list[3])];
        return first && also.every(Boolean) ? [...first.effects, ...also] : null;
    }
    // Miracle Candle
    const both = plain.match(/^(gain \d+ lore) and (remove up to .+)$/i);
    if (both) {
        const heal = parseSentence(both[2]);
        return heal && [firstMatch(ALSO, both[1]), ...heal.effects];
    }
    // Sabotage
    if (/^banish chosen item or location and all other items or locations with the same name$/i.test(plain)) {
        return [
            { type: 'banish', target: { type: 'chosen_item_or_location' } },
            ...['all_items', 'all_locations'].map(type => ({ type: 'banish', target: { type, filter: { sameNameAs: 'chosen' } } })),
        ];
    }
    // Treasure Mountain - Azurite Sea Island
    const perHere = plain.match(/^deal damage to (chosen .+) equal to the number of (character)s here$/i);
    if (perHere) {
        const chosen = parseChosen(perHere[1], false);
        return chosen && [{ type: 'damage', amount: { type: 'per', each: 1, count: parseCount(`${perHere[2]} here`) }, target: chosen.target }];
    }

    const sentences = plain.split('. ').map(parseSentence);
    if (!sentences.every(Boolean) || !sentences.some(sentence => sentence!.ours)) return null;
    return sentences.flatMap(sentence => sentence!.effects);
}
