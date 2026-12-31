import type { CardInstance } from './models';

/** The lists of cards put under `host` by effects, in every representation (they normally share one array). */
export function underArrays(host: any): any[][] {
    return [...new Set([host?.meta?.cardsUnder, host?.cardsUnder])].filter(Array.isArray) as any[][];
}

/** The cards `card` was shifted onto, topmost first. */
export function shiftedUnder(card: any): CardInstance[] {
    const found: CardInstance[] = [];
    for (let c = card?.meta?.shiftedUnder; c; c = c.meta?.shiftedUnder) found.push(c);
    return found;
}

/**
 * Every card under this one: those an effect put there, and the characters it was shifted onto, which
 * are cards under it too (rule 5.1.1.6). A card that has left play still says what was under it.
 */
export function cardsUnder(card: any): CardInstance[] {
    const found = new Map<unknown, CardInstance>(); // by id: a serialised state holds each list on its own
    for (const under of [...underArrays(card).flat(), ...shiftedUnder(card)]) found.set(under.instanceId ?? under, under);
    return [...found.values()];
}

export const hasCardUnder = (card: any): boolean => cardsUnder(card).length > 0;

/** An effect with a duration that is on one of the `covered` characters is on `top` from now on (rule 8.10.5). */
export function moveEffect(effect: any, covered: CardInstance[], top: CardInstance): void {
    const isCovered = (id: string) => covered.some(c => c.instanceId === id);
    if (isCovered(effect.targetCardId)) effect.targetCardId = top.instanceId;
    if (effect.targetCardIds?.some(isCovered)) {
        effect.targetCardIds = [...effect.targetCardIds.filter((id: string) => !isCovered(id)), top.instanceId];
    }
}
