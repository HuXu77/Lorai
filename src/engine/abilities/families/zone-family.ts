/**
 * ZoneFamilyHandler - Zone Transfer Effect Handlers
 * ==================================================
 * 
 * Handles all zone transfer effects (moving cards between zones):
 * - return_to_hand: Return cards from play to hand
 * - return_self: Return self to hand
 * - return_from_discard: Return cards from discard to hand/deck
 * - banish: Move cards to discard (banish)
 * - bounce_all: Return all matching cards to hand
 * - put_into_inkwell: Put cards into inkwell
 * 
 * @module ZoneFamilyHandler
 * @since 1.0.0
 */

import { BaseFamilyHandler } from './base-family-handler';
import type { GameContext } from '../executor';
import type { EffectAST, TargetAST } from '../effect-ast';
import { ZoneType } from '../../models';
import { moveCardToZone, putCardsOnTop, takeCardFromTop } from '../../state';
import { returnCardToHand } from '../../combat';
import { putCardUnder } from '../../effects/put-card-under';
import { recordOutcome } from '../../conditions/outcome';

export class ZoneFamilyHandler extends BaseFamilyHandler {

    constructor(executor: any) {
        super(executor);
    }

    setTurnManager(turnManager: any): void {
        this.turnManager = turnManager;
    }


    /**
     * Route zone-related effects to handlers
     */
    async execute(effect: any, context: GameContext): Promise<void> {
        switch (effect.type) {
            case 'return_to_hand':
                await this.executeReturnToHand(effect, context);
                break;
            case 'return_self':
                await this.executeReturnToHand(effect, context, true);
                break;
            case 'return_from_discard':
                await this.executeReturnFromDiscard(effect, context);
                break;
            case 'banish':
                await this.executeBanish(effect, context);
                break;
            case 'bounce_all':
                await this.executeBounceAll(effect, context);
                break;
            case 'put_into_inkwell':
                await this.executePutIntoInkwell(effect, context);
                break;
            case 'opponent_deck_to_inkwell':
                await this.executeOpponentDeckToInkwell(effect, context);
                break;
            case 'return_multiple_with_cost_filter':
                await this.executeReturnMultipleWithCostFilter(effect, context);
                break;
            case 'sacrifice':
                await this.executeSacrifice(effect, context);
                break;
            case 'vanish':
                await this.executeVanish(effect, context);
                break;
            case 'put_top_card_under':
                await this.executePutTopCardUnder(effect, context);
                break;
            case 'keyword':
                await this.executeKeyword(effect, context);
                break;
            case 'boost':
                await this.executeBoost(effect, context);
                break;
            case 'put_card_under':
                await this.executePutCardUnder(effect, context);
                break;
            default:
                this.turnManager?.logger.warn(`ZoneFamilyHandler: Unknown effect type ${effect.type}`);
        }
    }

    // §5/B1 (2026-08-17): migrated from executor.ts. The only keyword handled inline as an EFFECT is
    // Boost ("pay N ink to put the top card of your deck under this character"); everything else is a
    // static/parsed keyword handled elsewhere. Kept verbatim.
    private async executeKeyword(effect: any, context: GameContext): Promise<void> {
        if (effect.keyword?.toLowerCase() !== 'boost') return;

        const boostCost = effect.keywordValueNumber || parseInt(effect.keywordValue || '0');
        const player = context.player;

        const availableInk = player.inkwell.filter((c: any) => c.ready).length;
        if (availableInk < boostCost) {
            this.turnManager?.logger.debug(`[BOOST] Not enough ink to Boost. Need ${boostCost}, have ${availableInk}`);
            return;
        }

        let paid = 0;
        for (const ink of player.inkwell) {
            if (ink.ready && paid < boostCost) { ink.ready = false; paid++; }
        }
        this.turnManager?.logger.action(player.name, `Paid ${boostCost} ink to Boost`);

        const targetCharacter = context.card;
        if (!targetCharacter || player.deck.length === 0) {
            this.turnManager?.logger.debug(`[BOOST] No target or empty deck.`);
            return;
        }

        const cardToPlace = takeCardFromTop(player)!;
        (cardToPlace as any).ready = true;
        await putCardUnder(this.turnManager, targetCharacter, cardToPlace, { facedown: true });
        this.turnManager?.logger.info(`📥 Placed facedown card under ${targetCharacter.name} (${targetCharacter.meta.cardsUnder.length} total)`);
    }

    // §5/B1 (2026-08-17): migrated verbatim from executor.ts. Boost — place the top deck card under
    // this character facedown (ink cost + usage limits handled by TurnManager for activated abilities).
    private async executeBoost(effect: any, context: GameContext): Promise<void> {
        if (!this.turnManager) return;
        const card = context.card;
        // Fetch fresh player from game state (context.player may be stale).
        const player = this.turnManager.game.state.players[context.player.id];

        if (player.deck.length === 0) {
            this.turnManager.logger.debug(`[${player.name}] No cards in deck to Boost.`);
            return;
        }
        const topCard = takeCardFromTop(player)!;
        await putCardUnder(this.turnManager, card, topCard, { facedown: true });
        this.turnManager.logger.action(player.name, `${card.name} Boost: Placed card facedown under character (${card.meta.cardsUnder.length} total)`);
        // Recalculate static abilities so conditional buffs (e.g. Flynn Rider) pick up the change.
        this.turnManager.recalculateEffects();
    }

    // §5/B1 (2026-08-17): migrated verbatim from executor.ts. "Put a card under a chosen character"
    // (currently source: top_of_deck). Also stamps the boost usage marker so the UI hides the button.
    private async executePutCardUnder(effect: any, context: GameContext): Promise<void> {
        if (!this.turnManager) return;
        const player = context.player;
        const source = effect.source; // e.g. 'top_of_deck'
        const facedown = effect.facedown !== false;
        const optional = effect.optional || false;

        const targets = await this.resolveTargets(effect.target, context);
        if (targets.length === 0) {
            this.turnManager.logger.debug(`[executePutCardUnder] ${optional ? 'No target/cancelled, skipping optional.' : 'No target found.'}`);
            return;
        }
        const targetCharacter = targets[0];

        let cardToPlace: any = null;
        if (source === 'top_of_deck') {
            if (player.deck.length > 0) {
                cardToPlace = takeCardFromTop(player)!;
            } else if (!optional) {
                this.turnManager.logger.debug(`[${player.name}] No cards in deck to place under ${targetCharacter.name}.`);
                return;
            }
        } else {
            this.turnManager.logger.warn(`[executePutCardUnder] Unsupported source: ${source}`);
            return;
        }

        if (cardToPlace) {
            await putCardUnder(this.turnManager, targetCharacter, cardToPlace, { facedown });
            this.turnManager.logger.info(`📥 Placed ${facedown ? 'facedown card' : cardToPlace.name} under ${targetCharacter.name} (${targetCharacter.meta.cardsUnder.length} total)`);
            if (!targetCharacter.meta.usedAbilities) targetCharacter.meta.usedAbilities = {};
            targetCharacter.meta.usedAbilities.boost = this.turnManager.game.state.turnCount;
            this.turnManager.recalculateEffects();
        }
    }

    // Migrated verbatim from executor.ts (§5). Force sacrifice of cards (move to discard).
    private async executeSacrifice(effect: { type: 'sacrifice', target: TargetAST, amount?: number }, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const amount = effect.amount || targets.length;

        const toSacrifice = targets.slice(0, amount);

        toSacrifice.forEach((target: any) => {
            const player = context.player;

            moveCardToZone(player, target, ZoneType.Discard);

            if (this.turnManager) {
                this.turnManager.logger.info(`${player.name} sacrifices ${target.name}`);
            }
        });
    }

    // Migrated verbatim from executor.ts (§5). Character with Vanish banishes itself.
    private async executeVanish(effect: Extract<EffectAST, { type: 'vanish' }>, context: GameContext): Promise<void> {
        // Vanish only triggers when opponent targets this character
        // The context.card is the card with Vanish
        const card = context.card;

        if (!this.turnManager || !card) {
            return;
        }

        const owner = this.turnManager.game.getPlayer(card.ownerId);

        // Banish this character (move to discard)
        this.turnManager.banishCard(owner, card);

        const source = context.abilityName ? ` (Source: ${context.abilityName})` : '';
        this.turnManager.logger.info(`[EffectExecutor] ${card.name} vanished (banished itself)${source}`);
    }

    // Migrated verbatim from executor.ts (§5). Put the top card of a deck facedown under a character.
    private async executePutTopCardUnder(effect: Extract<EffectAST, { type: 'put_top_card_under' }>, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        if (!this.turnManager) return;

        for (const target of targets) {
            const owner = this.turnManager.game.getPlayer(target.ownerId);

            if (owner.deck.length > 0) {
                const card = takeCardFromTop(owner);
                if (card) {
                    await putCardUnder(this.turnManager, target, card, { facedown: true });

                    if (this.turnManager) {
                        this.turnManager.logger.info(`[EffectExecutor] Put top card of deck under ${target.name}`);
                    }
                }
            } else {
                if (this.turnManager) {
                    this.turnManager.logger.info(`[EffectExecutor] ${owner.name} has no cards in deck to put under ${target.name}`);
                }
            }
        }
    }

    /**
     * Return cards to hand
     */
    private async executeReturnToHand(effect: any, context: GameContext, isSelfTarget: boolean = false): Promise<void> {
        if (!this.turnManager) return;

        let targets: any[] = [];
        if (isSelfTarget) {
            targets = [context.card];
        } else {
            targets = await this.resolveTargets(effect.target, context);
        }

        recordOutcome(context, 'returned', targets);
        for (const target of targets) {
            const owner = this.turnManager.game.getPlayer(target.ownerId);
            if (!owner) continue;

            // Reset card state when returning to hand (location itself is moveCard's job).
            target.ready = true;   // Cards in hand are always ready
            target.damage = 0;     // Clear damage when leaving play
            await returnCardToHand(this.turnManager, owner, target);
        }

        if (this.turnManager) {
            const targetNames = targets.map((t: any) => t.name).join(', ');
            // Use logger.effect so it shows up in Ability/Action logs
            this.turnManager.logger.effect(context.card.name, 'returned to hand', targetNames, {
                category: 'ABILITY', // Ensure it maps to Ability log
                ability: context.abilityName
            });
        }
    }

    /**
     * Return cards from discard to hand/deck
     */
    private async executeReturnFromDiscard(effect: any, context: GameContext): Promise<void> {
        const player = context.player;
        if (!player?.discard) return;

        const targets = await this.resolveTargets(effect.target, context);
        const destination = effect.destination || 'hand';

        if (this.turnManager?.logger?.debug) {
            this.turnManager.logger.debug(`[ZoneFamily] Resolved ${targets.length} targets from discard`);
        }

        recordOutcome(context, 'returned', targets.filter((card: any) => player.discard.includes(card)));
        for (const card of targets) {
            const index = player.discard.indexOf(card);
            if (index !== -1) {
                if (destination === 'hand') {
                    await returnCardToHand(this.turnManager, player, card);
                } else if (destination === 'top_of_deck') {
                    // putCardsOnTop detaches from discard and sets card.zone.
                    putCardsOnTop(player, card);
                }

                if (this.turnManager) {
                    this.turnManager.logger.effect(player.name, `returned from discard to ${destination}`, card.name, {
                        ability: context.abilityName
                    });
                }
            }
        }
    }

    /**
     * Banish cards (move to discard)
     */
    private async executeBanish(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        recordOutcome(context, 'banished', []);

        if (!this.turnManager) return;

        // Check if optional via executor's checkOptional
        if (effect.optional && this.executor?.checkOptional) {
            const shouldExecute = await this.executor.checkOptional(
                effect, context,
                `Do you want to banish ${targets.length > 1 ? targets.length + ' cards' : 'card'}?`
            );
            if (!shouldExecute) return;
        }

        targets.forEach((target: any) => {
            const targetPlayer = this.turnManager.game.getPlayer(target.ownerId);
            this.turnManager.banishCard(targetPlayer, target);
        });
        // The move is immediate even though banishCard's triggers are not awaited.
        recordOutcome(context, 'banished', targets.filter((target: any) => target.zone === ZoneType.Discard));

        const targetNames = targets.map((t: any) => t.name).join(', ');
        this.turnManager.logger.effect(context.card.name, 'banished', targetNames, {
            targets: targets.map((t: any) => t.name),
            ability: context.abilityName
        });
    }

    /**
     * Return all matching cards to hand
     */
    private async executeBounceAll(effect: any, context: GameContext): Promise<void> {
        if (!this.turnManager) return;

        const allPlayers = Object.values(this.turnManager.game.state.players);

        for (const player of allPlayers as any[]) {
            const cardsToBounce = player.play.filter((card: any) => {
                if (!effect.filter) return true;
                if (effect.filter.type && card.type !== effect.filter.type) return false;
                if (effect.filter.damaged && card.damage === 0) return false;
                return true;
            });

            for (const card of cardsToBounce) {
                card.ready = true;
                card.damage = 0;
                await returnCardToHand(this.turnManager, player, card);

                this.turnManager!.logger.effect(context.card.name, 'returned to hand', card.name, {
                    player: player.name,
                    ability: context.abilityName
                });
            }
        }
    }

    /**
     * Put cards into inkwell
     */
    private async executePutIntoInkwell(effect: any, context: GameContext): Promise<void> {
        if (!this.turnManager) return;

        const targets = await this.resolveTargets(effect.target, context);
        const exerted = effect.exerted || false;

        targets.forEach((card: any) => {
            const owner = this.turnManager.game.getPlayer(card.ownerId);
            if (!owner) return;

            card.ready = !exerted && !this.turnManager.abilitySystem?.isRestricted?.('enter_inkwell_ready', owner);
            moveCardToZone(owner, card, ZoneType.Inkwell);

            if (this.turnManager) {
                this.turnManager.logger.info(`${card.name} put into inkwell${exerted ? ' (exerted)' : ''}`);
            }
        });
    }

    /**
     * Opponent puts top card of their deck into inkwell (Sudden Scare chained effect)
     * The "opponent" is determined by the target owner from the previous put_into_inkwell effect.
     */
    private async executeOpponentDeckToInkwell(effect: any, context: GameContext): Promise<void> {
        if (!this.turnManager) return;

        // Determine which player to affect
        // For Sudden Scare, the target is the owner of the character that was just moved
        // This is passed via the 'target_owner' target type, but we can also determine from context
        // The context.targetCard should be set from the previous effect's target

        let targetPlayerId: string | undefined;

        // Try to get from context (the character that was moved belongs to this player)
        const ctx = context as any;
        if (ctx.targetCard) {
            targetPlayerId = ctx.targetCard.ownerId;
        }

        // Fallback: If targeting is 'target_owner', use the opponent of the active player
        if (!targetPlayerId && effect.target?.type === 'target_owner') {
            // Find opponent of context.player
            const allPlayers = Object.values(this.turnManager.game.state.players) as any[];
            const opponent = allPlayers.find((p: any) => p.id !== context.player.id);
            if (opponent) {
                targetPlayerId = opponent.id;
            }
        }

        if (!targetPlayerId) {
            this.turnManager.logger.warn('[ZoneFamily] Could not determine target player for opponent_deck_to_inkwell');
            return;
        }

        const targetPlayer = this.turnManager.game.getPlayer(targetPlayerId);
        if (!targetPlayer || targetPlayer.deck.length === 0) {
            this.turnManager.logger.info(`[ZoneFamily] ${targetPlayer?.name || 'Target player'} has no cards in deck`);
            return;
        }

        const amount = effect.amount || 1;

        for (let i = 0; i < amount; i++) {
            if (targetPlayer.deck.length === 0) break;

            // Take from top of deck (end of array)
            const card = takeCardFromTop(targetPlayer);
            if (card) {
                card.ready = !effect.exerted && !this.turnManager.abilitySystem?.isRestricted?.('enter_inkwell_ready', targetPlayer); // Facedown is visual only; ready/exerted is functional
                moveCardToZone(targetPlayer, card, ZoneType.Inkwell);

                this.turnManager.trackZoneChange(card, 'deck', 'inkwell');
                this.turnManager.logger.info(`[ZoneFamily] ${targetPlayer.name} puts ${card.name} from deck into inkwell (facedown)`);
            }
        }
    }

    /**
     * Return multiple cards with cost filter (from play to hand)
     */
    private async executeReturnMultipleWithCostFilter(effect: any, context: GameContext): Promise<void> {
        if (!this.turnManager) return;

        const player = context.player;
        const amount = effect.amount || 0;
        const maxCost = effect.maxCost;
        const filter = effect.filter;

        // Gather all characters in play from ALL players
        let allCharacters: any[] = [];
        Object.values(this.turnManager.game.state.players).forEach((p: any) => {
            allCharacters = allCharacters.concat(p.play);
        });

        // Filter by cost and type
        const validTargets = allCharacters.filter((c: any) => {
            if (filter && filter.cardType && c.type !== filter.cardType && !c.keywords?.includes(filter.cardType)) {
                // Continue to other checks
            }
            return c.cost <= maxCost;
        });

        if (validTargets.length === 0) {
            this.turnManager.logger.info(`[ZoneFamily] No valid targets found for return_multiple_with_cost_filter (Max Cost: ${maxCost})`);
            return;
        }

        // Prioritize returning opponent's cards
        const opponentTargets = validTargets.filter((c: any) => c.ownerId !== player.id);

        let returnedCount = 0;

        // Return opponent cards
        for (const target of opponentTargets) {
            if (returnedCount >= amount) break;

            const owner = this.turnManager.game.getPlayer(target.ownerId);
            moveCardToZone(owner, target, ZoneType.Hand);
            this.turnManager.logger.info(`[ZoneFamily] Returned ${target.name} to ${owner.name}'s hand`);
            this.turnManager.trackZoneChange(target, 'play', 'hand');
            returnedCount++;
        }
    }
}
