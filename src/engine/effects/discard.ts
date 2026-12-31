import { recordOutcome } from '../conditions/outcome';
import { CardInstance, ChoiceType, ZoneType } from '../models';
import { moveCardToZone } from '../state';
import { GameEvent } from '../abilities/events';

/**
 * Discarding: the only place a card goes from a hand to the discard, except for an action that was
 * played, which is not a discard. discard-guard.test.ts keeps it that way.
 */
export interface DiscardOptions {
    /** The resolution this is part of: names the ability, and remembers the 'discarded' outcome. */
    context?: any;
    /** The card whose ability or cost this is, when there is no context. */
    source?: CardInstance;
    /**
     * The discard pays a cost: "choose and discard a card TO …", "Discard a card — …". A cost is not
     * an effect (rule 7.1.2.2), so "if an effect would cause you to discard" does not apply to it.
     */
    asCost?: boolean;
    /** Cards discarded earlier in the same step, e.g. by another player. This call adds its own. */
    soFar?: any[];
}

/** "If an effect would cause you to discard one or more cards, you don't discard." */
export function effectsCanDiscard(turnManager: any, player: any): boolean {
    return !turnManager?.abilitySystem?.isRestricted?.('discard', player);
}

/** Discard these cards from the player's hand, all at once. Returns the ones that were discarded. */
export async function discardCards(
    turnManager: any, player: any, cards: any[], options: DiscardOptions = {}
): Promise<any[]> {
    const { context, asCost, soFar = [] } = options;
    const source = options.source ?? context?.card;
    const allowed = asCost || effectsCanDiscard(turnManager, player);
    const discarded = allowed ? cards.filter(card => player.hand.includes(card)) : [];
    if (!allowed && cards.length > 0) turnManager.logger.effect(player.name, 'does not discard', source?.name);

    for (const card of discarded) {
        moveCardToZone(player, card, ZoneType.Discard);
        turnManager.trackZoneChange?.(card, ZoneType.Hand, ZoneType.Discard);
        turnManager.logger.effect(player.name, `Discarded ${card.name}`, source?.name, {
            ability: context?.abilityName,
            causedBy: { cardName: source?.name || 'Unknown', abilityName: context?.abilityName || 'ability' },
        });
    }
    soFar.push(...discarded);
    if (context) recordOutcome(context, 'discarded', soFar);

    for (const card of discarded) {
        await turnManager.abilitySystem?.emitEvent(GameEvent.CARD_DISCARDED, {
            event: GameEvent.CARD_DISCARDED, timestamp: Date.now(),
            card, player, source, byPlayerId: context?.player?.id ?? player.id,
        });
    }
    return discarded;
}

/**
 * The player chooses cards from their own hand and discards them: `amount` of them, or as many as
 * they can, or any number. `only` limits what they may choose ("an item card").
 */
export async function chooseAndDiscard(
    turnManager: any, player: any, amount: number | 'any',
    options: DiscardOptions & { only?: (card: any) => boolean } = {}
): Promise<any[]> {
    const { context, asCost, only = () => true } = options;
    const eligible = player.hand.filter(only);
    if (eligible.length === 0 || (!asCost && !effectsCanDiscard(turnManager, player))) {
        // Nothing to ask; this still logs a prevented discard and records that nothing happened.
        return discardCards(turnManager, player, eligible, options);
    }

    const ask = async (from: any[], prompt: string, min: number, max: number): Promise<any[]> => {
        const response = await turnManager.requestChoice?.({
            id: `discard_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            type: ChoiceType.DISCARD_FROM_HAND,
            playerId: player.id,
            prompt,
            options: from.map(card => ({
                id: card.instanceId, display: `${card.name} (${card.cost}💧)`, label: card.name, card, valid: true,
            })),
            min,
            max,
            source: {
                card: options.source ?? context?.card,
                player: context?.player ?? player,
                abilityName: context?.abilityName,
                abilityText: context?.abilityText,
            },
            timestamp: Date.now(),
        });
        const ids: string[] = response?.selectedIds ?? [];
        return from.filter(card => ids.includes(card.instanceId)).slice(0, max);
    };

    if (amount === 'any') {
        const chosen = await ask(eligible, 'Choose any number of cards to discard', 0, eligible.length);
        return discardCards(turnManager, player, chosen, options);
    }

    const count = Math.min(amount, eligible.length);
    const prompt = count === 1 ? 'Choose a card to discard' : `Choose ${count} cards to discard`;
    const chosen = await ask(eligible, prompt, count, count);
    // It is not optional: what a missing or short answer leaves open is taken from the cheapest cards.
    const rest = byCost(eligible.filter((card: any) => !chosen.includes(card)));
    return discardCards(turnManager, player, [...chosen, ...rest.slice(0, count - chosen.length)], options);
}

const byCost = (cards: any[]) => [...cards].sort((a, b) => (a.cost ?? 0) - (b.cost ?? 0));

/** `count` cards of the player's hand, picked at random. */
export function randomCards(player: any, count: number): any[] {
    const hand = [...player.hand];
    const picked: any[] = [];
    while (picked.length < count && hand.length > 0) {
        picked.push(...hand.splice(Math.floor(Math.random() * hand.length), 1));
    }
    return picked;
}

/** The player whose turn it is acts first, then the others (rule 1.6.2). */
export function inTurnOrder(turnManager: any, players: any[]): any[] {
    const active = turnManager.game?.state?.turnPlayerId;
    return [...players].sort((a, b) => Number(b.id === active) - Number(a.id === active));
}
