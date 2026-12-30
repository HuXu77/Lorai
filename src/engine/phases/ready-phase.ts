/**
 * Ready Phase Handler
 * 
 * Executes the Ready Phase of a player's turn:
 * - Resets ability usage tracking
 * - Readies all cards in play and inkwell (unless prevented)
 * - Emits CARD_READIED events
 */

import { PlayerState } from '../state';
import { GameEvent } from '../abilities/events';
import type { TurnManager } from '../actions';

/**
 * Execute the Ready Phase for a player
 * 
 * @param turnManager - The TurnManager instance
 * @param player - The player whose turn is starting
 */
export function executeReadyPhase(turnManager: TurnManager, player: PlayerState): void {
    const logger = turnManager.logger;
    const abilitySystem = turnManager.abilitySystem;

    // Reset ability usage tracking for new turn
    player.play.forEach(card => {
        if (card.meta?.usedAbilities) {
            card.meta.usedAbilities = {};
        }
    });

    // Ready all cards in Play and Inkwell
    [...player.play, ...player.inkwell].forEach(card => {
        // Check for "can't ready" effects
        let canReady = true;

        // 1. Check game state active effects
        const activeRestrictions = turnManager.game.state.activeEffects.filter((e: any) => 
            e.type === 'restriction' || e.type === 'cant_ready' || 
            e.effect?.type === 'cant_ready' || 
            e.restrictionType === 'cant_ready'
        );

        if (activeRestrictions.some((e: any) => {
            const targetIds = e.targetCardIds || e.targetInstanceIds || [];
            if (e.targetInstanceId === card.instanceId) return true;
            if (targetIds.includes(card.instanceId)) return true;
            return false;
        })) {
            canReady = false;
            logger.debug(`[${player.name}] ${card.name} cannot ready (Active Restriction).`);
        }

        // 2. Check card restrictions
        if (canReady && (card as any).restrictions) {
            if ((card as any).restrictions.some((r: any) => r.type === 'cant_ready' || r.restrictionType === 'cant_ready')) {
                canReady = false;
                logger.debug(`[${player.name}] ${card.name} cannot ready (Card Restriction).`);
            }
        }

        // 3. Continuous effects, this card's own or another card's
        if (canReady && abilitySystem.isRestricted('ready', card)) {
            canReady = false;
            logger.debug(`[${player.name}] ${card.name} cannot ready (Static Ability).`);
        }

        if (canReady) {
            card.ready = true;

            // Emit CARD_READIED event
            abilitySystem.emitEvent(GameEvent.CARD_READIED, {
                card: card,
                player: player,
                timestamp: Date.now(),
                source: 'ready_phase'
            });
        }
    });
    logger.debug(`[${player.name}] Ready Phase: Cards readied.`);
}
