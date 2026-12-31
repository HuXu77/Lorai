import { describeCards } from './pattern-matchers';

/**
 * "Each opponent chooses and banishes one of their characters", "The opposing players together choose
 * one of your items and banish it": written as what the opponent does, so that they are asked.
 */
const WHO = '(?:each (?:opponent|opposing player|Illumineer)|chosen opponent|the opposing players together)';
const CHOICE = new RegExp(`^${WHO} chooses?(?: and (banishes|exerts))? (?:one of (their|your) ([^.]+?)|an? ([^.]+?) of theirs)`
    + '(?: and (?:(banish(?:es)?) it|(returns) that card to their hand|(deals) (\\d+) damage to them))?'
    + "(\\. (?:Those characters|They) can['’]t ready at the start of their next turn)?\\.?$", 'i');
const KEEP_ONE = new RegExp(`^${WHO} chooses one of their (characters, items, or locations)\\. Then, (?:Jafar )?banish(?:es)? all other opposing characters, items, and locations\\.?$`, 'i');

const EFFECTS: Record<string, string> = { banish: 'banish', banishes: 'banish', exerts: 'exert', returns: 'return_to_hand', deals: 'damage' };

/** One of the opponent's own cards, or of yours: both as the opponent sees them. */
function target(words: string, yours: boolean): any {
    const { cardType, ...rest } = describeCards(words.replace(/s\b/g, ''));
    const filter = { ...rest, ...(yours ? { opposing: true } : { mine: true }) };
    return Array.isArray(cardType) ? { type: 'chosen_permanent', filter: { ...filter, cardType } } : { type: `chosen_${cardType}`, filter };
}

export function parseOpponentChoice(text: string): any[] | null {
    const sentence = text.trim();
    const opponentDoes = (effects: any[]) =>
        [{ type: 'opponent_does', effect: effects.length === 1 ? effects[0] : { type: 'sequence', effects } }];

    const keep = sentence.match(KEEP_ONE); // Cataclysmic Cyclone
    if (keep) {
        const kept = target(keep[1], false);
        return opponentDoes([
            { type: 'choose_target', target: kept },
            { type: 'banish', target: { type: 'all_cards', filter: { ...kept.filter, notChosenBefore: true } } },
        ]);
    }

    if (/^each Illumineer chooses and discards a card\.?$/i.test(sentence)) { // The Sultan - Spectral Ruler
        return [{ type: 'opponent_discard_choice', amount: 1, target: { type: 'each_opponent' } }];
    }

    const m = sentence.match(CHOICE);
    const type = m && EFFECTS[(m[1] ?? m[5] ?? m[6] ?? m[7] ?? '').toLowerCase()];
    if (!m || !type) return null;
    // Metal Scorpion: "one of their characters, one of their items, and one of their locations"
    const effects: any[] = (m[3] ?? m[4]).split(/,? (?:and )?one of their /i).map(words =>
        ({ type, ...(m[8] && { amount: Number(m[8]) }), target: target(words, m[2]?.toLowerCase() === 'your') }));
    if (m[9]) effects.push({ type: 'cant_ready', target: { type: 'same_target' } });
    return opponentDoes(effects);
}
