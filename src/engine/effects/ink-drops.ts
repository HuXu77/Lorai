import type { TurnManager } from '../actions';
import type { CardInstance } from '../models';
import type { PlayerState } from '../state';
import { GameEvent } from '../abilities/events';

/**
 * Ink drops: counters a player has. "You may remove an ink drop to pay 1 ⬡."
 * They don't expire and have no limit. What they pay for is in game-actions/pay-ink.ts.
 */
export const inkDrops = (player: Pick<PlayerState, 'inkDrops'>): number => player.inkDrops ?? 0;

/** "Get 2 ink drops." `source` is the card that says so. Returns whether the player got them. */
export async function getInkDrops(turnManager: TurnManager, player: PlayerState, amount: number, source?: CardInstance): Promise<boolean> {
    if (amount <= 0 || await isReplaced(turnManager, player)) return false;
    change(turnManager, player, amount, 'Got');
    await turnManager.abilitySystem.emitEvent(GameEvent.INK_DROPS_GOT, { event: GameEvent.INK_DROPS_GOT, player, amount, sourceCard: source, timestamp: Date.now() });
    return true;
}

/**
 * "If you would get an ink drop, you may put the top card of your deck into your inkwell … instead" (Baymax -
 * Amped Up). Asked once, however many ink drops it would be and however many cards say so.
 */
async function isReplaced(turnManager: TurnManager, player: PlayerState): Promise<boolean> {
    if (player.deck.length === 0) return false;
    const { abilitySystem, game } = turnManager;
    for (const card of player.play) {
        for (const [ability, { effect }] of abilitySystem.ownStaticEffects(card, e => e.type === 'instead_of_ink_drops')) {
            const context: any = { player, card, gameState: game, abilityName: ability.abilityName, abilityText: ability.rawText };
            return await abilitySystem.executor.execute(effect, context) !== false; // false: declined
        }
    }
    return false;
}

/**
 * Remove ink drops, to pay with or for "Shift Remove 2 ink drops". Removes nothing and returns false
 * if the player has fewer. One event tells of all of them.
 */
export async function removeInkDrops(turnManager: TurnManager, player: PlayerState, amount: number, source?: CardInstance): Promise<boolean> {
    if (inkDrops(player) < amount) return false;
    if (amount <= 0) return true;
    change(turnManager, player, -amount, 'Removed');
    await turnManager.abilitySystem.emitEvent(GameEvent.INK_DROPS_REMOVED, { event: GameEvent.INK_DROPS_REMOVED, player, amount, sourceCard: source, timestamp: Date.now() });
    return true;
}

function change(turnManager: TurnManager, player: PlayerState, by: number, verb: string): void {
    player.inkDrops = inkDrops(player) + by;
    turnManager.recalculateEffects(); // "While you have an ink drop, …"
    turnManager.logger.action(player.name, `${verb} ${describeInkDrops(Math.abs(by))} (${player.inkDrops} now)`);
}

export const describeInkDrops = (amount: number): string => `${amount} ink drop${amount === 1 ? '' : 's'}`;
