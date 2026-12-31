import { BaseFamilyHandler } from './base-family-handler';
import type { GameContext } from '../executor';
import { ZoneType } from '../../models';
import { moveCardToZone, takeCardFromTop } from '../../state';
import { inTurnOrder } from '../../effects/discard';

/**
 * Utility Family Handler
 * Handles miscellaneous utility effects: card counting, attribute queries,
 * deck limits, simple state modifications, and ability grants
 */
export class UtilityFamilyHandler extends BaseFamilyHandler {

    constructor(executor: any) {
        super(executor);
    }

    async execute(effect: any, context: GameContext): Promise<void> {
        const player = context.player;
        const card = context.card;

        switch (effect.type) {
            case 'cards_in_hand':
                // Query: number of cards in hand (usually for conditions/counts)
                const handCount = player?.hand?.length || 0;
                this.turnManager.logger.info(`[Utility] 🃏 Cards in hand: ${handCount}`);
                // Store in context for use by other effects
                if (context.variables) {
                    context.variables.cards_in_hand = handCount;
                }
                break;

            case 'cards_in_opponent_hand':
                // Query: number of cards in opponent's hand
                const opponents = this.turnManager.game.getOpponents?.(player.id) || [];
                const oppHandCount = opponents[0]?.hand?.length || 0;
                this.turnManager.logger.info(`[Utility] 🃏 Cards in opponent hand: ${oppHandCount}`);
                if (context.variables) {
                    context.variables.cards_in_opponent_hand = oppHandCount;
                }
                break;

            case 'attribute_of_target':
                // Query: get attribute value from target
                const targets = await this.resolveTargets(effect.target, context);
                if (targets.length > 0) {
                    const target = targets[0];
                    const attrValue = target[effect.attribute];
                    this.turnManager.logger.info(`[Utility] 📊 Attribute ${effect.attribute} of ${target.name}: ${attrValue}`);
                    if (context.variables) {
                        context.variables.attribute_value = attrValue;
                    }
                }
                break;

            case 'deck_copy_limit':
                // Set deck construction limit for specific card
                if (!this.turnManager.game.state.deckLimits) {
                    this.turnManager.game.state.deckLimits = {};
                }
                this.turnManager.game.state.deckLimits[effect.cardName] = effect.limit;
                this.turnManager.logger.info(`[Utility] 📋 Deck limit for ${effect.cardName}: ${effect.limit}`);
                break;

            case 'deck_limit_increase':
                // Increase deck size limit
                const currentLimit = this.turnManager.game.state.deckSizeLimit || 60;
                this.turnManager.game.state.deckSizeLimit = currentLimit + effect.amount;
                this.turnManager.logger.info(`[Utility] 📋 Deck size limit increased by ${effect.amount} to ${this.turnManager.game.state.deckSizeLimit}`);
                break;

            case 'deck_limit_override':
                // Override deck limit for specific card
                if (!this.turnManager.game.state.deckLimits) {
                    this.turnManager.game.state.deckLimits = {};
                }
                this.turnManager.game.state.deckLimits[effect.cardName] = effect.limit;
                this.turnManager.logger.info(`[Utility] 📋 Deck limit override for ${effect.cardName}: ${effect.limit}`);
                break;

            case 'ink':
                // Add ink (usually means add cards to inkwell)
                const inkAmount = effect.amount || 1;
                // In Lorcana, "gain ink" typically means put top card of deck into inkwell
                for (let i = 0; i < inkAmount && player.deck.length > 0; i++) {
                    const inkCard = takeCardFromTop(player);
                    if (inkCard) {
                        inkCard.ready = false; // Enters exerted
                        moveCardToZone(player, inkCard, ZoneType.Inkwell);
                    }
                }
                this.turnManager.logger.info(`[Utility] 🎨 Gained ${inkAmount} ink`);
                break;

            case 'lore':
                // Gain lore directly
                const loreAmount = effect.amount || 1;
                player.lore = (player.lore || 0) + loreAmount;
                this.turnManager.logger.info(`[Utility] ⭐ Gained ${loreAmount} lore (total: ${player.lore})`);
                break;

            case 'self_status':
                // Set status on self
                if (card) {
                    card[effect.status] = effect.value;
                    this.turnManager.logger.info(`[Utility] 🔧 Set ${effect.status} = ${effect.value} on ${card.name}`);
                }
                break;

            case 'grant_activated_ability':
                // Grant activated ability to target
                const grantTargets = await this.resolveTargets(effect.target, context);
                grantTargets.forEach((target: any) => {
                    if (!target.grantedAbilities) {
                        target.grantedAbilities = [];
                    }
                    target.grantedAbilities.push(effect.ability);
                });
                this.turnManager.logger.info(`[Utility] ⚡ Granted activated ability to ${grantTargets.length} target(s)`);
                break;

            case 'choice':
                if (effect.target) {
                    // Resolve targets (triggers UI if needed via resolveTargets -> requestChoice)
                    const targets = await this.resolveTargets(effect.target, context);
                    this.turnManager.logger.info(`[Utility] ✅ Choice made: selected ${targets.length} target(s)`);

                    // Store in context for immediate use by subsequent effects in the chain
                    context.targets = targets;
                    (context as any).lastResolvedTargets = targets;
                } else if (effect.options) {
                    // Present choice to player (stub for now)
                    this.turnManager.logger.info(`[Utility] 🤔 Choice presented with ${effect.options?.length || 0} options (stub)`);
                    // In a real implementation, this would trigger UI choice selection
                }
                break;

            case 'event_target':
                // Reference to event target (used in triggered abilities)
                this.turnManager.logger.info(`[Utility] 🎯 Event target referenced (context-dependent)`);
                // This is typically handled by the trigger system, not executed directly
                break;

            case 'cascade':
                await this.executeCascade(effect, context);
                break;
            case 'each_player_chooses_action':
                await this.executeEachPlayerChoosesAction(effect, context);
                break;
            case 'play_additional_card':
                await this.executePlayAdditionalCard(effect, context);
                break;

            // §5/B1 (2026-08-17): migrated verbatim from executor.ts — resource effects.
            case 'additional_ink':
                // Grant the ability to ink an additional card this turn.
                context.player.canInkAdditional = true;
                this.turnManager.logger.info(`[Utility] ${context.player.name} can ink an additional card this turn`);
                break;

            case 'ink_from_hand':
                await this.executeInkFromHand(context);
                break;

            // §5/B1 (2026-08-17): migrated from executor.ts — a card enters play already damaged.
            case 'enters_with_damage': {
                const card = context.card;
                if (card) {
                    card.damage = (card.damage || 0) + effect.amount;
                    this.turnManager.logger.info(`[Utility] ${card.name} enters play with ${effect.amount} damage`);
                }
                break;
            }

            default:
                this.turnManager.logger.warn(`[Utility] Unhandled utility effect: ${effect.type}`);
                break;
        }
    }

    // §5/B1: "put a card from your hand into your inkwell" (player picks). Migrated from executor.
    private async executeInkFromHand(context: GameContext): Promise<void> {
        const player = context.player;
        if (player.hand.length === 0) {
            this.turnManager.logger.debug(`[Utility] ${player.name} has no cards to ink from hand`);
            return;
        }

        // `valid: true` is required — the selection UI disables options without it, which softlocked
        // the player (the ability cost is already spent and the prompt has no cancel).
        const options = player.hand.map((c: any) => ({ id: c.instanceId, display: c.name, card: c, valid: true }));
        const response = await this.turnManager.requestChoice({
            id: `ink_${Date.now()}`,
            type: 'target_card_in_hand',
            playerId: player.id,
            prompt: 'Choose a card to put into your inkwell',
            options,
            min: 1,
            max: 1,
            source: { card: undefined, player, abilityName: 'Ink Card' },
        });

        const selectedId = response?.selectedIds?.[0];
        const cardToInk = selectedId && player.hand.find((c: any) => c.instanceId === selectedId);
        if (!cardToInk) {
            this.turnManager.logger.debug(`[Utility] No card selected for ink.`);
            return;
        }

        const originalZone = cardToInk.zone || 'hand';
        moveCardToZone(player, cardToInk, ZoneType.Inkwell);
        if (this.turnManager.abilitySystem?.isRestricted?.('enter_inkwell_ready', player)) cardToInk.ready = false;
        this.turnManager.logger.info(`🖌️ ${player.name} put ${cardToInk.name} into their inkwell`);
        if (this.turnManager.trackZoneChange) {
            this.turnManager.trackZoneChange(cardToInk, originalZone, 'inkwell');
        }
    }

    // Migrated verbatim from executor.ts (§5). Execute multiple effects sequentially.
    private async executeCascade(effect: { type: 'cascade', effects: any[] }, context: GameContext): Promise<void> {
        for (const cascadeEffect of effect.effects) {
            await this.executor.execute(cascadeEffect, context);
        }
    }

    // Migrated verbatim from executor.ts (§5). Execute an action for each player.
    private async executeEachPlayerChoosesAction(
        effect: { type: 'each_player_chooses_action', action: any },
        context: GameContext
    ): Promise<void> {
        const players = inTurnOrder(this.turnManager, Object.values(this.turnManager.game.state.players) as any[]);
        for (const player of players) {
            // What one player's steps did says nothing about the next player's.
            await this.executor.execute(effect.action, { ...this.asPlayer(context, player), outcomes: {} });
        }

        if (this.turnManager) {
            this.turnManager.logger.info(`[EffectExecutor] Each player performed action`);
        }
    }

    // Migrated verbatim from executor.ts (§5). Enable playing an additional card this turn.
    private async executePlayAdditionalCard(effect: { type: 'play_additional_card', cardType?: string }, context: GameContext): Promise<void> {
        const player = context.player;

        if (!player.additionalPlays) {
            player.additionalPlays = {};
        }

        const cardType = effect.cardType || 'any';
        player.additionalPlays[cardType] = (player.additionalPlays[cardType] || 0) + 1;

        if (this.turnManager) {
            this.turnManager.logger.info(`${player.name} may play an additional ${cardType} card this turn`);
        }
    }
}
