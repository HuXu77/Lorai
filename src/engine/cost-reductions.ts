import { matchesFilter } from './abilities/card-filter';
import type { CostReduction } from './models';

/**
 * Discounts an effect has given a player ("you pay 1 ⬡ less for the next Pirate character you play
 * this turn"). The price and the "used up" check must agree on which cards one covers, so both ask here.
 */

type StoredFilter = string | { cardType?: string; cardTypes?: string[]; subtype?: string; target?: string } | undefined;

/** The parser leaves "the next" in the subtype: "the next", "the next pirate", "the next princess or queen". */
function subtypesOf(raw?: string): string[] {
    const words = (raw ?? '').replace(/^the next\b/i, '').trim();
    return words ? words.split(/\s+or\s+/i) : [];
}

export function isNextCardFilter(filter: unknown): boolean {
    return typeof filter === 'object' && (filter as any)?.target === 'next_card';
}

/** Does this discount cover the card? A filter that is not understood covers nothing. */
export function costReductionCovers(reduction: CostReduction, card: any): boolean {
    const filter = reduction.filter as StoredFilter;
    if (!filter) return false;
    if (typeof filter === 'string') {
        return filter.toLowerCase() === 'all' || matchesFilter(card, { cardType: filter });
    }
    const types = filter.cardTypes ?? (filter.cardType ? [filter.cardType] : []);
    if (types.length === 0) return false;
    const subtypes = subtypesOf(filter.subtype);
    return types.some(cardType => matchesFilter(card, { cardType }))
        && (subtypes.length === 0 || subtypes.some(subtype => matchesFilter(card, { subtype })));
}

/** Every discount an effect hands out is "this turn"; drop what was not used. */
export function expireCostReductions(player: { costReductions?: CostReduction[] }): void {
    player.costReductions = (player.costReductions ?? [])
        .filter(r => !['one_use', 'until_end_of_turn'].includes(r.duration));
}
