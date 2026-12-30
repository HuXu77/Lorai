/**
 * Ink Action Handler
 * 
 * Moves a card from hand to inkwell, providing resources for playing cards.
 * Players may ink one card per turn.
 */

import { moveCardToZone, PlayerState } from '../state';
import { ZoneType } from '../models';
import { GameEvent } from '../abilities/events';
import type { TurnManager } from '../actions';

/**
 * Execute ink action - move a card from hand to inkwell
 * 
 * @param turnManager - The TurnManager instance
 * @param player - The player inking the card
 * @param cardId - Instance ID of the card to ink
 * @returns True if successfully inked, false if already inked this turn or card not found
 */
export function executeInkCard(turnManager: TurnManager, player: PlayerState, cardId: string): boolean {
    const logger = turnManager.logger;

    if (player.inkedThisTurn) {
        logger.debug('Already inked this turn.');
        return false;
    }

    const cardIndex = player.hand.findIndex(c => c.instanceId === cardId);
    if (cardIndex === -1) return false;

    const card = player.hand[cardIndex];
    if (!card.inkwell) {
        logger.debug('Card is not inkable');
        return false;
    }

    // Move to Inkwell
    // Enters ready - Rules say "facedown and ready" (4.3.3.2) - unless an effect says otherwise
    card.ready = !turnManager.abilitySystem.isRestricted('enter_inkwell_ready', player);
    moveCardToZone(player, card, ZoneType.Inkwell);

    player.inkedThisTurn = true;

    logger.action(player.name, 'inked', {
        type: 'ink',
        card: card.fullName || card.name,
        cardId: card.instanceId,
        // UI can resolve image path from card name/ID
    });

    // Emit CARD_INKED event (fire-and-forget to preserve sync behavior)
    turnManager.abilitySystem.emitEvent(GameEvent.CARD_INKED, {
        event: GameEvent.CARD_INKED,
        card: card,
        sourceCard: card,
        player: player,
        timestamp: Date.now()
    }).catch(e => logger.error('Error emitting CARD_INKED', e));

    return true;
}
