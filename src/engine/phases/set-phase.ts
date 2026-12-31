/**
 * Set Phase Handler
 * 
 * Executes the Set Phase of a player's turn:
 * - Gains lore from locations
 * - Resolves "At the start of your turn" effects
 */

import { PlayerState } from '../state';
import { GameEvent } from '../abilities/events';
import type { TurnManager } from '../actions';

/**
 * Execute the Set Phase for a player
 * 
 * @param turnManager - The TurnManager instance
 * @param player - The player whose turn is starting
 */
export async function executeSetPhase(turnManager: TurnManager, player: PlayerState): Promise<void> {
    const logger = turnManager.logger;
    const abilitySystem = turnManager.abilitySystem;

    logger.debug(`[${player.name}] Set Phase.`);

    // Locations give their lore before anything that happens at the start of the turn (rule 3.2.2)
    player.play.forEach(card => {
        if (card.type === 'Location') {
            // Use card.lore directly as it is the source of truth after recalculateEffects
            const lore = card.lore || 0;
            if (lore > 0 && !abilitySystem.isRestricted('gain_lore', player)) {
                player.lore += lore;
                logger.action(player.name, `Gained ${lore} lore from location ${card.name}`);
            }
        }
    });
    if (turnManager.checkWinCondition(player)) return;

    await abilitySystem.emitEvent(GameEvent.TURN_START, {
        player,
        event: GameEvent.TURN_START,
        gameState: turnManager.game,
        timestamp: Date.now()
    });

    for (const card of [...player.play]) {
        if (card.parsedEffects) {
            for (const [index, effect] of card.parsedEffects.entries()) {
                if (effect.trigger === 'on_start_turn') {
                    logger.debug(`[${player.name}] Trigger available: ${card.name} (Index: ${index}) - ${effect.rawText}`);

                    // Check if optional
                    const isOptional = effect.params?.optional;

                    if (!isOptional) {
                        logger.action(player.name, 'Auto-triggering mandatory start of turn effect', card.name);
                        await turnManager.resolveEffect(player, effect, card);
                    }
                    // If optional, we rely on the user (or test) to send a UseAbility action.
                }
            }
        }
    }
}
