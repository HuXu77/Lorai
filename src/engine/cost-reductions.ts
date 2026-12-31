import { describeUnknownKeys, matchesFilter } from './abilities/card-filter';
import type { CostReduction } from './models';

/**
 * Discounts an effect has given a player ("you pay 1 ⬡ less for the next Pirate character you play
 * this turn"). The price and the "used up" check must agree on which cards one covers, so both ask here.
 */

/** Does this discount cover the card, played normally or shifted? A filter that is not understood covers nothing. */
export function costReductionCovers(reduction: CostReduction, card: any, shifting = false): boolean {
    if (reduction.shiftOnly && !shifting) return false;
    const filter = reduction.filter as any;
    if (!filter) return false;
    if (filter === 'all') return true;
    if (typeof filter === 'object' && describeUnknownKeys(filter).length > 0) return false;
    return matchesFilter(card, typeof filter === 'string' ? { cardType: filter } : filter);
}

/** "The next character you play": this is the one, also if it is shifted, sung or free (rule 4.3.6). */
export function spendCostReductions(player: { costReductions?: CostReduction[] }, card: any, shifting = false): void {
    if (!player.costReductions?.length) return;
    player.costReductions = player.costReductions
        .filter(r => r.duration !== 'one_use' || !costReductionCovers(r, card, shifting));
}

/** Every discount an effect hands out is "this turn"; drop what was not used. */
export function expireCostReductions(player: { costReductions?: CostReduction[] }): void {
    player.costReductions = (player.costReductions ?? [])
        .filter(r => !['one_use', 'until_end_of_turn'].includes(r.duration));
}
