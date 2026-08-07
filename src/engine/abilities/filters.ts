/**
 * Filter utilities for card matching.
 *
 * ⚠️ This was once a third, independent filter implementation understanding only `cardType`
 * and `subtype` — and matching `subtype` case-SENSITIVELY, unlike the other two. It is now a
 * thin alias over the single predicate in `card-filter.ts`.
 *
 * Do not add matching logic here. `no-duplicate-filters.test.ts` will fail.
 */
import { matchesFilter } from './card-filter';

/** @deprecated Prefer importing `matchesFilter` from './card-filter' directly. */
export function matchesCardFilter(
    card: any,
    filter: { cardType?: string; subtype?: string } | any
): boolean {
    return matchesFilter(card, filter);
}
