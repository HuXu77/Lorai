import type { TurnManager } from '../actions';
import type { CardInstance } from '../models';
import type { PlayerState } from '../state';
import { GameEvent } from '../abilities/events';

/**
 * Ink drops: counters a player has. "You may remove an ink drop to pay 1 ⬡."
 * They don't expire and have no limit. What they pay for is in game-actions/pay-ink.ts.
 */
export const inkDrops = (player: Pick<PlayerState, 'inkDrops'>): number => player.inkDrops ?? 0;

/** "Get 2 ink drops." `source` is the card that says so. */
export async function getInkDrops(turnManager: TurnManager, player: PlayerState, amount: number, source?: CardInstance): Promise<void> {
    if (amount > 0) await change(turnManager, player, amount, GameEvent.INK_DROPS_GOT, 'Got', source);
}

/**
 * Remove ink drops, to pay with or for "Shift Remove 2 ink drops". Removes nothing and returns false
 * if the player has fewer. One event tells of all of them.
 */
export async function removeInkDrops(turnManager: TurnManager, player: PlayerState, amount: number, source?: CardInstance): Promise<boolean> {
    if (inkDrops(player) < amount) return false;
    if (amount > 0) await change(turnManager, player, -amount, GameEvent.INK_DROPS_REMOVED, 'Removed', source);
    return true;
}

async function change(
    turnManager: TurnManager, player: PlayerState, by: number, event: GameEvent, verb: string, source?: CardInstance,
): Promise<void> {
    player.inkDrops = inkDrops(player) + by;
    const amount = Math.abs(by);
    turnManager.logger.action(player.name, `${verb} ${describeInkDrops(amount)} (${player.inkDrops} now)`);
    await turnManager.abilitySystem.emitEvent(event, { event, player, amount, sourceCard: source, timestamp: Date.now() });
}

export const describeInkDrops = (amount: number): string => `${amount} ink drop${amount === 1 ? '' : 's'}`;
