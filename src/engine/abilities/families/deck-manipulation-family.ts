import type { PlayOptions } from '../../game-actions/play-card-action';
import { waysToPlay } from '../../game-actions/ways-to-play';
import { millCards } from '../../effects/mill';
import { BaseFamilyHandler } from './base-family-handler';
import type { GameContext } from '../executor';
import { ZoneType, ChoiceType } from '../../models';
import { matchesCardFilter } from '../filters';
import { drawCard, moveCardToZone, peekCardsFromTop, peekDeckTop, putCardsOnBottom, putCardsOnTop, takeCardFromTop } from '../../state';
import { returnCardToHand } from '../../combat';
import { recordOutcome } from '../../conditions/outcome';
import { isPerAmount, perAmount } from '../../conditions/for-each';
import { chooseAndDiscard, discardCards, effectsCanDiscard, inTurnOrder, randomCards } from '../../effects/discard';

/**
 * Deck Manipulation Family Handler
 * Handles 12 deck/discard manipulation effect types:
 * - shuffle_into_deck
 * - put_from_discard_to_top
 * - put_from_discard_to_deck
 * - return_from_discard_to_hand
 * - play_from_discard
 * - look_at_top_cards
 * - rearrange_top_cards
 * - look_and_move_to_top_or_bottom
 * - discard_hand_draw
 * - can_put_from_discard_as_ink
 * - can_play_from_discard
 * - reveal_top_and_gain_lore
 */
export class DeckManipulationFamilyHandler extends BaseFamilyHandler {
    constructor(executor: any) {
        super(executor);
    }


    async execute(effect: any, context: GameContext): Promise<void> {
        const player = context.player;
        if (!player) return;

        switch (effect.type) {
            case 'put_on_top':
                await this.executePutOnTop(effect, context);
                break;
            case 'put_on_bottom':
                await this.executePutOnBottom(effect, context);
                break;
            case 'mill':
                await this.executeMill(effect, context);
                break;
            case 'mill_until':
                await this.executeMillUntil(effect, context);
                break;
            case 'look_at_top':
                await this.executeLookAtTop(effect, context);
                break;
            case 'we_know_the_way':
                await this.executeWeKnowTheWay(effect, context);
                break;

            case 'shuffle_own_deck':
                // Shuffle the acting player's deck in place (e.g. Let's Get Dangerous).
                this.shuffleArray(player.deck);
                this.turnManager.logger.info(`[DeckManipulation] 🔀 ${player.name} shuffled their deck`, {
                    effectType: 'shuffle_own_deck'
                });
                break;

            case 'shuffle_into_deck':
                await this.shuffleIntoDeck(effect, context);
                break;

            case 'shuffle_self_into_deck':
                // Shuffle the source card into the deck
                if (context.card) {
                    const card = context.card;
                    const originalZone = card.zone;
                    moveCardToZone(player, card, ZoneType.Deck);

                    // Shuffle
                    this.shuffleArray(player.deck);

                    this.turnManager.logger.info(`[DeckManipulation] 🔀 Shuffled ${card.name} (from ${originalZone}) into deck`);
                }
                break;

            case 'put_from_discard_to_top':
                // Put specific card from discard to top of deck
                if (player.discard.length > 0) {
                    // Simplified: take first matching card or any card
                    const card = player.discard[player.discard.length - 1];
                    if (card) {
                        putCardsOnTop(player, card);

                        this.turnManager.logger.info(`[DeckManipulation] ⬆️ Put card from discard to top of deck`, {
                            effectType: 'put_from_discard_to_top',
                            card: card.name
                        });
                    }
                }
                break;

            case 'put_from_discard_to_deck':
                // Put cards from discard into deck (shuffled)
                const discardAmount = Math.min(effect.amount || 1, player.discard.length);
                const cardsFromDiscard = player.discard.slice(0, discardAmount);

                cardsFromDiscard.forEach((card: any) => {
                    moveCardToZone(player, card, ZoneType.Deck);
                });

                this.shuffleArray(player.deck);

                this.turnManager.logger.info(`[DeckManipulation] 🔄 Put ${cardsFromDiscard.length} card(s) from discard to deck`, {
                    effectType: 'put_from_discard_to_deck',
                    count: cardsFromDiscard.length
                });
                break;

            case 'return_from_discard_to_hand':
                // Return cards from discard to hand
                const returnAmount = Math.min(effect.amount || 1, player.discard.length);
                const returnedCards = player.discard.slice(player.discard.length - returnAmount);

                returnedCards.forEach((card: any) => {
                    moveCardToZone(player, card, ZoneType.Hand);
                });

                this.turnManager.logger.info(`[DeckManipulation] ↩️ Returned ${returnedCards.length} card(s) from discard to hand`, {
                    effectType: 'return_from_discard_to_hand',
                    count: returnedCards.length,
                    cards: returnedCards.map((c: any) => c.name)
                });
                break;



            case 'play_from_inkwell': {
                const inInkwell = player.inkwell.filter((c: any) => this.executor.checkFilter(c, effect.filter ?? {}, context));
                if (inInkwell.length === 0) break;
                const [fromInkwell] = await this.executor.requestTargetChoice({
                    type: 'card', prompt: 'Choose a card from your inkwell to play', min: effect.optional ? 0 : 1, max: 1,
                    options: inInkwell.map((c: any) => ({ id: c.instanceId, display: c.fullName || c.name, card: c, valid: true })),
                }, context);
                if (fromInkwell) await this.executor.playCard(fromInkwell.card, context, { free: effect.free });
                break;
            }

            case 'shuffle_from_discard':
                // Shuffle chosen cards from discard into deck
                const shuffleTargets = effect.target ? await this.resolveTargets(effect.target, context)
                    : player.discard.filter((card: any) => this.executor.checkFilter(card, effect.filter, context)); // all of them
                if (shuffleTargets.length > 0) {
                    const owners = new Set<any>(shuffleTargets.map((card: any) => this.turnManager.game.state.players[card.ownerId] ?? player));
                    shuffleTargets.forEach((card: any) => {
                        moveCardToZone(player, card, ZoneType.Deck);
                    });
                    owners.forEach(owner => this.shuffleArray(owner.deck)); // "any discard … into its player's deck"
                    this.turnManager.logger.info(`[DeckManipulation] 🔀 shuffled ${shuffleTargets.length} card(s) from discard into deck`, {
                        effectType: 'shuffle_from_discard',
                        count: shuffleTargets.length
                    });
                }
                break;

            case 'move_hand_to_bottom_deck':
                // Move entire hand to bottom of deck
                const handSize = player.hand.length;
                if (handSize > 0) {
                    const handCards = [...player.hand];
                    // Add to bottom (start of array)
                    // Note: If deck is [bottom ... top], unshfting puts at bottom.
                    // If deck is [top ... bottom], push puts at bottom.
                    // Lorai codebase convention: pop() draws from 'top' (end of array).
                    // So index 0 is bottom.
                    handCards.forEach((card: any) => {
                        putCardsOnBottom(player, card);
                    });

                    this.turnManager.logger.info(`[DeckManipulation] ⬇️ Moved ${handSize} hand cards to bottom of deck`, {
                        effectType: 'move_hand_to_bottom_deck',
                        count: handSize
                    });
                }
                break;

            case 'balance_hand': {
                // "they choose and discard cards until they have 2 / they draw until they have 2"
                const them = effect.target === 'active_player' ? context.eventContext?.player ?? player : player;
                const excess = them.hand.length - (effect.amount ?? effect.count);
                if (excess > 0) {
                    await this.executor.execute({ type: 'choose_and_discard', amount: excess }, { ...context, player: them });
                } else if (excess < 0) {
                    await this.drawCards(them, -excess);
                }
                break;
            }

            case 'move_to_top_or_bottom':
                // Move target cards to top or bottom of deck
                const moveTargets = await this.resolveTargets(effect.target, context);
                const destination = effect.destination || 'bottom';

                if (moveTargets.length > 0) {
                    moveTargets.forEach((card: any) => {
                        // putCardsOnTop/Bottom detach from the card's current zone and set card.zone.
                        if (destination === 'top') {
                            putCardsOnTop(player, card);
                        } else {
                            putCardsOnBottom(player, card);
                        }
                    });

                    this.turnManager.logger.info(`[DeckManipulation] ↕️ Moved ${moveTargets.length} cards to ${destination} of deck`, {
                        effectType: 'move_to_top_or_bottom',
                        destination,
                        count: moveTargets.length
                    });
                }
                break;

            case 'look_at_top_cards':
                // Look at top N cards (information effect)
                const lookAmount = effect.amount || 1;

                const topCards = player.deck.slice(-lookAmount);

                this.turnManager.logger.info(`[DeckManipulation] 👀 Looking at top ${topCards.length} card(s)`, {
                    effectType: 'look_at_top_cards',
                    cards: topCards.map((c: any) => c.name)
                });
                break;

            case 'rearrange_top_cards':
                // Rearrange/move top cards (passive)
                this.registerPassiveEffect({
                    type: effect.type,
                    amount: effect.amount,
                    sourceCardId: context.card?.instanceId
                }, context);
                break;

            case 'look_and_move_to_top_or_bottom':
                await this.executeRevealAndMoveToTopOrBottom(effect, context);
                break;

            case 'discard_hand':
            case 'discard_random': {
                // "Each player discards 3 cards at random", "discard your hand"
                const soFar: any[] = [];
                const players = await this.executor.resolvePlayerTargets(effect.target, context);
                for (const discarding of inTurnOrder(this.turnManager, players)) {
                    const cards = effect.type === 'discard_hand'
                        ? [...discarding.hand] : randomCards(discarding, effect.amount);
                    await discardCards(this.turnManager, discarding, cards, { context, soFar });
                }
                break;
            }

            case 'discard_hand_draw':
                // Discard hand and draw new cards
                // Support multiple targets (e.g. "Each player") if specified
                let discardDrawTargets = [player]; // Default to self
                if (effect.target) {
                    discardDrawTargets = inTurnOrder(this.turnManager,
                        await this.executor.resolvePlayerTargets(effect.target, context));
                }

                for (const targetPlayer of discardDrawTargets) {
                    // Ensure target is a player (resolveTargets might return cards if misconfigured, but type: 'all_players' returns players)
                    if (!targetPlayer.hand || !targetPlayer.deck) continue;

                    const discardedCount = targetPlayer.hand.length;
                    await discardCards(this.turnManager, targetPlayer, [...targetPlayer.hand], { context });

                    // Draw new cards
                    const drawAmount = effect.amount || discardedCount;

                    // Use turnManager if available for safe draw
                    if (this.turnManager && this.turnManager.drawCards) {
                        // We can't easily use turnManager.drawCards for opponent if it assumes context.
                        // But BaseFamilyHandler.drawCards uses turnManager.drawCards(player, amount).
                        await this.turnManager.drawCards(targetPlayer.id, drawAmount);
                    } else {
                        // Fallback manual draw
                        for (let i = 0; i < drawAmount && targetPlayer.deck.length > 0; i++) {
                            drawCard(targetPlayer);
                        }
                    }

                    this.turnManager.logger.info(`[DeckManipulation] 🔄 ${targetPlayer.name} discarded ${discardedCount}, drew ${drawAmount}`, {
                        effectType: 'discard_hand_draw',
                        player: targetPlayer.name,
                        discarded: discardedCount,
                        drew: drawAmount
                    });
                }
                break;

            case 'reveal_top_and_gain_lore':
                // Reveal top card and gain lore based on cost
                if (player.deck.length > 0) {
                    const revealedCard = peekDeckTop(player);
                    const loreGained = revealedCard.cost || 0;
                    player.lore += loreGained;

                    this.turnManager.logger.info(`[DeckManipulation] 🎯 Revealed ${revealedCard.name}, gained ${loreGained} lore`, {
                        effectType: 'reveal_top_and_gain_lore',
                        card: revealedCard.name,
                        lore: loreGained
                    });
                }
                break;

            case 'can_put_from_discard_as_ink':
            case 'can_play_from_discard':
                // Passive abilities for discard interaction
                this.registerPassiveEffect({
                    type: effect.type,
                    filter: effect.filter,
                    sourceCardId: context.card?.instanceId
                }, context);

                this.turnManager.logger.info(`[DeckManipulation] 📖 Discard interaction ability registered`, {
                    effectType: effect.type
                });
                break;

            case 'scry':
                await this.executeScry(effect, context);
                break;

            case 'headless_horseman_combo':
                // Shuffle hand into deck
                const handCards = [...player.hand];
                handCards.forEach((c: any) => {
                    moveCardToZone(player, c, ZoneType.Deck);
                });
                this.shuffleArray(player.deck);

                // Draw 3 cards
                this.turnManager.drawCards(player.id, 3);

                this.turnManager.logger.info(`[DeckManipulation] 🎃 Headless Horseman Combo: Shuffled hand, drew 3`, {
                    effectType: 'headless_horseman_combo',
                    shuffledCount: handCards.length
                });
                break;

            case 'search_deck':
                await this.searchDeck(effect, context);
                break;

            case 'reveal_until':
                this.revealUntil(effect, context);
                break;

            case 'return_from_inkwell':
                await this.returnFromInkwell(effect, context);
                break;

            case 'reveal_top_card':
            case 'reveal_top_deck':
                const revealAmount = effect.amount || 1;
                const revealing: any[] = effect.everyone ? Object.values(this.turnManager.game.state.players) : [player];
                const revealed = revealing.flatMap(p => p.deck.slice(-revealAmount));
                recordOutcome(context, 'revealed', revealed);
                this.turnManager.logger.info(`[DeckManipulation] 👁️ Revealed top ${revealed.length} card(s)`, {
                    effectType: 'reveal_top_card',
                    cards: revealed.map((c: any) => c.name)
                });
                if (revealed.length > 0) {
                    // Legacy support for chained effects check
                    (context.eventContext as any).revealedCard = revealed[revealed.length - 1];
                }
                break;

            case 'look_and_choose':
            case 'look_at_cards':
                // Look at top N, choose M to hand, rest to bottom (usually)
                const lookN = effect.amount || 1;
                const chooseM = effect.chooseAmount || 1;

                await this.handleLookAndChoose(player, lookN, chooseM, effect.destination || 'bottom');
                break;

            case 'look_and_distribute':
            case 'look_and_rearrange':
                // Scry: Look at top N, put any number on bottom/top
                await this.handleLookAndDistribute(player, effect.amount || 1, effect.destination || 'bottom');
                break;

            case 'play_with_top_card_revealed':
                this.registerPassiveEffect({
                    type: 'play_with_top_card_revealed',
                    sourceCardId: context.card?.instanceId
                }, context);
                this.turnManager.logger.info(`[DeckManipulation] 👁️ Play with top card revealed registered`);
                break;

            case 'reveal_hand_opponent_choice_discard':
            case 'play_reveal_opponent_hand_choice_discard':
                // Target opponent reveals hand, you choose card to discard
                // Since this is opponent interaction, usually handled by OpponentInteractionFamily
                // But if routed here, we handle it or delegate.
                // Given the name 'reveal_hand...', it fits DeckManipulation (info/discard).
                // But OpponentInteraction handles 'opponent_reveals_hand_you_choose_discard'.
                // We should probably alias or implement share logic.
                await this.handleRevealHandOpponentChoice(context, effect);
                break;


            case 'return_from_discard':
                // Return target from discard to hand
                // Targets usually resolved by executor via generic resolving? No, family handler resolves targets if specific logic needed.
                // But passed in 'effect' has target AST.
                // We need to resolve targets here if not passed in context.
                // context.targets might not be populated if routed deeply.
                // Let's assume we need to resolve.

                // Note: resolving targets in discard requires the resolver to search discard.
                const targets = await this.executor.resolveTargets(effect.target, context);

                for (const card of targets) {
                    await returnCardToHand(this.turnManager, player, card);
                    this.turnManager.logger.info(`[DeckManipulation] Returned ${card.name} from discard to hand`);
                }
                break;

            case 'put_from_discard':
                // Put target from discard into play
                const putTargets = await this.executor.resolveTargets(effect.target, context);

                putTargets.forEach((card: any) => {
                    card.ready = !effect.exerted; // Exerted if specified
                    card.damage = 0; // Reset damage? Yes usually.
                    moveCardToZone(player, card, ZoneType.Play);

                    // Trigger 'on_play' effects?
                    // Usually "put into play" triggers "enters play" abilities but NOT "play" triggers (cost payment etc).
                    // We should probably rely on game state manager to handle triggers if possible, but minimal for now.

                    this.turnManager.logger.info(`[DeckManipulation] Put ${card.name} from discard into play`);
                });
                break;

            // APP-612 b25: play a specific card FROM HAND (Hades - Double Dealer plays a character
            // with the same name as the one banished for the cost). Delegates to the executor, which
            // owns the hand self-selection + same_as_banished sentinel resolution.
            case 'play_card':
                await this.executor.executePlayCard(effect, context);
                break;

            case 'play_from_discard':
                recordOutcome(context, 'played', []);
                // Play card from discard (paying cost or free). Always YOUR discard, which most
                // parsers leave out of the target.
                const playTarget = effect.target ?? (effect.filter && { type: 'chosen_card_in_discard', filter: effect.filter });
                const options: PlayOptions = { free: effect.free, exerted: effect.enters_exerted || effect.exerted, shift: effect.shift };
                // What can't be paid for, or has nothing to be shifted onto, can't be chosen
                const unplayable = effect.free && !effect.shift ? [] : player.discard
                    .filter((card: any) => waysToPlay(this.turnManager, player, card, options).length === 0).map((card: any) => card.instanceId);
                let playTargets = await this.executor.resolveTargets(
                    playTarget && typeof playTarget === 'object'
                        ? { ...playTarget, filter: { ...playTarget.filter, mine: true, ...(unplayable.length && { excludeIds: unplayable }) } }
                        : playTarget,
                    context
                );

                // Self-target fallback, for cards whose own ability plays them out of the
                // discard (Lilo - Escape Artist: "if this card is in your discard, you may
                // play her").
                //
                // The card must actually be a LEGAL target of this effect. Without that
                // check, an effect that found no valid target fell back to replaying the
                // card that was resolving it — which re-ran that card's own effect, found
                // no target again, and looped until the process died.
                //
                // Metamorphosis ("Shift a character from your discard for free", an Action
                // filtered to cardType 'character') did exactly this whenever the discard
                // held no character: it played *itself* 2,215 times and OOM-killed the
                // vitest worker, which surfaced only as a silent "Worker exited
                // unexpectedly" and quietly dropped 7-26 tests from every full run.
                const selfIsInDiscard = context.card
                    && context.card.zone === ZoneType.Discard;
                const selfIsLegalTarget = context.card
                    && matchesCardFilter(context.card, (playTarget as any)?.filter);

                if (playTargets.length === 0 && selfIsInDiscard && selfIsLegalTarget) {
                    playTargets = [context.card];
                }

                const playedCards: any[] = [];
                for (const card of playTargets) {
                    if (!await this.executor.playCard(card, context, options)) continue;
                    playedCards.push(card);
                    // "… then put it on the bottom of your deck instead of into your discard."
                    if (effect.destination === 'bottom') putCardsOnBottom(player, card);
                }
                recordOutcome(context, 'played', playedCards);
                break;

            case 'put_from_hand_to_deck': {
                // Put X cards from hand to top/bottom of deck
                const any = effect.amount === 'any';
                const amount = any ? player.hand.length : effect.amount || 1;
                const destination = effect.destination || 'top';
                recordOutcome(context, 'moved', []);

                // Request choice from hand
                if (this.turnManager && this.turnManager.requestChoice) {
                    const options = player.hand.map((c: any) => ({
                        id: c.instanceId,
                        display: c.name,
                        card: c,
                        valid: true
                    }));

                    // If not enough cards, just use what we have (or should it be conditioned?)
                    // Generally actions do as much as possible.
                    const maxChoice = Math.min(amount, player.hand.length);
                    if (maxChoice === 0) return;

                    const response = await this.turnManager.requestChoice({
                        id: `put-hand-deck-${Date.now()}`,
                        type: 'choose_card_from_zone' as any, // Usually maps to Hand selection
                        playerId: player.id,
                        prompt: `Choose ${any ? 'any number of' : maxChoice} card(s) to put on ${destination} of your deck.`,
                        options: options,
                        min: any ? 0 : maxChoice,
                        max: maxChoice,
                        source: {
                            card: context.card,
                            abilityName: context.abilityName || 'Effect',
                            abilityText: context.abilityText,
                            player: player
                        },
                        timestamp: Date.now()
                    });

                    const selectedIds = response.selectedIds || [];
                    recordOutcome(context, 'moved', player.hand.filter((c: any) => selectedIds.includes(c.instanceId)));

                    // Process selected cards
                    selectedIds.forEach((id: string) => {
                        const card = player.hand.find((c: any) => c.instanceId === id);
                        if (card) {
                            // putCardsOnTop/Bottom detach from hand and set card.zone.
                            if (destination === 'top') {
                                putCardsOnTop(player, card);
                            } else {
                                putCardsOnBottom(player, card);
                            }

                            this.turnManager.logger.info(`[DeckManipulation] Moved ${card.name} from hand to ${destination} of deck`);
                        }
                    });
                } else {
                    // Fallback for tests without interaction: Move valid number from end of hand array
                    const count = Math.min(amount, player.hand.length);
                    const cards = player.hand.slice(player.hand.length - count);

                    cards.forEach((card: any) => {
                        // putCardsOnTop/Bottom detach from hand and set card.zone.
                        if (destination === 'top') {
                            putCardsOnTop(player, card);
                        } else {
                            putCardsOnBottom(player, card);
                        }
                    });
                }
                break;
            }

            // === BATCH 13: Inkwell & Naming Mechanics ===
            case 'all_inkwell':
                // Move all cards from deck to inkwell
                const allCards = [...player.deck];
                allCards.forEach((card: any) => {
                    card.exerted = true; // Cards enter inkwell exerted
                    moveCardToZone(player, card, ZoneType.Inkwell);
                });
                this.turnManager.logger.info(`[DeckManipulation] 🎨 Moved ${allCards.length} cards from deck to inkwell`);
                break;

            case 'put_into_inkwell': {
                // Put card into inkwell (from deck top or generic target)
                // Ported from Executor legacy method
                const source = (effect as any).source;
                const exerted = (effect as any).exerted;

                // 1. Legacy support for 'source' property (e.g. One Jump Ahead)
                if (source === 'deck_top') {
                    if (player.deck.length > 0) {
                        const card = peekDeckTop(player); // Peek
                        const originalZone = card.zone || 'deck';

                        moveCardToZone(player, card, ZoneType.Inkwell);

                        if (this.turnManager.trackZoneChange) {
                            this.turnManager.trackZoneChange(card, originalZone, ZoneType.Inkwell);
                        }

                        if (exerted || this.turnManager.abilitySystem?.isRestricted?.('enter_inkwell_ready', player)) {
                            card.ready = false;
                        }

                        this.turnManager.logger.info(`[DeckManipulation] ${player.name} put top card of deck into inkwell (exerted: ${!!exerted}).`);
                    }
                    break;
                }

                // 2. Generic target support
                const inkTargets = effect.target === 'top_of_deck' // "the top 3 cards of your deck" (Capsize)
                    ? peekCardsFromTop(player, effect.amount ?? 1).reverse()
                    : await this.executor.resolveTargets(effect.target?.type === 'chosen_card'
                        ? { ...effect.target, prompt: 'Choose a card to put into your inkwell' } : effect.target, context);

                if (inkTargets.length > 0) {
                    inkTargets.forEach((card: any) => {
                        // Determine owner
                        let owner = player;
                        if (card.ownerId !== player.id) {
                            const ownerPlayer = Object.values(this.turnManager.game.state.players).find((p: any) => p.id === card.ownerId);
                            if (ownerPlayer) owner = ownerPlayer;
                        }

                        const originalZone = card.zone || 'play';

                        // Before the move: the cards under this one enter the inkwell the same way. A card
                        // that was exerted in play enters it ready, unless the text says "exerted".
                        card.ready = !exerted && !this.turnManager.abilitySystem?.isRestricted?.('enter_inkwell_ready', owner);

                        moveCardToZone(owner, card, ZoneType.Inkwell);

                        if (this.turnManager.trackZoneChange) {
                            this.turnManager.trackZoneChange(card, originalZone, ZoneType.Inkwell);
                        }

                        this.turnManager.logger.info(`🖌️ Put ${card.name} into inkwell${exerted ? ' (exerted)' : ''}`);
                    });
                }
                break;
            }

            case 'look_and_play':
                await this.lookAndPlay(effect, context);
                break;

            case 'look_and_move': {
                // Ported logic from executeLookAndMove
                // "Look at the top 4 cards of chosen player's deck": you choose, their cards move.
                const [deckOwner] = effect.deckOf ? await this.executor.resolvePlayerTargets(effect.deckOf, context) : [player];
                recordOutcome(context, 'moved', []);
                // "… equal to the number of cards under him. Put all revealed character cards …" (Bambi)
                const amount = isPerAmount(effect.amount) ? perAmount(effect.amount, { ...context, turnManager: this.turnManager } as any) : effect.amount;
                const filter = effect.filter;
                const destination = effect.destination;
                const all = effect.moveAmount === 'all';
                const moveAmount = effect.moveAmount || 1;
                const restDestination = effect.restDestination || 'bottom';

                if (!deckOwner || deckOwner.deck.length === 0 || amount === 0) return;

                const lookAmount = Math.min(amount, deckOwner.deck.length);
                const lookedCards: any[] = peekCardsFromTop(deckOwner, lookAmount).reverse(); // top first

                if (this.turnManager) {
                    this.turnManager.logger.info(`[DeckManipulation] ${player.name} looks at top ${lookedCards.length} cards`);
                }

                let cardsToMove: any[] = [];
                const placeOf = new Map<any, string>(); // where a pick has its own (Everything Else Is Obsolete)
                let cardsRemaining = [...lookedCards];
                const intoInkwell = (card: any) => {
                    card.ready = false; // "facedown and exerted", on every card that does this
                    moveCardToZone(deckOwner, card, ZoneType.Inkwell);
                    this.turnManager.trackZoneChange(card, 'deck', 'inkwell');
                };

                if (all) {
                    cardsToMove = lookedCards.filter(c => !filter || this.executor.checkFilter(c, filter, context));
                } else if (filter || effect.picks || effect.optional || moveAmount < amount) {
                    // Choice required
                    // 1. Filtered choice
                    // "Up to 1 character card and up to 1 item card" is one choice after the other
                    for (const pick of effect.picks ?? [{ filter, amount: moveAmount }]) {
                        const place = pick.destination ?? destination;
                        const options = lookedCards.map((c: any) => {
                            const isValid = !cardsToMove.includes(c) && (!pick.filter || this.executor.checkFilter(c, pick.filter, context));
                            return {
                                id: c.instanceId,
                                display: c.name,
                                valid: isValid,
                                invalidReason: isValid ? undefined : 'Not a valid selection',
                                card: c
                            };
                        });

                        if (effect.picks && !options.some(option => option.valid)) continue;
                        if (!this.turnManager.requestChoice) { // nobody to ask
                            cardsToMove.push(...options.filter((o: any) => o.valid).slice(0, pick.amount).map((o: any) => o.card));
                            continue;
                        }
                        const response = await this.turnManager.requestChoice({
                            id: `look-and-move-${Date.now()}`,
                            type: 'choose_card_from_zone' as any, // ChoiceType.CHOOSE_CARD_FROM_ZONE
                            playerId: player.id,
                            prompt: `Choose ${pick.amount} card(s) to put ${place === 'top' || place === 'bottom' ? `on the ${place} of the deck` : `into ${place}`}`,
                            options: options,
                            min: (effect as any).optional ? 0 : Math.min(pick.amount, options.length),
                            max: pick.amount,
                            source: {
                                card: context.card,
                                abilityName: context.abilityName,
                                abilityText: context.abilityText,
                                player: player
                            },
                            context: { lookedCards }
                        });

                        const picked = options.filter((o: any) => o.valid && response?.selectedIds?.includes(o.id));
                        // In the order they were chosen, which is their order on the deck
                        picked.sort((a: any, b: any) => response.selectedIds.indexOf(a.id) - response.selectedIds.indexOf(b.id));
                        for (const { card } of picked.slice(0, pick.amount)) {
                            cardsToMove.push(card);
                            placeOf.set(card, place);
                        }
                    }
                } else {
                    // No choice (move all?)
                    // If moveAmount == amount, it's automatic.
                    cardsToMove = lookedCards;
                }

                // Process Moved Cards
                cardsToMove.forEach((card: any) => {
                    cardsRemaining = cardsRemaining.filter((c: any) => c.instanceId !== card.instanceId);
                    const place = placeOf.get(card) ?? destination;

                    if (place === 'hand') {
                        moveCardToZone(deckOwner, card, ZoneType.Hand);
                    } else if (place === 'inkwell') {
                        intoInkwell(card);
                    } else if (place === 'top') {
                        putCardsOnTop(deckOwner, card);
                    } else if (place === 'bottom') {
                        putCardsOnBottom(deckOwner, card);
                    }

                    this.turnManager.logger.info(`[DeckManipulation] Moved ${card.name} to ${place}`);
                });

                recordOutcome(context, 'moved', cardsToMove);
                if (effect.reveal) {
                    this.turnManager.logger.effect(player.name, 'Revealed', cardsToMove.map((c: any) => c.fullName || c.name).join(', ') || 'no card');
                }

                // Process Remaining Cards (Rest Destination)
                if (cardsRemaining.length > 0) {
                    // Logic to order cards if multiple
                    if (cardsRemaining.length > 1 && (restDestination === 'bottom' || restDestination === 'top') && this.turnManager?.requestChoice) {
                        const options = cardsRemaining.map((c: any) => ({
                            id: c.instanceId,
                            display: c.name,
                            valid: true,
                            card: c
                        }));

                        const response = await this.turnManager.requestChoice({
                            id: `order-rest-${Date.now()}`,
                            playerId: player.id,
                            type: ChoiceType.ORDER_CARDS,
                            prompt: `Order ${cardsRemaining.length} cards to put on ${restDestination} of your deck.`,
                            options: options,
                            min: cardsRemaining.length,
                            max: cardsRemaining.length,
                            timestamp: Date.now()
                        });

                        if (response.selectedIds && response.selectedIds.length > 0) {
                            // Reorder cardsRemaining based on selection
                            // Note: Frontend usually returns top-to-bottom order
                            // For 'bottom', we usually want the LAST card in the list to be the deepest? 
                            // Or does the user order them such that selectedIds[0] is the "first" to go in?
                            // Convention: ORDER_CARDS returns [top-most, ..., bottom-most] visual order.
                            // If putting on BOTTOM:
                            // We typically want the "top-most" of the stack to be the one *closest* to the deck body?
                            // Or does order matter for bottom? Yes.
                            // Let's assume returned order is the stack order.

                            const ordered: any[] = [];
                            response.selectedIds.forEach((id: string) => {
                                const c = cardsRemaining.find((card: any) => card.instanceId === id);
                                if (c) ordered.push(c);
                            });

                            if (ordered.length === cardsRemaining.length) {
                                cardsRemaining = ordered;
                            }
                        }
                    }

                    if (restDestination === 'bottom') {
                        // For bottom: Unshift puts them at the start of the array.
                        // If cardsRemaining is [A, B, C] (where A is top of this stack, C is bottom)
                        // Deck: [Existing Bottom ... Existing Top] (index 0 is bottom)
                        // If we unshift(A, B, C), it becomes [A, B, C, Existing...] ? No.
                        // Array.unshift(A, B, C) adds them to the beginning. 
                        // If we want A to be the "top" of the bottom stack (closest to deck), and C to be the absolute bottom:
                        // We should ensure the order is correct.
                        // Lorai deck convention: index 0 is BOTTOM, index N is TOP.
                        // So to put on bottom, we unshift.
                        // If we have stack [A, B, C] where A is 'top' relative to B and C.
                        // We want deck to look like [C, B, A, Existing...].
                        // So we should unshift them in reverse order?
                        // Or just unshift(...cardsRemaining)?
                        // MDN: arr.unshift(1, 2) -> [1, 2, arr...]
                        // So if we unshift(A, B, C), A is at index 0 (bottom-most), B at 1, C at 2.
                        // This means A becomes the absolute bottom card.
                        // If the user ordered them [A, B, C], they likely expect A to be "top" of this packet?
                        // Usually "Order cards" means "First one you click is top"? Or "First one is top"?
                        // Let's assume the user orders Top -> Bottom.
                        // So A is top, C is bottom.
                        // We want C at index 0, A at index 2.
                        // So we should unshift(C, B, A).
                        // Which is cardsRemaining.reverse().

                        // BUT: Let's verify standard behavior.
                        // If I order [1, 2], 1 is top.
                        // Deck should be [2, 1, Existing...].
                        // unshift(2, 1) -> [2, 1, ...]
                        // So we need to reverse the list if unshifting multiple items to preserve "Top->Bottom" semantic of the list.
                        // Actually, if we use unshift(...items), items[0] becomes the first element.
                        // So unshift(A, B) -> [A, B, ...]
                        // If A is Top, B is Bottom.
                        // Result: [A, B, ...] -> A is index 0 (Bottom-most).
                        // This contradicts "A is Top".
                        // Use case: Put on bottom.
                        // User orders [A, B]. A is Top, B is Bottom.
                        // We want Deck: [B, A, Existing...].
                        // arr.unshift(B, A) -> [B, A, ...]
                        // So we need to reverse the order before unshifting if the input list is Top->Bottom.

                        // Let's assume selectedIds is [Top, ..., Bottom].
                        // So we reverse it to [Bottom, ..., Top].
                        // Then unshift(...[Bottom, ..., Top]) -> [Bottom, ..., Top, Existing...]
                        // Which is correct (Top is close to Existing).

                        if (cardsRemaining.length > 1) {
                            cardsRemaining.reverse();
                        }

                        putCardsOnBottom(deckOwner, ...cardsRemaining);
                    } else if (restDestination === 'top') {
                        // For top: Push adds to end.
                        // List [A, B] (A Top, B Bottom).
                        // We want [Existing..., B, A].
                        // Deck.push(B, A) -> [..., B, A].
                        // So we need to reverse here too?
                        // Wait. If Deck is [Bottom...Top].
                        // And we add [A, B] on Top.
                        // User orders A (Top), B (Bottom).
                        // Result should be [..., B, A].
                        // push(B, A).
                        // So yes, reverse here too.

                        if (cardsRemaining.length > 1) {
                            cardsRemaining.reverse();
                        }
                        putCardsOnTop(deckOwner, ...cardsRemaining);
                    } else if (restDestination === 'inkwell') {
                        cardsRemaining.forEach(intoInkwell);
                    } else if (restDestination === 'discard') {
                        await millCards(this.turnManager, deckOwner, cardsRemaining, player);
                    } else if (restDestination === 'deck') {
                        // Shuffle?
                        putCardsOnTop(deckOwner, ...cardsRemaining);
                        this.shuffleArray(deckOwner.deck);
                    }
                }
                break;
            }



            case 'hand_to_inkwell_all':
                // Move entire hand to inkwell
                const handToInk = [...player.hand];
                handToInk.forEach((card: any) => {
                    card.exerted = true;
                    moveCardToZone(player, card, ZoneType.Inkwell);
                });
                this.turnManager.logger.info(`[DeckManipulation] 🎨 Moved ${handToInk.length} cards from hand to inkwell`);
                break;

            case 'inkwell_trigger_debuff':
                // Triggered when a card enters inkwell - debuff target
                const debuffTargets = await this.resolveTargets(effect.target, context);
                debuffTargets.forEach((target: any) => {
                    if (effect.stat === 'strength') {
                        target.strength -= effect.amount;
                    } else if (effect.stat === 'willpower') {
                        target.willpower -= effect.amount;
                    }
                });
                this.turnManager.logger.info(`[DeckManipulation] ⬇️ Inkwell trigger debuff applied to ${debuffTargets.length} target(s)`);
                break;

            case 'grant_inkable':
                // Grant inkwell ability to target cards
                const inkableTargets = await this.resolveTargets(effect.target, context);
                inkableTargets.forEach((target: any) => {
                    target.inkable = true;
                });
                this.turnManager.logger.info(`[DeckManipulation] ✨ Granted inkable to ${inkableTargets.length} card(s)`);
                break;

            case 'add_name':
            case 'add_name_for_shift':
                // Add card name to a tracking list (for shift mechanic)
                if (!this.turnManager.game.state.namedCards) {
                    this.turnManager.game.state.namedCards = [];
                }
                this.turnManager.game.state.namedCards.push(effect.name);
                this.turnManager.logger.info(`[DeckManipulation] 📝 Added name: ${effect.name}`);
                break;

            case 'draw_from_bottom':
                if (player.deck.length === 0) break;
                putCardsOnTop(player, player.deck[0]);
                await this.drawCards(player, 1);
                break;

            case 'name_and_return': {
                const named = await this.nameACard(context);
                const cards = player.discard.filter((c: any) => c.type === 'Character' && (c.fullName || c.name) === named);
                for (const card of cards) await returnCardToHand(this.turnManager, player, card);
                recordOutcome(context, 'returned', cards);
                break;
            }

            case 'name_and_reveal':
                await this.nameAndReveal(effect, context);
                break;

            case 'look_at_top_and_choose_placement':
                for (const owner of await this.executor.resolvePlayerTargets(effect.target, context)) {
                    await this.chooseTopCardPlacement(owner, effect.destinations ?? ['top', 'bottom'], context);
                }
                break;

            case 'tutor_specific':
                await this.executeTutorSpecific(effect, context);
                break;
            case 'reveal_and_draw':
                await this.executeRevealAndDraw(effect, context);
                break;
            case 'discard_to_hand_size':
                await this.executeDiscardToHandSize(effect, context);
                break;

            default:
                this.turnManager.logger.warn(`[DeckManipulation] Unhandled effect: ${effect.type} `);
                break;
        }
    }

    /** "Look at the top N cards. You may reveal a <card> and play it for free. Put the rest on the bottom in any order." */
    private async lookAndPlay(effect: any, context: GameContext): Promise<void> {
        const { player } = context;
        const looked = peekCardsFromTop(player, Math.min(effect.amount, player.deck.length)).reverse(); // top first
        if (looked.length === 0) return;
        const asOption = (card: any, valid: boolean) =>
            ({ id: card.instanceId, display: card.fullName || card.name, card, valid });
        const canPlay = (card: any) => this.executor.checkFilter(card, effect.filter, context);

        const [chosen] = await this.executor.requestTargetChoice({
            type: 'card', prompt: 'You may choose a card to reveal and play for free',
            options: looked.map((card: any) => asOption(card, canPlay(card))), min: 0, max: 1,
        }, context);
        const card = chosen && canPlay(chosen.card) ? chosen.card : undefined;

        const toDiscard = effect.restDestination === 'discard';
        let rest = looked.filter((c: any) => c !== card);
        if (rest.length > 1 && !toDiscard) {
            const answer = await this.turnManager.requestChoice({
                id: `order-rest-${Date.now()}`, playerId: player.id, type: ChoiceType.ORDER_CARDS,
                prompt: `Order ${rest.length} cards to put on the bottom of your deck.`,
                options: rest.map((c: any) => asOption(c, true)), min: rest.length, max: rest.length, timestamp: Date.now(),
            });
            const ids: string[] = answer?.selectedIds ?? [];
            rest = [...rest].sort((a: any, b: any) => ids.indexOf(a.instanceId) - ids.indexOf(b.instanceId));
        }
        // Before the card is played, so that a card it draws is not one of these.
        if (toDiscard) {
            if (card) putCardsOnBottom(player, card); // so the rest are the top cards
            await this.executor.execute({ type: 'mill', amount: rest.length, target: { type: 'self_player' } }, context);
        } else putCardsOnBottom(player, ...rest.reverse()); // the first one chosen ends up highest

        if (!card) return;
        recordOutcome(context, 'revealed', [card]);
        this.turnManager.logger.info(`[DeckManipulation] ${player.name} reveals ${card.fullName || card.name}`);
        if (!await this.executor.playCard(card, context, { free: true })) putCardsOnBottom(player, card);
    }

    /** "Look at the top card of chosen player's deck. Put it on top of their deck or into their discard." */
    private async chooseTopCardPlacement(owner: any, destinations: string[], context: GameContext): Promise<void> {
        const card = peekDeckTop(owner);
        if (!card) return;
        const places: Record<string, [string, () => unknown]> = {
            top: ['Put on Top', () => {}], // it is there already
            bottom: ['Put on Bottom', () => putCardsOnBottom(owner, card)],
            discard: ['Put into Discard', () => millCards(this.turnManager, owner, [card], context.player)],
        };
        const response = await this.turnManager.requestChoice({
            id: `scry-placement-${Date.now()}`,
            type: 'choose_one',
            playerId: context.player.id,
            prompt: `Looked at top card of ${owner.name}'s deck: ${card.fullName || card.name}. Where do you want to place it?`,
            options: destinations.map(id => ({ id, display: places[id][0], valid: true })),
            min: 1,
            max: 1,
            source: { card: context.card, abilityName: context.abilityName, abilityText: context.abilityText, player: context.player },
            timestamp: Date.now(),
        });
        const chosen = response?.selectedIds?.[0];
        await places[destinations.includes(chosen) ? chosen : destinations[0]][1]();
    }

    /** "Search your deck for a <card>": into your hand, or on top of the deck once it is shuffled. */
    private async searchDeck(effect: any, context: GameContext): Promise<void> {
        const { player } = context;
        const amount = effect.amount ?? 1;
        const matches = player.deck.filter((card: any) => this.executor.checkFilter(card, effect.filter ?? {}, context));
        let found: any[] = [];
        if (matches.length > 0) {
            const response = await this.turnManager.requestChoice({
                id: `search-${Date.now()}`,
                type: 'choose_card_from_zone' as any,
                playerId: player.id,
                prompt: `Choose ${amount === 1 ? 'a card' : `up to ${amount} cards`} from your deck${effect.reveal ? ' to reveal' : ''}`,
                options: matches.map((card: any) => ({ id: card.instanceId, display: card.fullName || card.name, card, valid: true })),
                min: 1,
                max: amount,
                source: { card: context.card, abilityName: context.abilityName, abilityText: context.abilityText, player },
                timestamp: Date.now(),
            });
            const ids: string[] = response?.selectedIds ?? [];
            found = matches.filter((card: any) => ids.includes(card.instanceId)).slice(0, amount);
        }

        const onTop = effect.destination === 'top_of_deck';
        const zone = effect.destination === 'play' ? ZoneType.Play : ZoneType.Hand;
        if (!onTop) found.forEach(card => moveCardToZone(player, card, zone));
        if (effect.shuffle !== false) this.shuffleArray(player.deck);
        if (onTop) putCardsOnTop(player, ...found);

        const what = effect.reveal ? found.map(card => card.fullName || card.name).join(', ') || 'no card' : `${found.length} card(s)`;
        this.turnManager.logger.info(`[DeckManipulation] 🔍 ${player.name} searched their deck and found ${what}`);
    }

    /** "Reveal cards from the top of your deck until you reveal a <card>. Put it into your hand and shuffle the rest into your deck." */
    private revealUntil(effect: any, context: GameContext): void {
        const { player } = context;
        const topFirst = [...player.deck].reverse();
        const at = topFirst.findIndex(card => this.executor.checkFilter(card, effect.filter, context));
        const revealed = at < 0 ? topFirst : topFirst.slice(0, at + 1);
        recordOutcome(context, 'revealed', revealed);
        this.turnManager.logger.info(`[DeckManipulation] ${player.name} reveals ${revealed.map(card => card.fullName || card.name).join(', ')}`);
        if (at >= 0) moveCardToZone(player, topFirst[at], ZoneType.Hand);
        this.shuffleArray(player.deck);
    }

    /** "Return 2 cards at random from your inkwell to your hand", or as many as leave `downTo` there, or one you choose, if any. */
    private async returnFromInkwell(effect: { amount?: number, downTo?: number, chosen?: boolean }, context: GameContext): Promise<void> {
        const { player } = context;
        let cards = [...player.inkwell];
        this.shuffleArray(cards);
        if (effect.chosen && cards.length > 0) {
            cards = (await this.executor.requestTargetChoice({
                type: 'card', prompt: 'You may return a card from your inkwell to your hand', min: 0, max: 1,
                options: player.inkwell.map((card: any) => ({ id: card.instanceId, display: card.fullName || card.name, card, valid: true })),
            }, context)).map((option: any) => option.card);
        }
        const count = effect.downTo === undefined ? effect.amount ?? 1 : Math.max(0, cards.length - effect.downTo);
        const returned = cards.slice(0, count);
        for (const card of returned) {
            card.ready = true;
            await returnCardToHand(this.turnManager, player, card);
        }
        recordOutcome(context, 'returned', returned);
        this.turnManager.logger.info(`[DeckManipulation] ${player.name} returned ${returned.length} card(s) from their inkwell to their hand`);
    }

    /** "Shuffle another chosen character into their player's deck. That player draws 2 cards." */
    private async shuffleIntoDeck(effect: any, context: GameContext): Promise<void> {
        const cards = await this.resolveTargets(effect.target, context);
        for (const card of cards) {
            const owner = this.turnManager.game.getPlayer(card.ownerId);
            moveCardToZone(owner, card, ZoneType.Deck);
            this.shuffleArray(owner.deck);
            this.turnManager.logger.info(`[DeckManipulation] 🔀 Shuffled ${card.name} into ${owner.name}'s deck`);
            if (effect.draw) await this.turnManager.drawCards(owner.id, effect.draw);
        }
        recordOutcome(context, 'moved', cards);
    }

    // Migrated verbatim from executor.ts (§5). Search deck for a specific card and put it in hand.
    private async executeTutorSpecific(effect: { type: 'tutor_specific', filter: any }, context: GameContext): Promise<void> {
        const player = context.player;

        const card = player.deck.find((c: any) => {
            if (effect.filter.name && c.name !== effect.filter.name) return false;
            if (effect.filter.type && c.type !== effect.filter.type) return false;
            if (effect.filter.subtype && !c.subtypes?.includes(effect.filter.subtype)) return false;
            return true;
        });

        if (card) {
            moveCardToZone(player, card, ZoneType.Hand);

            if (this.turnManager) {
                this.turnManager.logger.info(`${player.name} tutors ${card.name} to hand`);
            }
        }
    }

    // Migrated verbatim from executor.ts (§5). Reveal top N cards and draw matching ones.
    private async executeRevealAndDraw(
        effect: { type: 'reveal_and_draw', amount: number, filter: any },
        context: GameContext
    ): Promise<void> {
        const player = context.player;
        const amount = effect.amount;
        const filter = effect.filter;

        // Look at top N cards
        const revealedCards = player.deck.slice(0, amount);

        if (this.turnManager) {
            this.turnManager.logger.info(`[EffectExecutor] ${player.name} reveals top ${amount} cards`);
        }

        // Find matching cards
        const matchingCards = revealedCards.filter((card: any) => this.executor.checkFilter(card, filter, context));

        // Move matching cards to hand
        matchingCards.forEach((card: any) => {
            const index = player.deck.indexOf(card);
            if (index !== -1) {
                moveCardToZone(player, card, ZoneType.Hand);
            }
        });

        if (this.turnManager && matchingCards.length > 0) {
            this.turnManager.logger.info(`[EffectExecutor] ${player.name} draws ${matchingCards.length} matching card(s)`);
        }

        // Rest go to bottom (simplified - player would order in real game)
    }

    // Migrated verbatim from executor.ts (§5). Force discard down to the maximum hand size.
    private async executeDiscardToHandSize(effect: any, context: GameContext): Promise<void> {
        // Force player to discard down to maximum hand size
        const handSizeLimit = (effect as any).limit || 7; // Default Lorcana hand size
        const player = context.player;

        if (!player || !player.hand) {
            return;
        }

        // Check if hand size exceeds limit
        const excessCards = player.hand.length - handSizeLimit;

        if (excessCards > 0) {
            this.turnManager.logger.info(`[Executor] Player has ${player.hand.length} cards, limit is ${handSizeLimit}. Discarding ${excessCards} cards.`);

            await chooseAndDiscard(this.turnManager, player, excessCards, { context });

            this.turnManager.logger.info(`[Executor] Discarded ${excessCards} cards to meet hand size limit`);
        } else {
            this.turnManager.logger.debug(`[Executor] Hand size (${player.hand.length}) within limit (${handSizeLimit})`);
        }
    }

    /**
     * Shuffle array in place (Fisher-Yates algorithm)
     */
    private async drawCards(player: any, amount: number): Promise<void> {
        // Use turnManager if available, otherwise manual fallback
        if (this.turnManager.drawCards) {
            await this.turnManager.drawCards(player.id, amount);
        } else {
            // Fallback logic
            for (let i = 0; i < amount; i++) {
                if (player.deck.length > 0) {
                    drawCard(player);
                }
            }
        }
    }

    private shuffleArray(array: any[]): void {
        for (let i = array.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [array[i], array[j]] = [array[j], array[i]];
        }
    }

    // Migrated verbatim from executor.ts (§5). NOTE: `put_on_top` calls `putCardsOnBottom` and
    // vice-versa — a pre-existing swap preserved by this mechanical move, not introduced here.
    private async executePutOnTop(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const player = context.player;

        targets.forEach(target => {
            putCardsOnTop(player, target);
            target.zone = ZoneType.Deck;
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`⬆️ Put ${targets.length} card(s) on top of deck`);
        }
    }

    private async executePutOnBottom(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const player = context.player;

        targets.forEach(target => {
            putCardsOnBottom(player, target);
            target.zone = ZoneType.Deck;
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`⬇️ Put ${targets.length} card(s) on bottom of deck`);
        }
    }

    private async executeMill(effect: any, context: GameContext): Promise<void> {
        if (!this.turnManager) return;

        // resolvePlayerTargets handles 'all_opponents'/'opponent'/etc; it lives on the executor.
        const targets = await this.executor.resolvePlayerTargets(effect.target, context);
        const amount = effect.amount;
        const milled: any[] = [];

        for (const playerToMill of targets) {
            if (!playerToMill || !playerToMill.deck) {
                this.turnManager.logger.warn(`[DeckManipulation] executeMill: Invalid player target found.`);
                continue;
            }

            const cards = peekCardsFromTop(playerToMill, amount).reverse();
            milled.push(...cards);
            // "Each opponent puts the top 2 cards of their deck …": they do it themselves
            await millCards(this.turnManager, playerToMill, cards, effect.target?.type === 'chosen_player' ? context.player : playerToMill);
            this.turnManager.logger.info(`[DeckManipulation] ${playerToMill.name} milled ${amount} cards`);
            this.turnManager.logger.effect(
                playerToMill.name,
                `Milled ${amount} cards`,
                context.card?.name,
                { amount: amount, deckRemaining: playerToMill.deck.length }
            );
        }
        recordOutcome(context, 'milled', milled);
    }

    // Migrated verbatim from executor.ts (§5).
    private async executeMillUntil(effect: any, context: GameContext): Promise<void> {
        const player = context.player;
        let milled = 0;

        for (const card of peekCardsFromTop(player, player.deck.length).reverse()) {
            milled++;

            if (effect.condition.cardType && card.type === effect.condition.cardType) {
                break;
            }
            if (effect.condition.maxCards && milled >= effect.condition.maxCards) {
                break;
            }
        }
        await millCards(this.turnManager, player, peekCardsFromTop(player, milled).reverse());

        if (this.turnManager) {
            this.turnManager.logger.info(`${player.name} milled ${milled} card(s)`);
        }
    }

    private async executeLookAtTop(effect: any, context: GameContext): Promise<void> {
        const player = context.player;
        const amount = Math.min(effect.amount, player.deck.length);

        if (amount > 0) {
            const topCards = player.deck.slice(-amount);
            const cardNames = topCards.map((c: any) => c.name).join(', ');

            if (this.turnManager) {
                this.turnManager.logger.info(`${player.name} looks at top ${amount} card(s): ${cardNames}`);
            }
        }
    }

    /**
     * "We Know the Way" (APP-701): Shuffle a chosen card from your discard into your deck.
     * Reveal the top card. If it has the SAME NAME as the chosen card, you may play it for free;
     * otherwise put it into your hand. The name linkage between the chosen discard card and the
     * revealed card is why this is a bespoke handler rather than a composition of existing effects.
     */
    private async executeWeKnowTheWay(effect: any, context: GameContext): Promise<void> {
        if (!this.turnManager) return;
        const player = context.player;

        // Step 1: shuffle a chosen card from the discard into the deck; remember its name.
        let chosenName: string | undefined;
        const inDiscard = player.discard;
        if (inDiscard.length > 0) {
            let chosen: any;
            try {
                const response = await this.turnManager.requestChoice({
                    id: `wktw-discard-${Date.now()}`,
                    type: 'choose_card_from_zone',
                    playerId: player.id,
                    prompt: 'Choose a card from your discard to shuffle into your deck',
                    options: inDiscard.map((c: any) => ({ id: c.instanceId, display: c.name, card: c, valid: true })),
                    min: 1,
                    max: 1,
                    timestamp: Date.now(),
                });
                chosen = inDiscard.find((c: any) => c.instanceId === response.selectedIds?.[0]);
            } catch {
                // benign: no choice handler (bot/test) — fall back to the first discard card below.
            }
            if (!chosen) chosen = inDiscard[0];
            chosenName = chosen.name;
            moveCardToZone(player, chosen, ZoneType.Deck);
        }

        this.shuffleArray(player.deck);

        // Step 2: reveal the top card.
        if (player.deck.length === 0) return;
        const top = peekDeckTop(player);
        this.turnManager.logger.info(`[DeckManipulation] We Know the Way — revealed ${top.name}`);

        // Step 3: same name as the chosen card → may play it for free; otherwise → into hand.
        if (chosenName && top.name === chosenName) {
            let shouldPlay = true;
            try {
                const response = await this.turnManager.requestChoice({
                    id: `wktw-play-${Date.now()}`,
                    type: 'yes_no',
                    playerId: player.id,
                    prompt: `Play revealed ${top.name} for free?`,
                    options: [{ id: 'yes', display: 'Yes', valid: true }, { id: 'no', display: 'No', valid: true }],
                    timestamp: Date.now(),
                });
                shouldPlay = response.selectedIds?.[0] === 'yes' && !response.declined;
            } catch {
                // benign: no choice handler (bot/test) — default to playing the free card, which is
                // the beneficial outcome the effect offers.
            }
            if (shouldPlay) {
                await this.executor.playCard(top, context, { free: true });
                this.turnManager.logger.info(`[DeckManipulation] Played revealed ${top.name} for free`);
            }
            // Declined: the card stays revealed on top of the deck.
        } else {
            moveCardToZone(player, top, ZoneType.Hand);
            this.turnManager.logger.info(`[DeckManipulation] Put revealed ${top.name} into hand`);
        }
    }

    // === Helpers ===

    /**
     * Look at top N, choose M to hand, rest to destination
     */
    private async handleLookAndChoose(player: any, lookN: number, chooseM: number, destination: string) {
        if (player.deck.length === 0) return;

        // Take top N
        const lookedAt = peekCardsFromTop(player, lookN);

        // If no turn manager, fallback to auto-pick
        if (!this.turnManager) {
            const chosen = lookedAt.splice(0, chooseM);
            const rest = lookedAt;

            chosen.forEach((c: any) => {
                moveCardToZone(player, c, ZoneType.Hand);
            });

            rest.forEach((c: any) => {
                c.zone = ZoneType.Deck;
                if (destination === 'top') putCardsOnTop(player, c);
                else putCardsOnBottom(player, c);
            });
            return;
        }

        // Create options
        const options = lookedAt.map((c: any) => ({
            id: c.instanceId,
            display: c.name,
            card: c, // Include card for rendering
            valid: true
        }));

        // Request choice
        const response = await this.turnManager.requestChoice({
            id: `look-choose-${Date.now()}`,
            type: 'choose_card_from_zone' as any, // ChoiceType.CHOOSE_CARD_FROM_ZONE
            playerId: player.id,
            prompt: `Look at top ${lookN} cards. Choose up to ${chooseM} to put into your hand.`,
            options: options,
            // "Up to 2" -> min 0 (or 1?), max 2.
            // If chooseM is fixed (e.g. 1), min=1, max=1.
            // Let's use min=1, max=chooseM. If player wants fewer, they can pick fewer if UI supports it?
            // UI enforces min.
            // I'll set min=1 for now.
            min: 1,
            max: chooseM,
            timestamp: Date.now()
        });

        const selectedIds = response.selectedIds || [];

        // Process chosen
        const chosen: any[] = [];
        const rest: any[] = [];

        lookedAt.forEach((c: any) => {
            if (selectedIds.includes(c.instanceId)) {
                chosen.push(c);
            } else {
                rest.push(c);
            }
        });

        // Move chosen to hand
        chosen.forEach((c: any) => {
            moveCardToZone(player, c, ZoneType.Hand);
        });

        // Move rest to destination
        rest.forEach((c: any) => {
            c.zone = ZoneType.Deck;
            if (destination === 'top') {
                putCardsOnTop(player, c);
            } else {
                putCardsOnBottom(player, c);
            }
        });

        this.turnManager.logger.info(`[DeckManipulation] 👀 Looked at ${lookN} cards, chose ${chosen.length} to hand`, {
            chosen: chosen.map((c: any) => c.name)
        });
    }

    /**
     * Look and Distribute (Scry)
     * Look at top N, put any number on bottom/top
     */
    /**
     * Look and Distribute (Scry)
     * Look at top N, put any number on bottom/top
     */
    private async handleLookAndDistribute(player: any, amount: number, defaultDestination: string) {
        if (player.deck.length === 0) return;

        // Take top N
        const lookedAt = peekCardsFromTop(player, amount);

        if (this.turnManager) {
            const options = lookedAt.map((c: any) => ({
                id: c.instanceId,
                display: c.name,
                valid: true
            }));

            // Request Scry choice
            const response = await this.turnManager.requestChoice({
                id: `scry-${Date.now()}`,
                type: 'scry' as any, // ChoiceType.SCRY
                playerId: player.id,
                prompt: `Look at top ${amount} cards. Rearrange them or put on bottom.`,
                options: options,
                min: amount,
                max: amount,
                timestamp: Date.now(),
                context: {
                    amount,
                    defaultDestination
                }
            });

            // Process response
            if (response.payload && response.payload.top && response.payload.bottom) {
                const topIds = response.payload.top;
                const bottomIds = response.payload.bottom;

                // Reconstruct card lists
                const topCards: any[] = [];
                const bottomCards: any[] = [];

                // Helper to find card in lookedAt
                const findCard = (id: string) => lookedAt.find((c: any) => c.instanceId === id);

                topIds.forEach((id: string) => {
                    const c = findCard(id);
                    if (c) topCards.push(c);
                });

                bottomIds.forEach((id: string) => {
                    const c = findCard(id);
                    if (c) bottomCards.push(c);
                });

                // Put bottom cards on bottom of deck (unshift)
                // Note: bottomCards order matters. Usually we push them to bottom?
                // If bottomCards = [A, B], is A deeper than B? 
                // Scry usually says "Put on bottom in any order".
                // "Bottom of deck" in Lorai array logic (where pop() is top) is index 0.
                // So unpacking [A, B]... 
                // If we want [Top ... Bottom] => [TopCards ... Deck ... BottomCards]
                // Deck is an array. Top is end. Bottom is start.
                // So push TopCards to end. Unshift BottomCards to start.

                // BottomCards list from UI: index 0 is "top-most of bottom zone" or "bottom-most"?
                // ScryChoice UI: "Bottom of Deck (Ordered list)". 
                // Usually list matches visual order. 1. A, 2. B.
                // If A is 1st, it's closer to the middle? Or closer to absolute bottom?
                // "Bottom of Deck" list usually implies 1 is top-most of that pile.
                // So if we put [A, B] on bottom, and A is "top" of that stack...
                // Deck structure: [AbsoluteBottom, ... , AbsoluteTop]
                // We want [B, A, ...DeckOriginalMiddle... ] if A is top of bottom stack.
                // So we unshift A, then unshift B? No, unshift inserts at 0.
                // unshift(A) -> [A, ...]
                // unshift(B) -> [B, A, ...] -> B is bottom-most.
                // If list is [A, B] where A is top-most of bottom stack:
                // We want A to be closer to middle.
                // So we needs to construct [ ...BottomCards.reverse(), ...Deck... ] ?
                // Let's assume list order: Index 0 is "Top" of that list (visually).
                // So A is "Top" of bottom pile. B is "Bottom".
                // Resulting Deck: [ B, A, ... others ... ]
                // So we need to insert A at 0, then insert B at 0 (pushing A to 1).
                // So we iterate list in REVERSE and unshift?
                // Or iterate forward and... wait.
                // List: [A, B]. A is top-most. B is bottom-most (deepest).
                // unshift(A) -> [A, ...]
                // unshift(B) -> [B, A, ...] -> B is at 0 (Deepest). Correct.
                // So if we iterate top-to-bottom of list, and unshift, we get reverse order?
                // Wait. Unshift adds to start.
                // If I unshift A: [A]
                // If I unshift B: [B, A]
                // Result: B is at 0 (Deepest). A is at 1 (Closer to middle).
                // If list was [A, B] (A top, B bottom), this is CORRECT.

                // Verify UI ScryChoice:
                // "Bottom of Deck": 1. Option A, 2. Option B.
                // 1 is top. 2 is bottom.
                // Yes. So implementation: iterate options and unshift. 
                // Actually, if I iterate [A, B] and unshift A, then unshift B... I get [B, A]. Correct.

                bottomCards.forEach(c => {
                    c.zone = ZoneType.Deck;
                    putCardsOnBottom(player, c);
                });

                // Top cards: Push to end.
                // List: [C, D]. C is top-most (absolut top). D is below it.
                // Deck: [ ... , D, C ] (since pop() takes C).
                // So we need to push D, then push C.
                // List [C, D].
                // We want Deck end to be C.
                // So we push D, then push C.
                // That means iterate REVERSE and push?
                // Or iterate forward and... ?
                // If I push C: [..., C]
                // If I push D: [..., C, D] -> D is top-most.
                // Incorrect.
                // We need to push the "bottom-most of top stack" first.
                // List [C, D] -> C is top (1), D is below (2).
                // We want stack to be [..., D, C].
                // So we must push D, then C.
                // So iterate list in REVERSE.

                for (let i = topCards.length - 1; i >= 0; i--) {
                    const c = topCards[i];
                    c.zone = ZoneType.Deck;
                    putCardsOnTop(player, c);
                }

                this.turnManager.logger.info(`[DeckManipulation] 🔮 Scry completed: ${topCards.length} on top, ${bottomCards.length} on bottom`);

            } else {
                // Fallback / Bot / No payload: Put all on top (default)
                // Need to restore cards
                lookedAt.forEach((c: any) => {
                    c.zone = ZoneType.Deck;
                    if (defaultDestination === 'top') {
                        putCardsOnTop(player, c);
                    } else {
                        putCardsOnBottom(player, c);
                    }
                });
            }

        } else {
            // No turn manager (e.g. tests)
            lookedAt.forEach((c: any) => {
                c.zone = ZoneType.Deck;
                if (defaultDestination === 'top') {
                    putCardsOnTop(player, c);
                } else {
                    putCardsOnBottom(player, c);
                }
            });
        }
    }

    /**
     * Reveal opponent hand and choose discard
     */
    private async handleRevealHandOpponentChoice(context: GameContext, effect: any) {
        // Resolve opponent
        const opponents = this.turnManager.game.getOpponents(context.player.id);
        if (opponents.length === 0) return;
        const opponent = opponents[0]; // Logic stub

        // Reveal hand
        this.turnManager.logger.info(`[DeckManipulation] 👁️ Opponent ${opponent.name} reveals hand: ${opponent.hand.map((c: any) => c.name).join(', ')}`);

        let discarded: any = null;

        if (!effectsCanDiscard(this.turnManager, opponent)) return;
        if (this.turnManager && opponent.hand.length > 0) {
            const options = opponent.hand.map((c: any) => ({
                id: c.instanceId,
                display: c.name,
                card: c,
                valid: true
            }));

            const response = await this.turnManager.requestChoice({
                id: `reveal-discard-${Date.now()}`,
                type: 'choose_card_from_zone' as any,
                playerId: context.player.id,
                prompt: `Opponent ${opponent.name} revealed their hand. Choose a card to discard.`,
                options: options,
                min: 1, // Usually mandatory if able
                max: 1,
                timestamp: Date.now()
            });

            const selectedIds = response.selectedIds || [];
            if (selectedIds.length > 0) {
                discarded = opponent.hand.find((c: any) => c.instanceId === selectedIds[0]);
            }

        } else if (opponent.hand.length > 0) {
            // Bot/Stub logic: discard first
            discarded = opponent.hand[0];
        }

        if (discarded) {
            await discardCards(this.turnManager, opponent, [discarded], { context });

            this.turnManager.logger.info(`[DeckManipulation] 🗑️ You chose to discard ${discarded.name} from opponent hand`);
        }
    }

    async executeRevealAndMoveToTopOrBottom(effect: any, context: GameContext): Promise<void> {
        console.log('[DEBUG-HANDLER] executeRevealAndMoveToTopOrBottom called');
        const player = context.player;
        if (!player || player.deck.length === 0) return;

        // Reveal top card (not fully public, but "Look at")
        const card = peekDeckTop(player); // Peek top

        if (this.turnManager && this.turnManager.requestChoice) {
            const options = [
                { id: 'top', display: 'Top of Deck', valid: true },
                { id: 'bottom', display: 'Bottom of Deck', valid: true }
            ];

            const response = await this.turnManager.requestChoice({
                id: `reveal-decide-${Date.now()}`,
                type: ChoiceType.REVEAL_AND_DECIDE,
                playerId: player.id,
                prompt: `Look at top card: ${card.name}. Put it on top or bottom?`,
                options: options,
                source: {
                    card: context.card,
                    abilityName: context.abilityName || 'Reveal & Decide',
                    player: player
                },
                context: {
                    revealedCard: card
                }
            });

            const decision = response.selectedIds[0];

            if (decision === 'top') {
                putCardsOnTop(player, card);
                this.turnManager.logger.info(`[DeckManipulation] Put ${card.name} on TOP of deck`);
            } else {
                // Bottom is index 0
                putCardsOnBottom(player, card);
                this.turnManager.logger.info(`[DeckManipulation] Put ${card.name} on BOTTOM of deck`);
            }
        } else {
            // Bot/Fallback: Put on bottom (cycle strategy)
            const popped = peekDeckTop(player);
            if (popped) {
                putCardsOnBottom(player, popped);
                this.turnManager.logger.info(`[DeckManipulation] Bot put ${popped.name} on BOTTOM of deck`);
            }
        }
    }

    /**
     * Execute Scry (Look at top X, put Y on bottom/top)
     * For Ursula's Cauldron: Look at 2, put 1 on top, 1 on bottom.
     */
    private async executeScry(effect: any, context: GameContext): Promise<void> {
        const player = context.player;
        if (!player || player.deck.length === 0) return;

        // Accept either key — parsers have emitted both `amount` and `count`.
        const amount = effect.amount ?? effect.count ?? 2;
        const available = Math.min(amount, player.deck.length);

        // Take cards from top of deck (end of array)
        const topCards = peekCardsFromTop(player, available).reverse(); // top is first in array for UI
        // deck: [A, B, C]. splice(-2) -> [B, C]. We want to show B and C.
        // Actually, usually index 0 is bottom, last index is top.
        // splice(-2) returns [B, C]. C is top.
        // If we want UI to show top-first, we reverse?
        // Let's keep them as [Top, SecondFromTop].

        // C is top. B is next.
        // splice gives [B, C].
        // reverse -> [C, B].

        // Prompt user
        const response = await this.turnManager.requestChoice({
            id: `scry-${Date.now()}`,
            type: 'scry', // mapped to ModalType_Scry in UI
            playerId: player.id,
            prompt: 'Look at the top cards. Choose one to put on TOP of your deck. The other will be put on the BOTTOM.',
            // ScryChoice renders `option.display` and choice components disable
            // anything without `valid`, so both are required here.
            options: topCards.map((c: any) => ({
                id: c.instanceId,
                card: c,
                display: c.fullName || c.name,
                label: c.name,
                valid: true
            })),
            min: 1,
            max: 1 // Choose 1 to put on top (implies others go to bottom? or specific mode?)
        });

        if (response && response.selectedIds && response.selectedIds.length > 0) {
            const selectedId = response.selectedIds[0];
            const topCard = topCards.find((c: any) => c.instanceId === selectedId);
            const bottomCards = topCards.filter((c: any) => c.instanceId !== selectedId);

            if (topCard) {
                // Put on top (push to end of deck)
                topCard.zone = ZoneType.Deck;
                putCardsOnTop(player, topCard);
            }
            for (const bottomCard of bottomCards) putCardsOnBottom(player, bottomCard);

            this.turnManager.logger.info(`[DeckManipulation] 🔮 Scry: ${topCard?.name} on Top, ${bottomCards.map((c: any) => c.name).join(', ')} on Bottom`);
        } else {
            // Cancelled or no choice? Put back in original order?
            // "Look" implies you saw them. If cancelled, maybe just put back?
            // Usually Scry requires a choice if mandated.
            // If optional, and cancelled?
            // Ideally we force choice.
            // If failed, put back.
            topCards.reverse().forEach((c: any) => putCardsOnTop(player, c));
        }
    }

    /**
     * "Name a card." A named card is named in full, like "Elsa - Snow Queen". The names on offer are those
     * of every card the player owns, wherever it is, so the list gives nothing away about the deck.
     */
    private async nameACard(context: GameContext): Promise<string | undefined> {
        const { player } = context;
        const nameOf = (card: any): string => card.fullName || card.name;
        let named: string | undefined = context.payload?.name;
        if (!named) {
            const owned = [player.deck, player.hand, player.discard, player.inkwell, player.play].flat();
            const names = [...new Set(owned.map(nameOf))].sort();
            const response = await this.turnManager.requestChoice({
                id: `name_a_card_${Date.now()}`,
                type: ChoiceType.MODAL_CHOICE,
                playerId: player.id,
                prompt: 'Name a card',
                options: names.map(name => ({ id: name, display: name, label: name, valid: true })),
                min: 1,
                max: 1,
                source: { card: context.card, player, abilityName: context.abilityName, abilityText: context.abilityText },
                timestamp: Date.now(),
            });
            named = response.selectedIds[0];
        }
        this.turnManager.logger.info(`${player.name} Named "${named}"`);
        return named;
    }

    /** "Name a card, then reveal the top card of your deck. If it's the named card, …". */
    private async nameAndReveal(effect: any, context: GameContext): Promise<void> {
        const { player } = context;
        const nameOf = (card: any): string => card.fullName || card.name;
        const named = await this.nameACard(context);
        if (player.deck.length === 0) return;

        const top = peekDeckTop(player);
        recordOutcome(context, 'revealed', [top]);
        this.turnManager.logger.info(`${player.name} revealed ${nameOf(top)}`);
        if (nameOf(top) === named && effect.effect) await this.executor.execute(effect.effect, context);
    }
}
