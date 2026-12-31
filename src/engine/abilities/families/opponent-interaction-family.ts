import { BaseFamilyHandler } from './base-family-handler';
import { moveCardToZone, peekDeckTop, putCardsOnBottom } from '../../state';
import type { GameContext } from '../executor';
import { ChoiceType, ZoneType } from '../../models';
import { chooseAndDiscard, discardCards, effectsCanDiscard } from '../../effects/discard';
import { banishCard } from '../../combat/banishment';
import { dealDamage, returnCardToHand } from '../../combat';

/**
 * Effects on the opponent's hand, lore and deck. What the opponent chooses themselves is not here: an
 * `opponent_does` effect (outcome-family.ts) runs any other effect with the opponent as its player.
 */
export class OpponentInteractionFamilyHandler extends BaseFamilyHandler {

    constructor(executor: any) {
        super(executor);
    }

    async execute(effect: any, context: GameContext): Promise<void> {
        const player = context.player;
        const opponent = this.getOpponent(player.id); // Fix: Pass ID, not object

        if (!opponent) {
            this.turnManager.logger.warn(`[OpponentInteraction] No opponent found for ${player.name} (ID: ${player.id})`);
            return;
        }

        switch (effect.type) {
            case 'opponent_choice_discard':
            case 'opponent_discard':
            case 'opponent_discard_from_hand':
                // The opponent chooses cards from their hand
                await chooseAndDiscard(this.turnManager, opponent, effect.amount || 1, { context });
                break;

            case 'opponent_play_reveal_and_discard':
                // Reveal opponent's hand, you choose what they discard
                // ALWAYS show modal with full hand - valid cards selectable, invalid cards visible but grayed out
                this.turnManager.logger.info(`[OpponentInteraction] 👀 Opponent reveals hand`, {
                    cards: opponent.hand.map((c: any) => c.name)
                });

                // Build choice options from opponent's ENTIRE hand with validity based on filter
                const filter = effect.filter;
                const allHandOptions = opponent.hand.map((c: any) => {
                    let isValid = true;

                    // Apply Filter to determine selectability
                    if (filter) {
                        if (filter.type === 'not') {
                            // "non-character" = NOT character type
                            if (filter.filter.type === 'character' && c.type?.toLowerCase() === 'character') {
                                isValid = false;
                            }
                        } else if (filter.type) {
                            // Direct type filter (e.g., "song", "action", "item")
                            if (c.type?.toLowerCase() !== filter.type.toLowerCase()) {
                                isValid = false;
                            }
                        }
                    }

                    return {
                        id: c.instanceId,
                        display: `${c.fullName || c.name} (${c.type || 'Unknown'} - Cost ${c.cost || 0})`,
                        card: c,
                        valid: isValid,
                        invalidReason: isValid ? undefined : `Cannot select ${c.type || 'this card type'}`
                    };
                });
                // NOTE: Do NOT filter - we show ALL cards, valid or not

                // A player who can't be made to discard still reveals their hand.
                if (!effectsCanDiscard(this.turnManager, opponent)) allHandOptions.forEach((o: any) => { o.valid = false; });
                const hasValidOptions = allHandOptions.some((o: any) => o.valid);

                // Request choice from player via TurnManager - ALWAYS show modal
                if (this.turnManager.requestChoice) {
                    const choiceRequest = {
                        id: 'choice_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
                        type: 'reveal_opponent_hand_choose_discard' as any,
                        playerId: player.id,
                        prompt: hasValidOptions
                            ? `Choose a card from opponent's hand to discard`
                            : `Opponent's hand revealed (no valid cards to discard)`,
                        options: allHandOptions,
                        source: {
                            card: context.card,
                            abilityName: context.abilityName || 'Reveal and Discard',
                            player: player
                        },
                        min: hasValidOptions ? 1 : 0,
                        max: hasValidOptions ? 1 : 0,
                        allowSkip: !hasValidOptions, // Allow skip if no valid options
                        timestamp: Date.now()
                    };

                    const response = await this.turnManager.requestChoice(choiceRequest);
                    if (response && response.selectedIds && response.selectedIds.length > 0) {
                        const toDiscard = opponent.hand.find((c: any) => c.instanceId === response.selectedIds[0]);
                        if (toDiscard) {
                            await discardCards(this.turnManager, opponent, [toDiscard], { context });
                            this.turnManager.logger.info(`[OpponentInteraction] 🗑️ You chose opponent discards ${toDiscard.name}`);
                        }
                    } else if (!hasValidOptions) {
                        this.turnManager.logger.info(`[OpponentInteraction] 👁️ No valid cards to discard, opponent's hand was revealed only`);
                    } else {
                        // Bot fallback: Choose highest cost valid card
                        const validCards = opponent.hand.filter((c: any) => {
                            if (!filter) return true;
                            if (filter.type === 'not' && filter.filter.type === 'character') {
                                return c.type?.toLowerCase() !== 'character';
                            }
                            return true;
                        });
                        if (validCards.length > 0) {
                            const sortedByDesc = [...validCards].sort((a: any, b: any) => (b.cost || 0) - (a.cost || 0));
                            const toDiscard = sortedByDesc[0];

                            await discardCards(this.turnManager, opponent, [toDiscard], { context });
                            this.turnManager.logger.info(`[OpponentInteraction] 🗑️ Bot chose opponent discard: ${toDiscard.name}`);
                        }
                    }
                } else {
                    // Fallback: No choice handler
                    this.turnManager.logger.info(`[OpponentInteraction] 🗑️ No choice handler, skipping reveal and discard`);
                }
                break;

            case 'opponent_loses_lore':
                // Opponent loses lore
                const loreAmount = effect.amount || 1;
                if (this.turnManager.abilitySystem?.isRestricted?.('lose_lore', opponent)) break;
                opponent.lore = Math.max(0, opponent.lore - loreAmount);

                this.turnManager.logger.info(`[OpponentInteraction] 📉 Opponent lost ${loreAmount} lore`, {
                    effectType: 'opponent_loses_lore',
                    newLore: opponent.lore
                });
                break;

            case 'opponent_reveals_hand_you_choose_discard':
                // You choose what opponent discards from their revealed hand
                if (opponent.hand.length > 0 && effectsCanDiscard(this.turnManager, opponent)) {
                    // Build choice options from opponent's hand
                    const handOptions = opponent.hand.map((c: any) => ({
                        id: c.instanceId,
                        display: `${c.fullName || c.name} (Cost ${c.cost || 0})`,
                        card: c,
                        valid: true
                    }));

                    // Request choice from player via TurnManager
                    if (this.turnManager.requestChoice) {
                        const choiceRequest = {
                            id: 'choice_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
                            type: 'target_card_in_hand' as any,
                            playerId: player.id,
                            prompt: `Choose a card from opponent's hand to discard`,
                            options: handOptions,
                            source: {
                                card: context.card,
                                abilityName: context.abilityName || 'Choose Discard',
                                player: player
                            },
                            min: 1,
                            max: 1,
                            timestamp: Date.now()
                        };

                        const response = await this.turnManager.requestChoice(choiceRequest);
                        if (response.selectedIds.length > 0) {
                            const toDiscard = opponent.hand.find((c: any) => c.instanceId === response.selectedIds[0]);
                            if (toDiscard) {
                                await discardCards(this.turnManager, opponent, [toDiscard], { context });
                                this.turnManager.logger.info(`[OpponentInteraction] 🗑️ Chose opponent discards ${toDiscard.name}`);
                            }
                        }
                    } else {
                        // Fallback: decline
                        this.turnManager.logger.info(`[OpponentInteraction] 🗑️ No choice handler, skipping`);
                    }
                }
                break;

            case 'prevent_opponent_lore_gain':
            case 'steal_lore_from_opponent':
            case 'force_opponent_to_choose':
            case 'opponent_return_to_hand':
                // Register passive opponent interaction effects
                this.registerPassiveEffect({
                    type: effect.type,
                    amount: effect.amount,
                    filter: effect.filter,
                    sourceCardId: context.card?.instanceId
                }, context);

                this.turnManager.logger.info(`[OpponentInteraction] 🎯 Passive opponent effect registered`, {
                    effectType: effect.type
                });
                break;

            // === BATCH 15: Advanced Opponent Interactions ===
            case 'opponent_choice_return_to_hand':
                // Opponent chooses which of YOUR cards to return to hand
                const returnCandidates = player.play.filter((c: any) =>
                    !effect.filter || (effect.filter.cardType ? c.type?.toLowerCase() === effect.filter.cardType?.toLowerCase() : true)
                );
                if (returnCandidates.length > 0) {
                    // Build choice options
                    const returnOptions = returnCandidates.map((c: any) => ({
                        id: c.instanceId,
                        display: `${c.fullName || c.name} (Cost ${c.cost || 0})`,
                        card: c,
                        valid: true
                    }));

                    // Request choice from OPPONENT
                    if (this.turnManager.requestChoice) {
                        const choiceRequest = {
                            id: 'choice_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
                            type: 'target_card' as any,
                            playerId: opponent.id,
                            prompt: `Choose a card to return to its owner's hand`,
                            options: returnOptions,
                            source: {
                                card: context.card,
                                abilityName: context.abilityName || 'Choose Return',
                                player: player
                            },
                            min: 1,
                            max: 1,
                            timestamp: Date.now()
                        };

                        const response = await this.turnManager.requestChoice(choiceRequest);
                        if (response.selectedIds.length > 0) {
                            const toReturn = returnCandidates.find((c: any) => c.instanceId === response.selectedIds[0]);
                            if (toReturn) {
                                await returnCardToHand(this.turnManager, player, toReturn);
                                this.turnManager.logger.info(`[OpponentInteraction] ↩️ Opponent chose to return ${toReturn.name} to hand`);
                            }
                        }
                    } else {
                        // Fallback: skip
                        this.turnManager.logger.info(`[OpponentInteraction] ↩️ No choice handler, skipping return choice`);
                    }
                }
                break;

            case 'opponent_discard_excess_hand':
                // Opponent discards down to max hand size
                const maxSize = effect.maxHandSize || 7;
                const excessCount = Math.max(0, opponent.hand.length - maxSize);
                if (excessCount > 0) {
                    await chooseAndDiscard(this.turnManager, opponent, excessCount, { context });
                }
                break;

            case 'opponent_play_return_self':
                // Opponent plays a card, then this returns to hand
                // Stub: assume opponent plays something
                this.turnManager.logger.info(`[OpponentInteraction] 🔄 Opponent plays card, returning self to hand (stub)`);
                if (context.card && player.play.includes(context.card)) {
                    await returnCardToHand(this.turnManager, player, context.card);
                }
                break;

            case 'opponent_together_choice_banish':
                // Both players choose cards to banish from their own board
                const banishCount = effect.amount || 1;

                // Player chooses cards to banish
                const playerBanishable = player.play.filter((c: any) => c.type === 'character' || c.type === 'Character');
                if (playerBanishable.length > 0 && this.turnManager.requestChoice) {
                    const playerOptions = playerBanishable.map((c: any) => ({
                        id: c.instanceId,
                        display: `${c.fullName || c.name}`,
                        card: c,
                        valid: true
                    }));

                    const playerChoiceRequest = {
                        id: 'choice_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
                        type: 'target_character' as any,
                        playerId: player.id,
                        prompt: `Choose ${banishCount} character(s) to banish`,
                        options: playerOptions,
                        source: {
                            card: context.card,
                            abilityName: context.abilityName || 'Together Banish',
                            player: player
                        },
                        min: Math.min(banishCount, playerBanishable.length),
                        max: Math.min(banishCount, playerBanishable.length),
                        timestamp: Date.now()
                    };

                    const playerResponse = await this.turnManager.requestChoice(playerChoiceRequest);
                    for (const id of playerResponse.selectedIds) {
                        const toBanish = player.play.find((c: any) => c.instanceId === id);
                        if (toBanish) {
                            await banishCard(this.turnManager, player, toBanish, context.card);
                            this.turnManager.logger.info(`[OpponentInteraction] 💀 Player banished ${toBanish.name}`);
                        }
                    }
                }

                // Opponent chooses cards to banish
                const oppBanishable = opponent.play.filter((c: any) => c.type === 'character' || c.type === 'Character');
                if (oppBanishable.length > 0 && this.turnManager.requestChoice) {
                    const oppOptions = oppBanishable.map((c: any) => ({
                        id: c.instanceId,
                        display: `${c.fullName || c.name}`,
                        card: c,
                        valid: true
                    }));

                    const oppChoiceRequest = {
                        id: 'choice_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
                        type: 'target_character' as any,
                        playerId: opponent.id,
                        prompt: `Choose ${banishCount} character(s) to banish`,
                        options: oppOptions,
                        source: {
                            card: context.card,
                            abilityName: context.abilityName || 'Together Banish',
                            player: player
                        },
                        min: Math.min(banishCount, oppBanishable.length),
                        max: Math.min(banishCount, oppBanishable.length),
                        timestamp: Date.now()
                    };

                    const oppResponse = await this.turnManager.requestChoice(oppChoiceRequest);
                    for (const id of oppResponse.selectedIds) {
                        const toBanish = opponent.play.find((c: any) => c.instanceId === id);
                        if (toBanish) {
                            await banishCard(this.turnManager, opponent, toBanish, context.card);
                            this.turnManager.logger.info(`[OpponentInteraction] 💀 Opponent banished ${toBanish.name}`);
                        }
                    }
                }
                break;

            case 'opponent_reveal_conditional_hand_bottom':
                // Opponent reveals hand, conditionally put cards to bottom
                // Stub implementation
                const revealedCards = opponent.hand;
                this.turnManager.logger.info(`[OpponentInteraction] 👁️ Opponent reveals hand: ${revealedCards.map((c: any) => c.name).join(', ')} (stub)`);
                break;

            case 'opponent_reveal_top':
                // Logic:
                // 1. Reveal top card
                // 2. Check condition (e.g. is it a character?)
                // 3. Prompt user for decision (Hand vs Bottom) logic is handled by UI via REVEAL_AND_DECIDE

                // Get targets (usually "all opponents" or specific opponent)
                // Note: In family handler, 'player' is the source of effect. 'context.opponent' might not be set for "all opponents".
                // We must resolve targets via effect.target
                // Get targets (usually "all opponents" or specific opponent)
                const executor = this.turnManager.abilitySystem.executor;
                const targetPlayers = executor['resolvePlayerTargets']
                    ? executor['resolvePlayerTargets'](effect.target, context)
                    : (await this.resolveTargets(effect.target, context)).map((c: any) => c.ownerId ? this.turnManager.game.state.players[c.ownerId] : null).filter((p: any) => p);

                // Fallback for "all_opponents" text parsing
                const opponents = Object.values(this.turnManager.game.state.players).filter((p: any) => (p as any).id !== player.id);

                for (const opponentObj of opponents) {
                    const opponent = opponentObj as any;
                    if (opponent.deck.length === 0) continue;

                    const topCard = peekDeckTop(opponent);

                    this.turnManager.logger.info(`[OpponentInteraction] 👁️ ${opponent.name} reveals top card: ${topCard.name}`);
                    if (this.turnManager.trackZoneChange) {
                        // Optional: Track reveal event if needed by UI
                    }

                    // NEW: Send informational request to Human Player so they see the card
                    if (this.turnManager && this.turnManager.requestChoice) {
                        // Find human controller (hacky: typically 'player1' or check controller type)
                        // Ideally, we broadcast to all NOT opponent, but for now assuming player is human context
                        // We need to send this to the PLAYER who is NOT the one revealing (if they are human)
                        const players = Object.values(this.turnManager.game.state.players);
                        const humanPlayers = players.filter((p: any) => p.id !== opponent.id); // Potential humans

                        console.log(`[DEBUG REVEAL] Sending reveal to ${humanPlayers.length} non-opponent player(s)`);
                        console.log(`[DEBUG REVEAL] Revealed card: ${topCard.name}, type: ${topCard.type}`);

                        for (const humanObj of humanPlayers) {
                            const human = humanObj as any;
                            console.log(`[DEBUG REVEAL] Sending reveal request to player: ${human.id} (${human.name})`);

                            // Check if actually human (stub: assume non-bot ID or check controller)
                            // For this codebase, let's just send to 'player1' if opponent is 'player2', etc.
                            // Better: Send to all other players. The Controller will ignore if it's a bot (or auto-respond).

                            const infoRequest = {
                                id: 'reveal_info_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
                                type: 'reveal_and_decide' as any,
                                playerId: human.id,
                                prompt: `${opponent.name} reveals ${topCard.name}`,
                                options: [{ id: 'acknowledge', display: 'OK', valid: true }],
                                source: {
                                    card: context.card,
                                    abilityName: context.abilityName || 'Reveal Effect',
                                    player: opponent // The revealer
                                },
                                context: {
                                    revealedCard: topCard
                                },
                                min: 1,
                                max: 1,
                                timestamp: Date.now()
                            };

                            console.log(`[DEBUG REVEAL] Request created:`, JSON.stringify(infoRequest, null, 2));

                            // We await this so the human SEES it before the bot continues.
                            // If we don't await, it might close too fast or get overridden.
                            try {
                                console.log(`[DEBUG REVEAL] Calling requestChoice for player ${human.id}...`);
                                await this.turnManager.requestChoice(infoRequest);
                                console.log(`[DEBUG REVEAL] requestChoice returned for player ${human.id}`);
                            } catch (e) {
                                // Ignore error if controller doesn't handle it or timeouts
                                console.warn("[DEBUG REVEAL] Failed to send reveal info to player", e);
                            }
                        }
                    } else {
                        console.log(`[DEBUG REVEAL] No turnManager or requestChoice available`);
                    }

                    // Check conditional logic
                    const condition = effect.conditional_put;
                    const ifType = condition?.if_type; // e.g. "character"

                    let matchesCondition = false;
                    if (ifType === 'character') {
                        matchesCondition = topCard.type === 'Character';
                    } else if (ifType === 'item') {
                        matchesCondition = topCard.type === 'Item';
                    }

                    // Create choice for opponent
                    // If matches: Valid options = Hand, Bottom (optional mechanism implied by "may put into hand")
                    // If no match: Valid options = Bottom (forced)

                    const options = [];

                    if (matchesCondition) {
                        options.push({ id: 'hand', display: 'Put into Hand', valid: true });
                        options.push({ id: 'bottom', display: 'Bottom of Deck', valid: true });
                    } else {
                        options.push({ id: 'bottom', display: 'Bottom of Deck (Not a Character)', valid: true });
                    }

                    const choiceRequest = {
                        id: 'choice_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
                        type: ChoiceType.REVEAL_AND_DECIDE,
                        playerId: opponent.id,
                        prompt: `Reveal: ${topCard.name}. ${matchesCondition ? 'Put into hand?' : 'Must go to bottom.'}`,
                        options: options,
                        source: {
                            card: context.card,
                            abilityName: context.abilityName || 'Reveal Effect',
                            player: player
                        },
                        // KEY: Pass revealed card in context for UI
                        context: {
                            revealedCard: topCard
                        },
                        min: 1,
                        max: 1
                    };

                    const response = await this.turnManager.requestChoice(choiceRequest);
                    const decision = response.selectedIds[0];

                    // Execute decision

                    if (decision === 'hand') {
                        moveCardToZone(opponent, topCard, ZoneType.Hand);
                        this.turnManager.logger.info(`[OpponentInteraction] ✋ ${opponent.name} put ${topCard.name} into hand`);
                    } else {
                        putCardsOnBottom(opponent, topCard);
                        this.turnManager.logger.info(`[OpponentInteraction] ⬇️ ${opponent.name} put ${topCard.name} on bottom of deck`);
                    }
                }
                break;

            default:
                this.turnManager.logger.warn(`[OpponentInteraction] Unhandled opponent effect: ${effect.type}`);
                break;
        }
    }
}
