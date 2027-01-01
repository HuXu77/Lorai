/**
 * Ink Action Handler
 * 
 * Moves a card from hand (or discard, if an effect allows it) to inkwell, providing resources for playing cards.
 * Players may ink one card per turn; what effects put there does not count (rule 4.2.3.2).
 * The ability system announces every card that enters an inkwell (`cardMoved`).
 */

import { moveCardToZone, PlayerState } from '../state';
import { Player, ZoneType } from '../models';
import type { TurnManager } from '../actions';

/** One card a turn, and one more for each "you may ink an additional card". */
export function inkLimitReached({ abilitySystem }: TurnManager, player: Player): boolean {
    return player.inkedThisTurn
        && (player.additionalInksUsed ?? 0) >= (player.additionalInks ?? 0) + (abilitySystem?.additionalInks?.(player) ?? 0);
}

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

    if (inkLimitReached(turnManager, player)) {
        logger.debug('Already inked this turn.');
        return false;
    }

    const isIt = (c: { instanceId: string }) => c.instanceId === cardId;
    const card = player.hand.find(isIt) ?? turnManager.abilitySystem.inkableCards(player).find(isIt);
    if (!card) return false;
    if (!turnManager.abilitySystem.isInkable(card)) {
        logger.debug('Card is not inkable');
        return false;
    }

    // Move to Inkwell
    // Enters ready - Rules say "facedown and ready" (4.3.3.2) - unless an effect says otherwise
    card.ready = !turnManager.abilitySystem.isRestricted('enter_inkwell_ready', player);
    moveCardToZone(player, card, ZoneType.Inkwell);

    if (player.inkedThisTurn) player.additionalInksUsed++;
    player.inkedThisTurn = true;

    logger.action(player.name, 'inked', {
        type: 'ink',
        card: card.fullName || card.name,
        cardId: card.instanceId,
        // UI can resolve image path from card name/ID
    });

    return true;
}
