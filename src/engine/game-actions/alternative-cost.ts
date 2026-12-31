import type { TurnManager } from '../actions';
import { matchesFilter } from '../abilities/card-filter';
import { banishCard } from '../combat/banishment';
import { CardInstance, ChoiceType } from '../models';
import { PlayerState, putCardsOnBottom } from '../state';
import { GameEvent } from '../abilities/events';

/**
 * "You may banish chosen item of yours to play this character for free": cards the player may give up
 * instead of paying the ink. Parsed to `{ type: 'play_for_free' | 'shift_for_free', payWith }`.
 */
export interface AlternativeCost {
    how: 'banish' | 'exert' | 'put_on_bottom';
    amount: number;
    filter: any;
}

interface PayableCost {
    cost: AlternativeCost;
    /** What it can be paid with; at least `amount` of them. */
    cards: CardInstance[];
    abilityName?: string;
}

/** The alternative cost the player could pay for this card right now, or null. */
export function alternativeCost(turnManager: TurnManager, player: any, card: any, to: 'play' | 'shift' = 'play'): PayableCost | null {
    for (const [ability, effect] of turnManager.abilitySystem.ownStaticEffects(card, e => e.type === `${to}_for_free` && e.payWith)) {
        const cost: AlternativeCost = effect.payWith;
        const from: CardInstance[] = cost.how === 'put_on_bottom' ? player.discard : player.play;
        const cards = from.filter(c => c.instanceId !== card.instanceId && (cost.how !== 'exert' || c.ready) && matchesFilter(c, cost.filter));
        if (cards.length >= cost.amount) return { cost, cards, abilityName: ability.abilityName };
    }
    return null;
}

const PROMPTS = {
    banish: (what: string) => `Banish ${what} to play it for free?`,
    exert: (what: string) => `Exert ${what} to play it for free?`,
    put_on_bottom: (what: string) => `Put ${what} from your discard on the bottom of your deck to play it for free?`,
};

/** Ask the player to pay it. False when they decline, and then nothing has been paid. */
export async function payAlternativeCost(turnManager: TurnManager, player: PlayerState, card: CardInstance, payable: PayableCost): Promise<boolean> {
    const { cost: { how, amount, filter }, cards, abilityName } = payable;
    const what = [filter.subtype, filter.cardType, how === 'put_on_bottom' && 'card'].filter(Boolean).join(' ');
    const response = await turnManager.requestChoice({
        id: `alternative_cost_${card.instanceId}_${Date.now()}`,
        type: how === 'put_on_bottom' ? ChoiceType.TARGET_CARD_IN_DISCARD : ChoiceType.TARGET_ITEM,
        playerId: player.id,
        prompt: `${card.fullName || card.name}: ${PROMPTS[how](`${amount} ${what}${amount > 1 ? 's' : ''}`)}`,
        options: cards.map(c => ({ id: c.instanceId, display: c.fullName || c.name, card: c, valid: true })),
        min: amount,
        max: amount,
        optional: true,
        source: { card, player, abilityName },
        timestamp: Date.now(),
    });
    if (response.declined || !response.selectedIds?.length) return false;
    // A bot names one card, however many it takes
    const chosen = cards.filter(c => response.selectedIds.includes(c.instanceId));
    const paid = [...chosen, ...cards.filter(c => !chosen.includes(c))].slice(0, amount);

    turnManager.logger.action(player.name, `Pays for ${card.name} with ${paid.map(c => c.name).join(', ')}`);
    if (how === 'put_on_bottom') putCardsOnBottom(player, ...paid);
    if (how === 'exert') for (const c of paid) c.ready = false;
    for (const c of how === 'put_on_bottom' ? [] : paid) {
        if (how === 'banish') await banishCard(turnManager, player, c, card);
        else {
            await turnManager.abilitySystem.emitEvent(GameEvent.CARD_EXERTED, {
                event: GameEvent.CARD_EXERTED, card: c, sourceCard: c, player, reason: 'ability', timestamp: Date.now(),
            });
        }
    }
    return true;
}
