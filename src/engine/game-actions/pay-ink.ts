import type { TurnManager } from '../actions';
import { CardInstance, ChoiceType } from '../models';
import type { PlayerState } from '../state';
import { describeInkDrops, inkDrops, removeInkDrops } from '../effects/ink-drops';

/** What a cost was paid with. */
export interface Payment { ink: number; drops: number }

/** What the payment is for, shown with the question. */
export interface PaidFor { card?: CardInstance; abilityName?: string; abilityText?: string }

export const readyInk = (player: Pick<PlayerState, 'inkwell'>): number => player.inkwell.filter(card => card.ready).length;

/** What the player can pay with now. */
export const payableNow = (player: Pick<PlayerState, 'inkwell' | 'inkDrops'>): Payment => ({ ink: readyInk(player), drops: inkDrops(player) });

/** The most ⬡ the player can pay now: with their ready ink, and 1 with each ink drop. */
export const payableInk = (player: Pick<PlayerState, 'inkwell' | 'inkDrops'>): number => readyInk(player) + inkDrops(player);

/** Every number of ink drops the player can use to pay `amount`, fewest first. Empty if they can't pay it. */
export function waysToPay(player: PlayerState, amount: number): number[] {
    const fewest = Math.max(0, amount - readyInk(player));
    const most = Math.min(amount, inkDrops(player));
    return Array.from({ length: Math.max(0, most - fewest + 1) }, (_, i) => fewest + i);
}

/**
 * Pay `amount` ⬡, `drops` of it with ink drops. Whoever calls has it from `askDrops` or `waysToPay`.
 * All is paid before this returns its promise, which is for what removing ink drops triggers.
 */
export async function payWith(
    turnManager: TurnManager, player: PlayerState, amount: number, drops: number, source?: CardInstance,
): Promise<Payment> {
    const ink = amount - drops;
    for (const card of player.inkwell.filter(card => card.ready).slice(0, ink)) card.ready = false;
    await removeInkDrops(turnManager, player, drops, source);
    return { ink, drops };
}

/**
 * How many ink drops the player wants to use to pay `amount` ⬡. They are asked if there is more than one
 * way, and nothing is paid yet. No answer uses as few as possible.
 */
export async function askDrops(turnManager: TurnManager, player: PlayerState, amount: number, { card, abilityName, abilityText }: PaidFor = {}): Promise<number> {
    const ways = waysToPay(player, amount);
    const fewest = ways[0] ?? 0;
    if (ways.length <= 1) return fewest;
    const response = await turnManager.requestChoice({
        id: `pay_${Date.now()}`,
        type: ChoiceType.MODAL_CHOICE,
        playerId: player.id,
        prompt: `How do you want to pay ${amount} ⬡?`,
        options: ways.map(way => ({ id: `drops_${way}`, display: describePayment({ ink: amount - way, drops: way }), valid: true })),
        min: 1,
        max: 1,
        source: { card, abilityName, abilityText, player },
        timestamp: Date.now(),
    });
    return ways.find(way => `drops_${way}` === response?.selectedIds?.[0]) ?? fewest;
}

/** Ask the player how to pay `amount` ⬡, and pay it. Whoever calls has checked `payableInk`. */
export async function payInk(turnManager: TurnManager, player: PlayerState, amount: number, paidFor: PaidFor = {}): Promise<Payment> {
    const drops = await askDrops(turnManager, player, amount, paidFor);
    return payWith(turnManager, player, amount, drops, paidFor.card);
}

export const describePayment = ({ ink, drops }: Payment): string =>
    [ink && `${ink} ink`, drops && describeInkDrops(drops)].filter(Boolean).join(' and ');
