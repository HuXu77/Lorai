import type { TurnManager } from '../actions';
import { CardInstance, ChoiceType } from '../models';
import type { PlayerState } from '../state';
import { describeInkDrops, inkDrops, removeInkDrops } from '../effects/ink-drops';

/** What a cost was paid with. */
export interface Payment { ink: number; drops: number }

/** What the payment is for, shown with the question. */
export interface PaidFor { card?: CardInstance; abilityName?: string; abilityText?: string }

export const readyInk = (player: PlayerState): number => player.inkwell.filter(card => card.ready).length;

/** The most ⬡ the player can pay now: with their ready ink, and 1 with each ink drop. */
export const payableInk = (player: PlayerState): number => readyInk(player) + inkDrops(player);

/** Every number of ink drops the player can use to pay `amount`, fewest first. Empty if they can't pay it. */
export function waysToPay(player: PlayerState, amount: number): number[] {
    const fewest = Math.max(0, amount - readyInk(player));
    const most = Math.min(amount, inkDrops(player));
    return Array.from({ length: Math.max(0, most - fewest + 1) }, (_, i) => fewest + i);
}

/** Pay `amount` ⬡, `drops` of it with ink drops. Whoever calls has it from `waysToPay`. */
export async function payWith(
    turnManager: TurnManager, player: PlayerState, amount: number, drops: number, source?: CardInstance,
): Promise<Payment> {
    const ink = amount - drops;
    for (const card of player.inkwell.filter(card => card.ready).slice(0, ink)) card.ready = false;
    await removeInkDrops(turnManager, player, drops, source);
    return { ink, drops };
}

/**
 * Pay `amount` ⬡. The player is asked how, if there is more than one way. Whoever calls has checked
 * `payableInk`. No answer uses as few ink drops as possible.
 */
export async function payInk(turnManager: TurnManager, player: PlayerState, amount: number, { card, abilityName, abilityText }: PaidFor = {}): Promise<Payment> {
    const ways = waysToPay(player, amount);
    let drops = ways[0] ?? 0;
    if (ways.length > 1) {
        const response = await turnManager.requestChoice({
            id: `pay_${Date.now()}`,
            type: ChoiceType.MODAL_CHOICE,
            playerId: player.id,
            prompt: `How do you want to pay ${amount} ⬡?`,
            options: ways.map(way => ({ id: `drops_${way}`, display: describe({ ink: amount - way, drops: way }), valid: true })),
            min: 1,
            max: 1,
            source: { card, abilityName, abilityText, player },
            timestamp: Date.now(),
        });
        drops = ways.find(way => `drops_${way}` === response?.selectedIds?.[0]) ?? drops;
    }
    return payWith(turnManager, player, amount, drops, card);
}

const describe = ({ ink, drops }: Payment): string =>
    [ink && `${ink} ink`, drops && describeInkDrops(drops)].filter(Boolean).join(' and ');
