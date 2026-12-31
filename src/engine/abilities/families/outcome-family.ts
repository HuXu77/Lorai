import { playableFromUnder } from '../../game-actions/use-ability';
import { BaseFamilyHandler } from './base-family-handler';
import type { GameContext } from '../executor';
import { ZoneType } from '../../models';
import { moveCardToZone, peekDeckTop, putCardsOnBottom } from '../../state';
import { outcomeCards, recordOutcome } from '../../conditions/outcome';
import { millCards } from '../../effects/mill';
import { payableInk, payInk } from '../../game-actions/pay-ink';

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
                const limit = effect.sameName ? { name: card?.name } : { maxCost: (card?.cost ?? 0) + (effect.more ?? 0) };
                if (card) await this.executor.execute({
                    type: 'play_for_free', optional: effect.may,
                    target: { type: 'card_from_hand', filter: { ...effect.filter, ...limit } },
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
                const { chosen } = context.outcomes;
                const cards = await this.resolveTargets(effect.target, own);
                if (effect.as) { // "… and reveal a character card in your hand": besides the one chosen before
                    Object.assign(context.outcomes, { chosen });
                    recordOutcome(context, effect.as, cards);
                    this.turnManager.logger.effect(context.player.name, 'Revealed', cards.map((c: any) => c.fullName || c.name).join(', ') || 'no card');
                }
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
        if (player && payableInk(player) >= (effect.ink ?? 0)) {
            const theirs = this.asPlayer(context, player);
            const question = effect.question ?? `Pay ${effect.ink} ⬡? If you don't: ${context.abilityText ?? 'the effect happens'}`;
            if (await this.mayI({ optional: true }, theirs, question)) {
                await payInk(this.turnManager, player, effect.ink ?? 0, theirs);
                if (effect.avoidBy) await this.executor.execute(effect.avoidBy, theirs);
                return;
            }
        }
        await this.executor.execute(effect.effect, context);
    }

    private mayI(effect: any, context: GameContext, question: string): Promise<boolean> {
        return this.executor.checkOptional(effect, context, question);
    }

    /** "You may play that character for free", or those (`target`), each of which is asked about. Records 'played' if it was. */
    private async playThatCard(effect: any, context: GameContext): Promise<void> {
        const { player } = context;
        const cards = effect.target ? await this.resolveTargets(effect.target, context) : outcomeCards(context, effect.step).slice(0, 1);
        recordOutcome(context, 'played', []);
        const free = !effect.pay;
        for (const card of cards) {
            if (card.ownerId !== player.id || card.zone === ZoneType.Play) continue;
            if (effect.from && String(card.zone).toLowerCase() !== effect.from) continue;
            if (!await this.mayI(effect, context, `Play ${card.fullName || card.name}${free ? ' for free' : ''}?`)) continue;
            await this.executor.playCard(card, context, { free, exerted: effect.exerted });
        }
    }

    /**
     * "This turn, you may play characters from under this item" (The Black Cauldron), paying for each.
     * It asks right away; for the rest of the turn the item has an ability to play one more (`later`).
     */
    private async playFromUnderCard(effect: any, context: GameContext): Promise<void> {
        const { player, card: host } = context;
        let card: any;
        do {
            const onlyIds = playableFromUnder(this.turnManager, player, host).map(c => c.instanceId);
            [card] = await this.resolveTargets({
                type: 'chosen_card_under', of: 'self', filter: { ...effect.filter, onlyIds }, upTo: !effect.later,
            } as any, context);
        } while (card && await this.executor.playCard(card, context, {}) && !effect.later);
        if (effect.later) return;
        await this.executor.execute({
            type: 'grant_activated_ability', target: { type: 'self' }, duration: 'turn',
            ability: {
                type: 'activated', costs: [], effects: [{ ...effect, later: true }],
                rawText: `Play a ${effect.filter.cardType} from under this ${host.type.toLowerCase()}.`,
            },
        } as any, context);
    }

    /** "Put it into your hand", "put it on the bottom of your deck". Records 'moved' if it was. */
    private async putThatCard(effect: any, context: GameContext): Promise<void> {
        const { player } = context;
        if (effect.which) return this.putThoseCards(effect, context);
        const card = effect.step === 'self' ? context.card : outcomeCards(context, effect.step)[0];
        recordOutcome(context, 'moved', []);
        if (!card || (effect.from && String(card.zone).toLowerCase() !== effect.from)) return;
        const zone = ({ hand: ZoneType.Hand, discard: ZoneType.Discard } as Record<string, ZoneType>)[effect.destination];
        const place = zone ? `into your ${effect.destination}` : 'on the bottom of your deck';
        if (!await this.mayI(effect, context, `Put ${card.fullName || card.name} ${place}?`)) return;

        if (zone === ZoneType.Discard && card.zone === ZoneType.Deck) await millCards(this.turnManager, player, [card]);
        else if (zone) moveCardToZone(player, card, zone);
        else putCardsOnBottom(player, card);
        recordOutcome(context, 'moved', [card]);
    }

    /** Of the cards everyone revealed: "the card with the highest cost, or each card tied for highest cost", or the rest. */
    private putThoseCards({ step, which, destination }: any, context: GameContext): void {
        const cards = outcomeCards(context, step);
        const highest = Math.max(...cards.map(card => card.cost ?? 0));
        for (const card of cards.filter(card => ((card.cost ?? 0) === highest) === (which === 'highest_cost'))) {
            const owner = this.turnManager.game.getPlayer(card.ownerId);
            if (destination === 'hand') moveCardToZone(owner, card, ZoneType.Hand);
            else putCardsOnBottom(owner, card);
        }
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
        const moved: any[] = effect.amount === 'all' ? cards : [];
        while (effect.amount !== 'all' && moved.length < (effect.amount ?? 1)) {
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

    /** "Choose [up to] 3 cards from chosen opponent's discard and put them on the bottom of [or shuffle them into] their deck." */
    private async opponentDiscardToDeckBottom(effect: any, context: GameContext): Promise<void> {
        const opponent = this.getOpponent(context.player.id);
        const count = Math.min(effect.amount, opponent?.discard.length ?? 0);
        recordOutcome(context, 'moved', []);
        if (count === 0) return;

        const cards = await this.executor.requestTargetChoice({
            type: 'card_in_discard',
            prompt: `Choose ${effect.upTo ? 'up to ' : ''}${count} card(s) to ${effect.shuffle ? 'shuffle into' : 'put on the bottom of'} ${opponent.name}'s deck`,
            options: opponent.discard.map((card: any) => ({
                id: card.instanceId, display: card.fullName || card.name, card, valid: true,
            })),
            min: effect.upTo ? 0 : count,
            max: count,
        }, context).then((options: any[]) => options.map(option => option.card));

        putCardsOnBottom(opponent, ...cards);
        if (effect.shuffle) await this.executor.execute({ type: 'shuffle_own_deck' }, this.asPlayer(context, opponent));
        recordOutcome(context, 'moved', cards);
    }
}
