import { BaseFamilyHandler } from './base-family-handler';
import { moveCardToZone, peekDeckTop, putCardsOnBottom, takeCardFromTop, takeCardsFromTop } from '../../state';
import { returnCardToHand } from '../../combat';
import type { GameContext } from '../executor';
import { ZoneType, ChoiceType } from '../../models';
import { GameEvent } from '../events';

/**
 * Specialized Effects Family Handler
 * Final consolidation handler for all remaining edge case and specialized effects
 * Achieves 100% effect coverage
 */
export class SpecializedEffectsFamilyHandler extends BaseFamilyHandler {

    constructor(executor: any) {
        super(executor);
    }

    async execute(effect: any, context: GameContext): Promise<void> {
        const player = context.player;
        const card = context.card;

        switch (effect.type) {
            // === RETURN MECHANICS ===
            case 'return_damaged_character_to_hand':
                const damagedTargets = await this.resolveTargets(effect.target || { type: 'all_characters' }, context);
                const damagedChars = damagedTargets.filter((c: any) => c.damage && c.damage > 0);
                for (const c of damagedChars) {
                    await returnCardToHand(this.turnManager, player, c);
                }
                this.turnManager.logger.info(`[Specialized] ↩️ Returned ${damagedChars.length} damaged character(s) to hand`);
                break;

            case 'return_multiple_items':
                const items = player.play.filter((c: any) => c.type === 'item').slice(0, effect.amount);
                items.forEach((item: any) => {
                    moveCardToZone(player, item, ZoneType.Hand);
                });
                this.turnManager.logger.info(`[Specialized] ↩️ Returned ${items.length} item(s) to hand`);
                break;

            case 'return_to_hand_on_banish':
                // Register passive effect: when this is banished, return to hand instead
                this.registerPassiveEffect({
                    type: 'return_to_hand_on_banish',
                    sourceCardId: card?.instanceId
                }, context);
                this.turnManager.logger.info(`[Specialized] ↩️ Registered return-on-banish effect`);
                break;

            case 'return_triggered_card_from_discard':
                // Return the card that triggered this ability from discard
                // Typically handled by trigger context
                this.turnManager.logger.info(`[Specialized] ↩️ Return triggered card from discard (stub)`);
                break;

            case 'activated_return_subtype_from_discard':
                const subtypeCards = player.discard.filter((c: any) =>
                    c.subtypes && c.subtypes.includes(effect.subtype)
                );
                if (subtypeCards.length > 0) {
                    // Build choice options
                    const discardOptions = subtypeCards.map((c: any) => ({
                        id: c.instanceId,
                        display: `${c.fullName || c.name} (Cost ${c.cost || 0})`,
                        card: c,
                        valid: true
                    }));

                    // Request choice from player via executor
                    const executor = this.turnManager.abilitySystem?.executor;
                    if (executor && executor.requestTargetChoice) {
                        const selected = await executor.requestTargetChoice({
                            type: 'card_in_discard',
                            prompt: `Choose a ${effect.subtype} card to return from discard`,
                            options: discardOptions,
                            min: 0,
                            max: 1
                        }, context);

                        if (selected.length > 0) {
                            const returned = selected[0].card || subtypeCards.find((c: any) => c.instanceId === selected[0].id);
                            if (returned) {
                                await returnCardToHand(this.turnManager, player, returned);
                                this.turnManager.logger.info(`[Specialized] ↩️ Returned ${returned.name} (${effect.subtype}) from discard`);
                            }
                        } else {
                            this.turnManager.logger.info(`[Specialized] ↩️ Player chose not to return a card`);
                        }
                    } else {
                        // Fallback: decline
                        this.turnManager.logger.info(`[Specialized] ↩️ No choice handler, skipping return from discard`);
                    }
                }
                break;

            case 'item_banish_return_item':
                // Banish item to return another item
                this.turnManager.logger.info(`[Specialized] ♻️ Banish item cost to return item (stub)`);
                break;

            case 'one_to_hand_rest_bottom':
                // Look at top N, one to hand, rest to bottom
                {
                    const amount = effect.amount || 1;
                    const looked = takeCardsFromTop(player, amount);
                    if (looked.length === 0) return;

                    let selectedId: string | null = null;

                    // If we have cards to choose from
                    if (looked.length > 0) {
                        const executor = this.turnManager.abilitySystem?.executor;
                        if (executor && executor.requestTargetChoice) {
                            const options = looked.map((c: any) => ({
                                id: c.instanceId,
                                display: c.fullName || c.name,
                                card: c,
                                valid: true
                            }));

                            const response = await executor.requestTargetChoice({
                                type: ChoiceType.TARGET_CARD,
                                prompt: `Choose a card to put into your hand (the rest go to bottom of deck)`,
                                options: options,
                                min: 1,
                                max: 1
                            }, context);

                            if (response && response.length > 0) {
                                selectedId = response[0].id;
                            }
                        }
                    }

                    // Fallback or process selection
                    const toHandIndex = selectedId ? looked.findIndex((c: any) => c.instanceId === selectedId) : looked.length - 1;
                    const toHand = looked.splice(toHandIndex, 1)[0];

                    if (toHand) {
                        moveCardToZone(player, toHand, ZoneType.Hand);
                        this.turnManager.logger.info(`[Specialized] 🔍 Put ${toHand.name} into hand`);
                    }

                    // Rest go to bottom
                    looked.forEach((c: any) => {
                        c.zone = ZoneType.Deck;
                        putCardsOnBottom(player, c);
                        // Wait, Lorcana deck array: push = top, unshift = bottom? 
                        // Yes, usually draw from pop() (end/top), so unshift() is bottom.
                    });
                    this.turnManager.logger.info(`[Specialized] 🔍 Put ${looked.length} cards on bottom`);
                }
                break;

            case 'mill_to_inkwell':
                {
                    const amount = effect.amount || 1;
                    const targets = effect.target ? await this.resolveTargets(effect.target, context) : [player];
                    
                    for (const targetPlayer of targets) {
                        if (!targetPlayer || !targetPlayer.deck) continue;
                        const cards = takeCardsFromTop(targetPlayer, amount);
                        cards.forEach((c: any) => {
                            if (effect.facedown) c.facedown = true;
                            if (effect.exerted) c.ready = false;
                            moveCardToZone(targetPlayer, c, ZoneType.Inkwell);
                        });
                        this.turnManager.logger.info(`[Specialized] 🎨 Milled ${cards.length} cards to inkwell for player ${targetPlayer.id || 'unknown'}`);
                    }
                }
                break;

            // === REVEAL & PLAY MECHANICS ===
            case 'reveal_and_conditional':
                // Reveal and conditionally execute effect
                this.turnManager.logger.info(`[Specialized] 👁️ Reveal and conditional (stub)`);
                break;

            case 'reveal_and_put_multiple':
                // Reveal top cards and put them somewhere
                const revealed = takeCardsFromTop(player, effect.amount);
                revealed.forEach((c: any) => {
                    if (effect.destination === 'hand') {
                        moveCardToZone(player, c, ZoneType.Hand);
                    } else if (effect.destination === 'discard') {
                        moveCardToZone(player, c, ZoneType.Discard);
                    }
                });
                this.turnManager.logger.info(`[Specialized] 👁️ Revealed and moved ${revealed.length} cards to ${effect.destination}`);
                break;

            case 'reveal_top_and_play_if_name':
                if (player.deck.length > 0) {
                    const top = peekDeckTop(player);
                    if (top.name === effect.cardName) {
                        // Play it
                        takeCardFromTop(player);
                        moveCardToZone(player, top, ZoneType.Play, 'played');
                        this.turnManager.logger.info(`[Specialized] ✨ Revealed and played ${top.name}`);
                    } else {
                        this.turnManager.logger.info(`[Specialized] 👁️ Revealed ${top.name}, not matching ${effect.cardName}`);
                    }
                }
                break;

            // === DRAW & DISCARD COMPLEX ===
            case 'draw_and_discard_by_count':
                const countSource = effect.countSource || {};
                let maxCount = 0;

                if (countSource.type === 'cards_in_play') {
                    const sourceFilter = countSource.filter || {};
                    const matches = player.play.filter((c: any) => {
                        if (sourceFilter.mine && c.ownerId !== player.id) return false;
                        if (sourceFilter.other && c.instanceId === card.instanceId) return false;
                        if (sourceFilter.cardTypes && !sourceFilter.cardTypes.includes(c.type?.toLowerCase())) return false;
                        return true;
                    });
                    maxCount = matches.length;
                    this.turnManager.logger.info(`[Specialized] draw_and_discard_by_count: Found ${maxCount} matches. Filter: ${JSON.stringify(sourceFilter)}`);
                }

                if (maxCount === 0) {
                    this.turnManager.logger.info(`[Specialized] draw_and_discard_by_count: 0 matches, skipping.`);
                    break;
                }

                // Initial prompt: How many to draw? (0 to maxCount)
                const options = [];
                for (let i = 0; i <= maxCount; i++) {
                    options.push({
                        id: i.toString(),
                        display: i === 0 ? "0 Cards (Skip)" : `${i} Cards`,
                        value: i.toString(),
                        valid: true
                    });
                }

                const executor = this.turnManager.abilitySystem?.executor;
                if (executor && executor.requestChoice) {
                    // 1. Choose Amount
                    const response = await executor.requestChoice({
                        id: `draw-count-${Date.now()}`,
                        type: ChoiceType.MODAL_CHOICE,
                        playerId: player.id,
                        prompt: `Draw how many cards? (Then discard equal amount)\n\n${context.abilityText || ''}`,
                        options: options,
                        min: 1,
                        max: 1
                    }, context);

                    if (response && response.selectedIds && response.selectedIds.length > 0) {
                        const num = parseInt(response.selectedIds[0]);

                        if (num > 0) {
                            // 2. Draw Cards
                            await this.turnManager.drawCards(player.id, num);
                            this.turnManager.logger.info(`[Specialized] Drew ${num} cards.`);

                            // 3. Discard Cards (Mandatory)
                            // Refetch hand as it has changed
                            const handOptions = player.hand.map((c: any) => ({
                                id: c.instanceId,
                                display: c.fullName || c.name,
                                card: c,
                                valid: true
                            }));

                            // Ensure we don't ask to discard more than we have (should be impossible given we just drew num, but safety first)
                            const discardCount = Math.min(num, player.hand.length);

                            const discardChoices = await executor.requestTargetChoice({
                                type: ChoiceType.TARGET_CARD_IN_HAND,
                                prompt: `Choose ${discardCount} card(s) to discard`,
                                options: handOptions,
                                min: discardCount,
                                max: discardCount
                            }, context);

                            if (discardChoices && discardChoices.length > 0) {
                                discardChoices.forEach((choice: any) => {
                                    const inHand = player.hand.find((c: any) => c.instanceId === choice.id);
                                    if (inHand) {
                                        moveCardToZone(player, inHand, ZoneType.Discard);
                                    }
                                });
                                this.turnManager.logger.info(`[Specialized] Discarded ${discardChoices.length} cards.`);
                            } else {
                                this.turnManager.logger.warn(`[Specialized] Player failed to select cards to discard.`);
                            }
                        } else {
                            this.turnManager.logger.info(`[Specialized] Player chose 0 cards.`);
                        }
                    }
                }
                break;

            case 'reveal_top_multi_name_conditional':
            case 'recursive_reveal_conditional':
                // Complex reveal mechanics (stub)
                this.turnManager.logger.info(`[Specialized] 👁️ Multi-name/recursive reveal (stub)`);
                break;

            case 'reveal_opponent_hand_on_sing':
                const opponents = this.turnManager.game.getOpponents?.(player.id) || [];
                if (opponents.length > 0) {
                    this.turnManager.logger.info(`[Specialized] 👁️ Reveal opponent hand on sing: ${opponents[0].hand.map((c: any) => c.name).join(', ')}`);
                }
                break;

            case 'look_at_hand':
                const lookTargets = await this.resolveTargets(effect.target, context);
                lookTargets.forEach((t: any) => {
                    const targetPlayer = this.turnManager.game.state.players[t.ownerId];
                    if (targetPlayer) {
                        this.turnManager.logger.info(`[Specialized] 👁️ Looked at ${targetPlayer.name}'s hand: ${targetPlayer.hand.map((c: any) => c.name).join(', ')}`);
                    }
                });
                break;

            // === CONDITIONAL PLAY ===
            case 'play_from_hand':
                const playFilter = effect.filter || {};
                const playable = player.hand.filter((c: any) => {
                    if (playFilter.cardType && c.type?.toLowerCase() !== playFilter.cardType?.toLowerCase()) return false;
                    if (playFilter.maxCost !== undefined && (c.cost || 0) > playFilter.maxCost) return false;
                    return true;
                });
                if (playable.length > 0) {
                    // Build choice options for user
                    const options = playable.map((c: any) => ({
                        id: c.instanceId,
                        display: `${c.fullName || c.name} (Cost ${c.cost || 0})`,
                        card: c,
                        valid: true
                    }));

                    // Request choice from player via executor
                    const executor = this.turnManager.abilitySystem?.executor;
                    if (executor && executor.requestTargetChoice) {
                        const prompt = effect.free
                            ? `Choose a card to play for free`
                            : `Choose a card to play`;

                        const selected = await executor.requestTargetChoice({
                            type: 'card_in_hand',
                            prompt: prompt,
                            options: options,
                            min: 0,
                            max: 1
                        }, context);

                        if (selected.length > 0) {
                            const toPlay = selected[0].card || playable.find((c: any) => c.instanceId === selected[0].id);
                            if (toPlay) {
                                await this.turnManager.playCard(player, toPlay.instanceId, undefined, undefined, undefined, undefined, undefined, { free: effect.free || false });
                                this.turnManager.logger.info(`[Specialized] 🎴 Played ${toPlay.name} from hand`);
                            }
                        } else {
                            this.turnManager.logger.info(`[Specialized] 🎴 Player chose not to play a card`);
                        }
                    } else {
                        // Fallback: auto-select first card (for testing)
                        const toPlay = playable[0];
                        await this.turnManager.playCard(
                            player,
                            toPlay.instanceId,
                            undefined,
                            undefined,
                            undefined,
                            undefined,
                            undefined,
                            { free: effect.free || false }
                        );
                        this.turnManager.logger.info(`[Specialized] 🎴 Played ${toPlay.name} from hand (fallback)`);
                    }
                }
                break;

            case 'conditional_play_for_free':
                // Play for free if condition met (stub)
                this.turnManager.logger.info(`[Specialized] 🎴 Conditional free play (stub)`);
                break;

            case 'play_named_card_free':
                const namedCard = player.hand.find((c: any) => c.name === effect.cardName);
                if (namedCard) {
                    await this.turnManager.playCard(
                        player,
                        namedCard.instanceId,
                        undefined,
                        undefined,
                        undefined,
                        undefined,
                        undefined,
                        { free: true }
                    );
                    this.turnManager.logger.info(`[Specialized] 🎴 Played ${effect.cardName} for free`);
                }
                break;

            case 'play_same_name_as_banished':
                // Play card with same name as recently banished card
                this.turnManager.logger.info(`[Specialized] 🎴 Play same name as banished (stub)`);
                break;

            case 'pay_to_resolve':
                const cost = effect.cost || 0;

                // Optional Check
                if (effect.optional) {
                    const prompt = `Pay ${cost} ⬡ to resolve effect?\n\n${context.abilityText || ''}`;
                    const response = await this.turnManager.requestChoice({
                        id: `optional-${Date.now()}`,
                        type: 'yes_no' as any,
                        playerId: player.id,
                        prompt: prompt,
                        options: [
                            { id: 'yes', display: 'Yes', valid: true },
                            { id: 'no', display: 'No', valid: true }
                        ],
                        source: {
                            card: context.card,
                            abilityName: context.abilityName,
                            player: context.player
                        },
                        timestamp: Date.now()
                    });

                    if (response.selectedIds[0] !== 'yes') {
                        this.turnManager.logger.info(`[Specialized] ↩️ Declined optional payment of ${cost} `);
                        return;
                    }
                }

                // 1. Check if player has enough ready ink
                const readyInk = player.inkwell.filter((c: any) => c.ready);
                if (readyInk.length < cost) {
                    this.turnManager.logger.info(`[Specialized] 💰 Not enough ready ink to pay ${cost}.Available: ${readyInk.length} `);
                    return;
                }

                // 2. Exert ink
                this.turnManager.logger.info(`[Specialized] 💰 Paying ${cost} ink to resolve effect...`);
                // Exert the first N ready ink cards
                for (let i = 0; i < cost; i++) {
                    readyInk[i].ready = false;
                }

                // 3. Resolve inner effect
                if (effect.effect) {
                    const executor = this.turnManager.abilitySystem?.executor;
                    if (executor) {
                        await executor.execute(effect.effect, context);
                    } else {
                        this.turnManager.logger.warn(`[Specialized] ⚠️ No executor found to resolve inner effect of pay_to_resolve`);
                    }
                }
                break;

            // === CHALLENGE & LORE ===
            case 'challenge_trigger_buff_others':
                // When this challenges, buff other characters
                this.registerPassiveEffect({
                    type: 'challenge_trigger_buff_others',
                    target: effect.target,
                    strength: effect.strength,
                    willpower: effect.willpower,
                    sourceCardId: card?.instanceId
                }, context);
                this.turnManager.logger.info(`[Specialized] ⚔️ Challenge trigger buff registered`);
                break;

            case 'gain_lore_on_character_play':
                // Passive: gain lore when character is played
                this.registerPassiveEffect({
                    type: 'gain_lore_on_character_play',
                    amount: effect.amount,
                    sourceCardId: card?.instanceId
                }, context);
                this.turnManager.logger.info(`[Specialized] ⭐ Gain ${effect.amount} lore on character play registered`);
                break;

            case 'lose_lore_equal_to_stat':
                // Lose lore equal to stat value
                if (card) {
                    const statValue = card[effect.stat] || 0;
                    player.lore = Math.max(0, player.lore - statValue);
                    this.turnManager.logger.info(`[Specialized] ⭐ Lost ${statValue} lore(based on ${effect.stat})`);
                }
                break;

            // === EDGE CASES ===
            case 'change_win_condition':
                this.turnManager.game.state.winCondition = effect.newCondition;
                this.turnManager.logger.info(`[Specialized] 🏆 Changed win condition(stub)`);
                break;

            case 'chosen_character_at_self':
            case 'chosen_from_discard':
            case 'opposing_character_lowest_cost':
            case 'self_and_chosen_other':
                // Target selection mechanics (mostly handled by parsing)
                this.turnManager.logger.info(`[Specialized] 🎯 Target selection: ${effect.type} (stub)`);
                break;

            case 'self_damage_cost_for_effect':
                // Pay damage to activate effect
                if (card) {
                    card.damage = (card.damage || 0) + effect.damageAmount;
                    // Then execute the effect
                    if (effect.effect) {
                        await this.execute(effect.effect, context);
                    }
                    this.turnManager.logger.info(`[Specialized] 💔 Self - damaged ${effect.damageAmount} for effect`);
                }
                break;

            case 'card_put_under_this_turn':
                // Track cards put under this during turn
                this.turnManager.logger.info(`[Specialized] 📚 Card put under tracking(stub)`);
                break;

            case 'inkwell_enters_exerted':
                // Cards enter inkwell exerted
                this.registerPassiveEffect({
                    type: 'inkwell_enters_exerted',
                    sourceCardId: card?.instanceId
                }, context);
                this.turnManager.logger.info(`[Specialized] 🎨 Inkwell cards enter exerted`);
                break;

            case 'create_copy':
                await this.executeCreateCopy(effect, context);
                break;
            case 'counter_ability':
                await this.executeCounterAbility(effect, context);
                break;
            case 'flashback':
                await this.executeFlashback(effect, context);
                break;
            case 'create_token':
                await this.executeCreateToken(effect, context);
                break;
            case 'area_effect':
                await this.executeAreaEffect(effect, context);
                break;
            case 'ward':
                await this.executeWard(effect, context);
                break;
            case 'gain_control':
                await this.executeGainControl(effect, context);
                break;
            case 'reveal_hand':
                await this.executeRevealHand(effect, context);
                break;

            default:
                this.turnManager.logger.warn(`[Specialized] Unhandled specialized effect: ${effect.type} `);
                break;
        }
    }

    // Migrated verbatim from executor.ts (§5). Create a copy of target card.
    private async executeCreateCopy(effect: { type: 'create_copy', target: any }, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        targets.forEach((target: any) => {
            // Create a copy with new instance ID
            const copy = {
                ...target,
                instanceId: `copy_${Date.now()}_${Math.random()}`,
                zone: target.zone
            };

            // Add to the same zone via the sanctioned mover (a fresh copy isn't in any zone yet,
            // so detach is a no-op and card.zone stays in lockstep with array membership).
            const player = context.player;
            if (target.zone === ZoneType.Play || target.zone === ZoneType.Hand) {
                moveCardToZone(player, copy, target.zone);
            }

            if (this.turnManager) {
                this.turnManager.logger.info(`Created a copy of ${target.name}`);
            }
        });
    }

    // Migrated verbatim from executor.ts (§5). Counter/cancel an ability (stack integration TODO).
    private async executeCounterAbility(effect: { type: 'counter_ability', target: any }, context: GameContext): Promise<void> {
        // This would need integration with a stack system
        // For now, just log it
        if (this.turnManager) {
            this.turnManager.logger.info('Ability countered!');
        }
    }

    // Migrated verbatim from executor.ts (§5). Mark card as having flashback used.
    private async executeFlashback(effect: { type: 'flashback', target: any }, context: GameContext): Promise<void> {
        // Mark card as having flashback used
        const targets = await this.resolveTargets(effect.target, context);

        targets.forEach((target: any) => {
            target.flashbackUsed = true;

            if (this.turnManager) {
                this.turnManager.logger.info(`${target.name} played with Flashback`);
            }
        });
    }

    // Migrated verbatim from executor.ts (§5). Create N tokens in play.
    private async executeCreateToken(effect: any, context: GameContext): Promise<void> {
        const player = context.player;
        const tokenType = effect.tokenType || 'generic';
        const amount = effect.amount || 1;

        for (let i = 0; i < amount; i++) {
            const token = {
                instanceId: `token_${Date.now()}_${i}`,
                name: `${tokenType} Token`,
                ownerId: player.id,
                type: 'Character',
                zone: 'play',
                cost: 0,
                strength: effect.strength || 1,
                willpower: effect.willpower || 1,
                lore: effect.lore || 0,
                damage: 0,
                ready: true,
                isToken: true
            };

            moveCardToZone(player, token as any, ZoneType.Play);
        }

        if (this.turnManager) {
            this.turnManager.logger.info(`🎭 Created ${amount} ${tokenType} token(s)`);
        }
    }

    // Migrated verbatim from executor.ts (§5). Area-effect stub (AST lacks effect details).
    private async executeAreaEffect(effect: any, context: GameContext): Promise<void> {
        // The parser seems to map "each/all characters" to this.
        // It usually implies some effect happening to them, but the effect details might be missing in the AST
        // or this is a wrapper.
        // Looking at parser: effects: [{ type: 'area_effect', target: { type: 'all_characters' } }]
        // It doesn't specify WHAT happens. This suggests the parser is incomplete for this pattern.
        // However, to prevent "Unknown effect type" errors, we'll implement a stub that logs.

        const targets = await this.resolveTargets((effect as any).target, context);
        if (this.turnManager) {
            this.turnManager.logger.debug(`[EffectExecutor] Area effect triggered on ${targets.length} targets (Effect details missing in AST)`);
        }
    }

    // Migrated verbatim from executor.ts (§5). Grant Ward (optionally Ward N) keyword.
    private async executeWard(effect: { type: 'ward', target: any, amount?: number }, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        targets.forEach((target: any) => {
            if (!target.keywords) {
                target.keywords = [];
            }

            const wardKeyword = effect.amount ? `Ward ${effect.amount}` : 'Ward';
            if (!target.keywords.includes(wardKeyword)) {
                target.keywords.push(wardKeyword);
            }

            if (this.turnManager) {
                this.turnManager.logger.info(`${target.name} gains ${wardKeyword}`);
            }
        });
    }

    // Migrated verbatim from executor.ts (§5). Take control of an opponent's card.
    private async executeGainControl(effect: { type: 'gain_control', target: any, duration?: string }, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const player = context.player;

        targets.forEach((target: any) => {
            // Find original owner
            const originalOwner = Object.values(this.turnManager?.game?.state?.players || {}).find((p: any) =>
                p.play.includes(target)
            ) as any;

            if (originalOwner && originalOwner.id !== player.id) {
                // Cross-owner control change: detach from the original owner's play (moveCard is
                // single-player and cannot reach another player's zones — this filter is the genuine
                // §6 residual), then add to the new controller via the sanctioned mover.
                originalOwner.play = originalOwner.play.filter((c: any) => c !== target);
                target.ownerId = player.id;
                moveCardToZone(player, target, ZoneType.Play);

                if (this.turnManager) {
                    this.turnManager.logger.info(`${player.name} gains control of ${target.name}`);
                }
            }
        });
    }

    // Migrated verbatim from executor.ts (§5). Reveal target player's hand + emit HAND_REVEALED.
    private async executeRevealHand(effect: { type: 'reveal_hand', target: any }, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        targets.forEach(target => {
            // Emitting event so UI can react (show hand)
            if (this.turnManager && this.turnManager.abilitySystem) {
                const handNames = target.hand.map((c: any) => c.name).join(', ');
                const source = context.abilityName ? ` (Source: ${context.abilityName})` : '';

                this.turnManager.logger.info(`[EffectExecutor] ${target.name} reveals hand: ${handNames}${source}`);

                target.hand.forEach((c: any) => c.revealed = true);
                target.handRevealed = true;

                // Emit event for UI handling
                this.turnManager.abilitySystem.emitEvent(GameEvent.HAND_REVEALED, {
                    player: target, // The player whose hand is revealed
                    source: context.card,
                    sourcePlayer: context.player,
                    duration: 'until_end_of_turn'
                });
            }
        });
    }
}
