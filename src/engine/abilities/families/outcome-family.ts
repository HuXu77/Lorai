import { BaseFamilyHandler } from './base-family-handler';
import type { GameContext } from '../executor';
import { ZoneType } from '../../models';
import { moveCardToZone, peekDeckTop, putCardsOnBottom, putCardsOnTop } from '../../state';
import { outcomeCards, recordOutcome } from '../../conditions/outcome';
import { putCardUnder } from '../../effects/put-card-under';

/**
 * Effects that act on what an earlier step of the same ability did ("play THAT card for free"),
 * and steps that exist only so a later clause can ask about them. See conditions/outcome.ts.
 */
export class OutcomeFamilyHandler extends BaseFamilyHandler {
    async execute(effect: any, context: GameContext): Promise<void> {
        switch (effect.type) {
            case 'look_at_top_card':
                // Looking is private, so the card is not named in the log.
                recordOutcome(context, 'revealed', context.player.deck.length > 0 ? [peekDeckTop(context.player)] : []);
                break;
            case 'play_that_card':
                await this.playThatCard(effect, context);
                return;
            case 'play_up_to_cost_of': {
                // "Play a character with cost up to 2 more than the banished character for free."
                const [card] = outcomeCards(context, effect.step);
                if (card) await this.executor.execute({
                    type: 'play_for_free', optional: effect.may,
                    target: { type: 'card_from_hand', filter: { ...effect.filter, maxCost: (card.cost ?? 0) + (effect.more ?? 0) } },
                }, context);
                return; // it asks by itself
            }
            case 'play_from_hand_or_discard': {
                const { player } = context;
                const cards = [...player.hand, ...player.discard].filter(card => this.executor.checkFilter(card, effect.filter, context));
                if (cards.length === 0) return;
                const [chosen] = await this.executor.requestTargetChoice({
                    type: 'card', prompt: 'Choose a card to play for free', min: effect.optional ? 0 : 1, max: 1,
                    options: cards.map((card: any) => (
                        { id: card.instanceId, display: `${card.fullName || card.name} (${card.zone})`, card, valid: true })),
                }, context);
                recordOutcome(context, 'chosen', chosen ? [chosen.card] : []);
                await this.playThatCard({ step: 'chosen', exerted: effect.exerted }, context);
                return;
            }
            case 'put_that_card':
                await this.putThatCard(effect, context);
                break;
            case 'for_owner_of':
                await this.forOwnerOf(effect, context);
                break;
            case 'cost_to_effect':
                await this.costToEffect(effect, context);
                break;
            case 'opponent_does': {
                // "The Illumineers may choose and banish …": the opponent makes the choices.
                const opponent = this.getOpponent(context.player.id);
                context.outcomes ??= {}; // Shared: "If they don't, you gain 2 lore" asks what they did.
                if (opponent) await this.executor.execute(effect.effect, this.asPlayer(context, opponent));
                break;
            }
            case 'choose_target':
                // Only chooses. What follows reads the 'chosen' outcome or `same_target`.
                await this.executor.resolveTargets(effect.target, context);
                break;
            case 'choose': {
                // "Choose a character.": later steps ask who. It is not whoever the event is about.
                context.outcomes ??= {};
                const own = this.asPlayer(context, context.player);
                await this.resolveTargets(effect.target, own);
                (context as any).lastResolvedTargets = (own as any).lastResolvedTargets;
                break;
            }
            case 'unless':
                await this.unless(effect, context);
                break;
            case 'play_from_under_card':
                await this.playFromUnderCard(effect, context);
                break;
            case 'repeat_while':
                await this.repeatWhile(effect, context);
                break;
            case 'discard_to_deck_bottom':
                await this.discardToDeckBottom(effect, context);
                break;
            case 'opponent_discard_to_deck_bottom':
                await this.opponentDiscardToDeckBottom(effect, context);
                break;
        }
    }

    /** "You may exert them to draw a card" (Stitch - Rock Star): nothing if they decline or it is exerted already. */
    private async costToEffect({ cost, effect }: any, context: GameContext): Promise<void> {
        const card = context.eventContext?.card;
        if (cost.type !== 'exert_trigger_card' || !card?.ready || card.zone !== ZoneType.Play) return;
        if (!await this.mayI({ optional: true }, context, `Exert ${card.fullName || card.name}?`)) return;
        card.ready = false;
        this.turnManager.logger.info(`Exerted ${card.fullName || card.name}`);
        await this.executor.execute(effect, context);
    }

    /**
     * "… unless their player pays 3 ⬡", "… unless that character's player puts that card on the
     * bottom of their deck": the owner of the card may do that instead.
     */
    private async unless(effect: any, context: GameContext): Promise<void> {
        const [card] = await this.resolveTargets(effect.ownerOf, context);
        const player = card && this.turnManager.game.getPlayer(card.ownerId);
        const ink = player?.inkwell.filter((c: any) => c.ready) ?? [];
        if (player && (!effect.ink || ink.length >= effect.ink)) {
            const theirs = this.asPlayer(context, player);
            const question = effect.question ?? `Pay ${effect.ink} ⬡? If you don't: ${context.abilityText ?? 'the effect happens'}`;
            if (await this.mayI({ optional: true }, theirs, question)) {
                ink.slice(0, effect.ink ?? 0).forEach((c: any) => { c.ready = false; });
                if (effect.avoidBy) await this.executor.execute(effect.avoidBy, theirs);
                return;
            }
        }
        await this.executor.execute(effect.effect, context);
    }

    private mayI(effect: any, context: GameContext, question: string): Promise<boolean> {
        return this.executor.checkOptional(effect, context, question);
    }

    /** "You may play that character for free." Records 'played' if it was. */
    private async playThatCard(effect: any, context: GameContext): Promise<void> {
        const { player } = context;
        const card = outcomeCards(context, effect.step)[0];
        recordOutcome(context, 'played', []);
        if (!card || card.ownerId !== player.id || card.zone === ZoneType.Play) return;
        if (!await this.mayI(effect, context, `Play ${card.fullName || card.name} for free?`)) return;

        const from = card.zone;
        // playCard only plays cards from hand.
        if (from !== ZoneType.Hand) moveCardToZone(player, card, ZoneType.Hand);
        const played = await this.turnManager.playCard(
            player, card.instanceId, undefined, undefined, undefined, undefined, undefined, { free: true });
        if (played) {
            recordOutcome(context, 'played', [card]);
            // "… and they enter play exerted." Known gap: playCard has no option for this, so the
            // card's own "when you play" abilities still see it ready.
            if (effect.exerted && (card.zone as ZoneType) === ZoneType.Play) card.ready = false;
        } else if (from === ZoneType.Deck) {
            putCardsOnTop(player, card);
        } else if (from !== ZoneType.Hand) {
            moveCardToZone(player, card, from, 'undo');
        }
    }

    /**
     * "This turn, you may play characters from under this item" (The Black Cauldron), paying for each.
     * Known gap: they are chosen as the ability resolves, not at any later moment of the turn.
     */
    private async playFromUnderCard(effect: any, context: GameContext): Promise<void> {
        const { player, card: host } = context;
        const ink = () => player.inkwell.filter((c: any) => c.ready).length;
        for (;;) {
            const tooExpensive = (host?.meta?.cardsUnder ?? [])
                .filter((c: any) => this.turnManager.abilitySystem.getModifiedCost(c, player) > ink())
                .map((c: any) => c.instanceId);
            const [card] = await this.resolveTargets({
                type: 'chosen_card_under', of: 'self', filter: { ...effect.filter, excludeIds: tooExpensive }, upTo: true,
            } as any, context);
            if (!card) return;
            moveCardToZone(player, card, ZoneType.Hand); // playCard only plays cards from hand
            if (await this.turnManager.playCard(player, card.instanceId)) continue;
            await putCardUnder(this.turnManager, host, card, { facedown: false });
            return;
        }
    }

    /** "Put it into your hand", "put it on the bottom of your deck". Records 'moved' if it was. */
    private async putThatCard(effect: any, context: GameContext): Promise<void> {
        const { player } = context;
        const card = outcomeCards(context, effect.step)[0];
        recordOutcome(context, 'moved', []);
        if (!card || (effect.from && String(card.zone).toLowerCase() !== effect.from)) return;
        const hand = effect.destination === 'hand';
        const place = hand ? 'into your hand' : 'on the bottom of your deck';
        if (!await this.mayI(effect, context, `Put ${card.fullName || card.name} ${place}?`)) return;

        if (hand) moveCardToZone(player, card, ZoneType.Hand);
        else putCardsOnBottom(player, card);
        recordOutcome(context, 'moved', [card]);
    }

    /**
     * "If it's a Dragon character card, put it into your hand and repeat this effect." The condition
     * is about what the effect just did; each repeat takes a card off the deck, so this ends.
     */
    private async repeatWhile(effect: any, context: GameContext): Promise<void> {
        do {
            await this.executor.execute(effect.effect, context);
        } while (this.executor.evaluateCondition(effect.condition, context));
    }

    /** "Their player may …": resolve an effect as the player who owns the card. */
    private async forOwnerOf(effect: any, context: GameContext): Promise<void> {
        const card = outcomeCards(context, effect.step)[0];
        const player = card && this.turnManager.game.getPlayer(card.ownerId);
        if (player) await this.executor.execute(effect.effect, this.asPlayer(context, player));
    }

    /**
     * "You may put a location card from chosen player's discard on the bottom of their deck", "put up to 2
     * cards from chosen player's discard …": picking none declines. The first card picked chooses the player.
     */
    private async discardToDeckBottom(effect: any, context: GameContext): Promise<void> {
        const cards = (Object.values(this.turnManager.game.state.players) as any[])
            .flatMap(player => player.discard)
            .filter(card => this.executor.checkFilter(card, effect.filter, context));
        recordOutcome(context, 'moved', []);
        const moved: any[] = [];
        while (moved.length < (effect.amount ?? 1)) {
            const left = cards.filter(card => !moved.includes(card) && (!moved.length || card.ownerId === moved[0].ownerId));
            if (left.length === 0) break;
            const [chosen] = await this.executor.requestTargetChoice({
                type: 'card_in_discard',
                prompt: 'You may choose a card to put on the bottom of its player\'s deck',
                options: left.map(card => ({ id: card.instanceId, display: card.fullName || card.name, card, valid: true })),
                min: 0,
                max: 1,
            }, context);
            if (!chosen) break;
            moved.push(chosen.card);
        }
        if (moved.length === 0) return;
        putCardsOnBottom(this.turnManager.game.getPlayer(moved[0].ownerId), ...moved);
        recordOutcome(context, 'moved', moved);
    }

    /** "Choose 3 cards from chosen opponent's discard and put them on the bottom of their deck." */
    private async opponentDiscardToDeckBottom(effect: any, context: GameContext): Promise<void> {
        const opponent = this.getOpponent(context.player.id);
        const count = Math.min(effect.amount, opponent?.discard.length ?? 0);
        recordOutcome(context, 'moved', []);
        if (count === 0) return;

        const cards = await this.executor.requestTargetChoice({
            type: 'card_in_discard',
            prompt: `Choose ${count} card(s) to put on the bottom of ${opponent.name}'s deck`,
            options: opponent.discard.map((card: any) => ({
                id: card.instanceId, display: card.fullName || card.name, card, valid: true,
            })),
            min: count,
            max: count,
        }, context).then((options: any[]) => options.map(option => option.card));

        putCardsOnBottom(opponent, ...cards);
        recordOutcome(context, 'moved', cards);
    }
}
