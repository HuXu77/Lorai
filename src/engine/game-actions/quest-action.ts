/**
 * Quest Action Handler
 * 
 * Handles the quest action for characters:
 * - Validates readiness, drying status, and restrictions
 * - Calculates lore (including conditional bonuses)
 * - Handles Support keyword
 * - Triggers on_quest effects
 * - Checks win condition
 */

import { PlayerState } from '../state';
import { CardInstance, ChoiceRequest, ChoiceType } from '../models';
import { GameEvent } from '../abilities/events';
import { isForbiddenByActiveEffect, KEYWORD_RULES, keywordRules } from '../abilities/static-restrictions';
import { payableInk, payInk } from './pay-ink';
import type { TurnManager } from '../actions';

/**
 * Why this character can't quest right now, or undefined if it can. The one check: executeQuest
 * enforces it, and the UI, the bots and "must quest if able" ask it.
 */
export function questProblem(turnManager: TurnManager, card: CardInstance): string | undefined {
    const { abilitySystem, game } = turnManager;
    if (card.type !== 'Character') return `${card.name} is not a character and cannot quest.`;
    if (!card.ready) return `${card.name} is exerted and cannot quest.`;
    if (card.turnPlayed === game.state.turnCount && !abilitySystem.canQuestDrying(card)) return `${card.name} is drying and cannot quest.`;
    const keyword = keywordRules(abilitySystem, card).find(k => KEYWORD_RULES[k].cant === 'quest');
    if (keyword) return `${card.name} has ${keyword} and cannot quest.`;
    if (isForbiddenByActiveEffect(game.state, 'quest', card) || abilitySystem.isRestricted('quest', card)) {
        return `${card.name} cannot quest due to an effect.`;
    }
    const price = abilitySystem.priceOf('quest', card);
    if (price > payableInk(game.getPlayer(card.ownerId))) return `${card.name} cannot quest unless you pay ${price} ⬡.`;
    return undefined;
}

/**
 * Execute quest action with a character
 * 
 * @param turnManager - The TurnManager instance
 * @param player - The player questing
 * @param cardId - Instance ID of the character to quest with
 * @param payload - Optional: Additional data for on_quest effects
 * @returns True if quest was successful
 */
export async function executeQuest(
    turnManager: TurnManager,
    player: PlayerState,
    cardId: string,
    payload?: any
): Promise<boolean> {
    const logger = turnManager.logger;
    const game = turnManager.game;
    const abilitySystem = turnManager.abilitySystem;

    const card = player.play.find(c => c.instanceId === cardId);
    if (!card) {
        return false;
    }

    const problem = questProblem(turnManager, card);
    if (problem) {
        logger.debug(problem);
        return false;
    }

    await payInk(turnManager, player, abilitySystem.priceOf('quest', card), { card });

    // Printed or gained. Asked now: what follows may remove the character.
    const supports = abilitySystem.hasKeyword(card, 'support');

    // Exert
    card.ready = false;

    // Emit CARD_EXERTED event (await to ensure triggers process)
    await abilitySystem.emitEvent(GameEvent.CARD_EXERTED, {
        event: GameEvent.CARD_EXERTED,
        card: card,
        sourceCard: card,
        player: player,
        reason: 'quest',
        timestamp: Date.now()
    });

    // CRITICAL: Emit quest event for "whenever this character quests" abilities
    await abilitySystem.emitEvent(GameEvent.CARD_QUESTED, {
        event: GameEvent.CARD_QUESTED,
        player: player,
        card: card,
        sourceCard: card,
        timestamp: Date.now()
    });

    // GameEvent.ON_QUEST is documented in events.ts as "Alias for CARD_QUESTED", and the
    // parser emits it for some phrasings — but nothing ever fired it, so those abilities
    // were dead (Maui - Soaring Demigod, Moana - Born Leader, Thaddeus E. Klang, Daisy Duck
    // - Pirate Captain). A card's ability carries exactly one event value, so it registers
    // under one name only and cannot double-trigger from emitting both. (APP-614)
    await abilitySystem.emitEvent(GameEvent.ON_QUEST, {
        event: GameEvent.ON_QUEST,
        player: player,
        card: card,
        sourceCard: card,
        timestamp: Date.now()
    });

    // Calculate Lore (including conditionals)
    const cantGainLore = abilitySystem?.isRestricted('gain_lore', player);
    const baseLore = cantGainLore ? 0 : (card.lore || 0);
    const totalLore = abilitySystem && !cantGainLore ? abilitySystem.getModifiedStat(card, 'lore') : baseLore;
    const conditionalLore = totalLore - baseLore;

    player.lore += totalLore;

    // Emit LORE_GAINED event for triggered abilities
    if (totalLore > 0) {
        await abilitySystem.emitEvent(GameEvent.LORE_GAINED, {
            event: GameEvent.LORE_GAINED,
            card: card,
            sourceCard: card,
            player: player,
            amount: totalLore,
            timestamp: Date.now()
        });
    }

    if (conditionalLore > 0) {
        logger.action(player.name, `Quested with ${card.name}`, `Lore: ${totalLore} (Base: ${baseLore}, Bonus: ${conditionalLore}). Total: ${player.lore}`);
    } else {
        logger.action(player.name, `Quested with ${card.name}`, `Lore: ${totalLore}. Total: ${player.lore}`);
    }

    if (supports) await handleSupport(turnManager, player, card, cardId);

    if (card.parsedEffects) {
        for (const effect of card.parsedEffects) {
            // Handle on_quest triggers (e.g., Lady Tremaine)
            if (effect.trigger === 'on_quest') {
                // Check if conditional
                const condition = effect.params?.condition;
                if (condition) {
                    // Check: card placed under this character this turn
                    if (condition.type === 'card_placed_under_this_turn') {
                        const wasBoostedThisTurn = game.state.turnHistory?.cardsPlacedUnder?.some(
                            cpu => cpu.characterId === card.instanceId
                        );

                        if (!wasBoostedThisTurn) {
                            logger.debug(`[Conditional Quest] ${card.name}: No card placed under this turn, skipping.`);
                            continue;
                        }

                        logger.debug(`[Conditional Quest] ${card.name}: Card was placed under this turn, triggering effect.`);
                    }
                }

                // Resolve the effect (will handle payload for card selection)
                await turnManager.resolveEffect(player, effect, card, undefined, payload);
            }
        }
    }

    turnManager.checkWinCondition(player);

    return true;
}

/** What Support adds. A negative ¤ counts as 0, as it does for the damage in a challenge. */
const supportOf = (card: CardInstance): number => Math.max(0, card.strength || 0);

/**
 * Handle Support keyword during quest
 */
async function handleSupport(
    turnManager: TurnManager,
    player: PlayerState,
    card: CardInstance,
    cardId: string
): Promise<void> {
    const logger = turnManager.logger;

    // "Another chosen character": anyone's, except an opposing one with Ward. Your own come first.
    const supportTargets = [player, ...Object.values(turnManager.game.state.players).filter(p => p.id !== player.id)].flatMap(p => p.play)
        .filter(c => c.instanceId !== cardId && c.type === 'Character'
            && (c.ownerId === player.id || !turnManager.abilitySystem.hasKeyword(c, 'ward')));

    if (supportTargets.length === 0) {
        logger.debug(`[Support] No valid targets for ${card.name}`);
        return;
    }

    // Try to get player choice if available
    if (turnManager.requestChoice) {
        const supportRequest: ChoiceRequest = {
            id: `support_${card.instanceId}_${Date.now()}`,
            type: ChoiceType.TARGET_CHARACTER,
            playerId: player.id,
            prompt: `Choose a character for ${card.name} to support (add ${supportOf(card)} strength)`,
            options: supportTargets.map(t => ({
                id: t.instanceId,
                display: `${t.name} (${t.strength || 0} STR)`,
                valid: true,
                card: t
            })),
            optional: true, // Support is optional ("You may...")
            source: {
                card: card,
                abilityName: 'Support',
                player: player as any
            },
            timestamp: Date.now()
        };

        try {
            const response = await turnManager.requestChoice(supportRequest);

            // Check if user declined (empty selection or 'no' or 'cancel')
            if (!response.selectedIds || response.selectedIds.length === 0 || response.selectedIds[0] === 'no' || response.selectedIds[0] === 'cancel') {
                logger.debug(`[Support] Player declined support.`);
                return; // Declined, do not use fallback
            }

            const targetId = response.selectedIds[0];
            const target = supportTargets.find(c => c.instanceId === targetId);

            if (target) {
                await applySupport(turnManager, player, card, target);
                return; // Successfully applied via choice
            }
        } catch (e) {
            // Falls through to the automatic fallback target below. That is a real game
            // decision made without the player, so it is reported at error level rather
            // than debug — bots and headless tests rely on the fallback, but a human game
            // hitting this path has silently lost a choice.
            logger.error(
                `[Support] Choice request FAILED for ${card.name} — falling back to an ` +
                `automatically selected target. The player did not choose it.`,
                e
            );
        }
    }

    // Fallback: Auto-select first target ONLY if not explicitly declined via choice system?
    // If we are here, either requestChoice didn't exist, or it threw (e.g. no handler).
    // In these cases (Bot/Test default), we usually auto-apply beneficial effects.
    const [target] = supportTargets;
    if (target.ownerId === player.id) await applySupport(turnManager, player, card, target);
}

/**
 * Apply Support effect to a target
 */
async function applySupport(
    turnManager: TurnManager,
    player: PlayerState,
    card: CardInstance,
    target: CardInstance
): Promise<void> {
    const logger = turnManager.logger;
    const strengthBonus = supportOf(card);

    // Use the correct effect structure that stat-calculator.ts expects
    const supportEffect: any = {
        id: `support_${Date.now()}_${Math.random()}`,
        type: 'modify_strength',  // stat-calculator checks for this type
        value: strengthBonus,
        sourceCardId: card.instanceId,
        targetCardId: target.instanceId,
        duration: 'until_end_of_turn',
        timestamp: Date.now()
    };

    // Add to activeEffects and recalculate
    turnManager.game.state.activeEffects.push(supportEffect);
    turnManager.recalculateEffects();

    logger.effect(card.name, `Support: Added ${strengthBonus} strength to ${target.name}`);

    // Trigger "on_chosen_for_support" effects (LEGACY parsed format)
    player.play.forEach(c => {
        if (c.parsedEffects) {
            c.parsedEffects.forEach(e => {
                if (e.trigger === 'on_chosen_for_support') {
                    turnManager.resolveEffect(player, e, c, target);
                }
            });
        }
    });

    // Emit the event (NEW format). The chosen character rides as the event target so
    // `trigger_target` resolves to it (Rapunzel prevents its next damage; Prince Phillip grants
    // it Resist +1). `mine` is gated on the chosen character's owner. Nothing emitted this
    // before, so both cards were dead. (APP-614)
    await turnManager.abilitySystem.emitEvent(GameEvent.CHARACTER_CHOSEN_FOR_SUPPORT, {
        event: GameEvent.CHARACTER_CHOSEN_FOR_SUPPORT,
        card: target,
        target,
        targetCard: target,
        sourceCard: card,
        player: turnManager.game.getPlayer(target.ownerId),
        timestamp: Date.now(),
    });
}
