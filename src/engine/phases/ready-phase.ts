/**
 * Ready Phase Handler
 * 
 * Executes the Ready Phase of a player's turn:
 * - Resets ability usage tracking
 * - Readies all cards in play and inkwell (unless prevented)
 * - Emits CARD_READIED events
 */

import { PlayerState } from '../state';
import type { CardInstance } from '../models';
import { GameEvent } from '../abilities/events';
import { forbiddenActions } from '../abilities/static-restrictions';
import { gateOpen } from '../conditions';
import type { TurnManager } from '../actions';

/**
 * Execute the Ready Phase for a player
 * 
 * @param turnManager - The TurnManager instance
 * @param player - The player whose turn is starting
 */
export async function executeReadyPhase(turnManager: TurnManager, player: PlayerState): Promise<void> {
    const logger = turnManager.logger;
    const abilitySystem = turnManager.abilitySystem;

    // Reset ability usage tracking for new turn
    player.play.forEach(card => {
        if (card.meta?.usedAbilities) {
            card.meta.usedAbilities = {};
        }
    });

    // Ready all cards in Play and Inkwell, together: what that triggers comes after
    const readied: CardInstance[] = [];
    [...player.play, ...player.inkwell].forEach(card => {
        // Check for "can't ready" effects
        let canReady = true;

        // 1. Check game state active effects
        // Other restrictions, like "can't challenge during their next turn", last into this phase too
        const activeRestrictions = (turnManager.game.state.activeEffects as any[]).filter(e =>
            [e, e.effect].some(effect => effect && forbiddenActions({ ...effect, duration: undefined }).includes('ready'))
            // "… unless they're at a location" (Pepa Madrigal - Weather Maker)
            && gateOpen(e.whileCondition, { turnManager, player, card }));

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
            readied.push(card);
        }
    });
    logger.debug(`[${player.name}] Ready Phase: Cards readied.`);

    for (const card of readied) {
        await abilitySystem.emitEvent(GameEvent.CARD_READIED, {
            card, player, timestamp: Date.now(), source: 'ready_phase',
        });
    }
}
