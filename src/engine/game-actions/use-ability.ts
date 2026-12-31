import { TurnManager } from '../actions';
import { PlayerState } from '../state';
import { CardInstance, ChoiceType, ZoneType, ActivationCost } from '../models';
import { executeResolveEffect } from '../effects/resolve';
import { chooseAndDiscard, discardCards } from '../effects/discard';
import { banishCard } from '../combat/banishment';
import { dealDamage } from '../combat/deal-damage';
import { recordOutcome } from '../conditions/outcome';
import { GameEvent, EventContext } from '../abilities';
import { gateOpen } from '../conditions';
import { cardsUnder } from '../cards-under';
import { payableInk, payInk } from './pay-ink';
import { waysToPlay } from './ways-to-play';

const isType = (card: CardInstance, type: string) => (card.type || '').toLowerCase() === type;

/** The cards in hand that can pay a discard cost. */
export function discardable(player: PlayerState, cost: ActivationCost): CardInstance[] {
    return player.hand.filter(c => !cost.discardType || isType(c, cost.discardType));
}

/** The cards in hand that share their name with enough others to be revealed for the cost. */
const revealable = (player: PlayerState, count: number): CardInstance[] =>
    player.hand.filter(({ name }) => player.hand.filter(c => c.name === name).length >= count);

/** What a "banish one of your …" cost can be paid with. */
export function banishable(player: PlayerState, source: CardInstance, cost: ActivationCost): CardInstance[] {
    const [, other, type] = cost.banishTarget!.match(/^(other_)?(.+)$/)!;
    return player.play.filter(c => isType(c, type) && (!other || c.instanceId !== source.instanceId));
}

/** Why a card can't be exerted to pay a cost, or null if it can. */
function exertProblem(turnManager: TurnManager, card: CardInstance): string | null {
    if (!card.ready) return 'it is exerted';
    // Only characters have to be dry
    if (isType(card, 'character') && card.turnPlayed === turnManager.game.state.turnCount) return 'it is drying';
    return null;
}

/** The cards under this one that the player could play now, paying for them. */
export const playableFromUnder = (turnManager: TurnManager, player: PlayerState, host: CardInstance): CardInstance[] =>
    cardsUnder(host).filter(c => waysToPlay(turnManager, player, c, {}).length > 0);

const playsFromUnderLater = (ability: any): boolean => !!ability.effects?.some((e: any) => e.type === 'play_from_under_card' && e.later);

/** What "⟳ one of your …" can be paid with. */
function exertable(turnManager: TurnManager, player: PlayerState, source: CardInstance, { exertOther }: ActivationCost): CardInstance[] {
    return player.play.filter(c => isType(c, exertOther!.cardType)
        && (!exertOther!.subtype || c.subtypes?.includes(exertOther!.subtype))
        && (!exertOther!.here || c.locationId === source.instanceId)
        && !exertProblem(turnManager, c));
}

/** What an ability costs. The parsers write a `costs` array, which counts if there is one, or a `cost` object. */
export function activationCost(ability: any): ActivationCost {
    if (!Array.isArray(ability.costs) || ability.costs.length === 0) return { ...ability.cost };
    const cost: ActivationCost = {};
    for (const c of ability.costs) {
        if (c.type === 'exert') {
            if (c.target) cost.exertOther = c.target;
            else cost.exert = true;
        }
        if (c.type === 'ink') cost.ink = (cost.ink || 0) + (c.amount || 0);
        if (c.type === 'lore') cost.lore = c.amount;
        if (c.type === 'reveal_same_name') cost.revealSameName = c.amount;
        if (c.type === 'damage_self') cost.damageSelf = c.amount;
        if (c.type === 'discard') {
            cost.discard = (cost.discard || 0) + (c.amount || 0);
            if (c.cardType) cost.discardType = c.cardType;
        }
        if (c.type === 'banish') {
            cost.banish = true;
            if (c.target && c.target !== 'self') {
                cost.banishTarget = c.target;
                if (c.amount > 1) cost.banishCount = c.amount;
            }
        }
    }
    return cost;
}

/** What it costs right now: nothing while an effect lets the player use it for free (Maui's Fish Hook). */
const costNow = (turnManager: TurnManager, card: CardInstance, ability: any): ActivationCost =>
    turnManager.abilitySystem?.isAbilityFree(card, ability) ? {} : activationCost(ability);

/** Boost has a key of its own, which the turn log and the UI also know it by. */
const usedKey = (ability: any, abilityIndex: number) =>
    ability.keyword?.toLowerCase() === 'boost' ? 'boost' : `ability_${abilityIndex}`;

export const isActivated = (ability: any): boolean =>
    ability.trigger === 'activated' || ability.type === 'activated' || !!(ability.keyword === 'boost' && ability.costs);

export const usedThisTurn = (turnManager: TurnManager, card: CardInstance, abilityIndex: number): boolean =>
    card.meta?.usedAbilities?.[usedKey(card.parsedEffects?.[abilityIndex] ?? {}, abilityIndex)] === turnManager.game.state.turnCount;

/** Boost and "Once during your turn, …". One read as costing nothing is limited too: its cost was probably misread. */
const isOncePerTurn = (ability: any): boolean =>
    usedKey(ability, 0) === 'boost' || /\bonce\b/i.test(ability.rawText ?? '')
    || (!Object.values(activationCost(ability)).some(Boolean) && !playsFromUnderLater(ability));

/**
 * Why the player can't use this ability of a card in play now, or null if they can. The engine, the
 * bots' valid actions and the card menu all ask here.
 */
export function abilityProblem(turnManager: TurnManager, player: PlayerState, card: CardInstance, abilityIndex: number): string | null {
    const ability = card.parsedEffects?.[abilityIndex] as any;
    if (!ability) return 'there is no such ability';
    // 'on_start_turn' is for optional triggers handled manually
    if (!isActivated(ability) && ability.trigger !== 'on_start_turn') return 'it is not an activated ability';
    if ((ability.usableBy === 'opponents') === player.play.some(c => c.instanceId === card.instanceId)) return 'it is for the other player to use';
    if (!gateOpen(ability.usableWhile, { turnManager, player, card })) return 'its condition is not met';
    if (isOncePerTurn(ability) && usedThisTurn(turnManager, card, abilityIndex)) return 'already used this turn';
    if (playsFromUnderLater(ability) && playableFromUnder(turnManager, player, card).length === 0) return 'there is no card under it that you can play';
    return whyUnpayable(turnManager, player, card, costNow(turnManager, card, ability));
}

/** Why the player can't pay this cost now, or null if they can. */
export function whyUnpayable(turnManager: TurnManager, player: PlayerState, card: CardInstance, cost: ActivationCost): string | null {
    const count = cost.banishCount ?? 1;
    if (cost.banishTarget && banishable(player, card, cost).length < count) return count > 1 ? `not enough cards to banish (need ${count})` : 'no card to banish';
    const exertedOrDrying = cost.exert ? exertProblem(turnManager, card) : null;
    if (exertedOrDrying) return exertedOrDrying;
    if (cost.exertOther && exertable(turnManager, player, card, cost).length === 0) {
        const { subtype, cardType, here } = cost.exertOther;
        return `no ${[subtype, cardType].filter(Boolean).join(' ')} ${here ? 'here ' : ''}to exert`;
    }
    if (cost.ink && payableInk(player) < cost.ink) return `not enough ink (need ${cost.ink}, have ${payableInk(player)})`;
    if (cost.lore && player.lore < cost.lore) return `not enough lore (need ${cost.lore}, have ${player.lore})`;
    if (cost.discard && discardable(player, cost).length < cost.discard) return `not enough cards to discard (need ${cost.discard})`;
    if (cost.revealSameName && revealable(player, cost.revealSameName).length === 0) return `no ${cost.revealSameName} cards with the same name to reveal`;
    return null;
}

/**
 * Activate a card's ability during the player's turn
 */
export async function executeUseAbility(
    turnManager: TurnManager,
    player: PlayerState,
    cardId: string,
    abilityIndex: number,
    payload?: any
): Promise<boolean> {
    const card = Object.values(turnManager.game.state.players).flatMap(p => p.play).find(c => c.instanceId === cardId);
    if (!card) return false;

    const problem = abilityProblem(turnManager, player, card, abilityIndex);
    if (problem) {
        turnManager.logger.debug(`[${player.name}] ${card.name}'s ability ${abilityIndex} can't be used: ${problem}`);
        return false;
    }
    const effect = card.parsedEffects![abilityIndex];
    const effectAny = effect as any;
    const cost = costNow(turnManager, card, effect);
    if (!card.meta) card.meta = {};
    if (!card.meta.usedAbilities) card.meta.usedAbilities = {};

    /** What paying does is part of the resolution: "… with the same name as the banished character". */
    const paying: any = { card, player, abilityName: effectAny.abilityName, abilityText: effectAny.rawText };

    /** The player picks one of the cards that can pay a cost. It isn't optional: no answer takes the first. */
    const choosePayment = async (cards: CardInstance[], cardType: string, verb: string): Promise<CardInstance> => {
        if (cards.length === 1) return cards[0];
        const response = await turnManager.requestChoice({
            id: `cost_${Date.now()}`,
            type: cardType === 'item' ? ChoiceType.TARGET_ITEM : ChoiceType.TARGET_CHARACTER,
            playerId: player.id,
            prompt: `Choose ${/^[aeiou]/.test(cardType) ? 'an' : 'a'} ${cardType} to ${verb}`,
            options: cards.map(c => ({ id: c.instanceId, display: c.fullName || c.name, card: c, valid: true })),
            min: 1,
            max: 1,
            source: { card, player, abilityName: effect.abilityName },
            timestamp: Date.now(),
        });
        return cards.find(c => c.instanceId === response?.selectedIds?.[0]) ?? cards[0];
    };

    // Pay Costs
    const exerted: CardInstance[] = [];
    if (cost.exertOther) {
        const paidWith = await choosePayment(exertable(turnManager, player, card, cost), cost.exertOther.cardType, 'exert');
        exerted.push(paidWith);
        payload = { ...payload, paidWith };
    }
    if (cost.exert) exerted.push(card);
    for (const c of exerted) c.ready = false;

    if (cost.ink) await payInk(turnManager, player, cost.ink, paying);
    if (cost.lore) player.lore -= cost.lore;
    if (cost.revealSameName) {
        const all = revealable(player, cost.revealSameName);
        const byName = all.filter((c, i) => all.findIndex(other => other.name === c.name) === i);
        const { name } = await choosePayment(byName, 'card', 'reveal, with another of the same name');
        const revealed = all.filter(c => c.name === name).slice(0, cost.revealSameName);
        recordOutcome(paying, 'revealed', revealed);
        turnManager.logger.effect(player.name, 'Revealed', revealed.map(c => c.fullName || c.name).join(', '));
    }
    if (cost.discard) {
        const { discardType } = cost;
        const paidWith = discardable(player, cost).find(c => c.instanceId === payload?.discardCardId);
        if (paidWith && cost.discard === 1) {
            await discardCards(turnManager, player, [paidWith], { context: paying, asCost: true });
        } else {
            await chooseAndDiscard(turnManager, player, cost.discard, {
                context: paying, asCost: true, only: discardType ? c => isType(c, discardType) : undefined,
            });
        }
    }
    // Resist can reduce it to nothing: the cost is paid all the same.
    if (cost.damageSelf) await dealDamage(turnManager, [card], cost.damageSelf, card);
    if (cost.exertOther?.damage) await dealDamage(turnManager, [payload.paidWith], cost.exertOther.damage, card);

    if (cost.banish) {
        if (cost.banishTarget) {
            const banished: CardInstance[] = [];
            for (let i = 0; i < (cost.banishCount ?? 1); i++) {
                const left = banishable(player, card, cost).filter(c => !banished.includes(c))
                    .sort((a, b) => (a.cost || 0) - (b.cost || 0)); // no answer takes the cheapest
                banished.push(left.find(c => c.instanceId === payload?.banishTargetId)
                    ?? await choosePayment(left, cost.banishTarget.replace('other_', ''), 'banish'));
            }
            const [{ name, fullName, instanceId }] = banished;
            card.meta.lastBanishedForCost = { name, fullName, instanceId }; // read by `same_as_banished` (Hades - Double Dealer)
            for (const paid of banished) {
                await banishCard(turnManager, player, paid, card);
                turnManager.logger.action(player.name, `Banished ${paid.name} to pay ${card.name}'s cost`);
            }
            recordOutcome(paying, 'banished', banished);
        } else {
            // Banish self (default).
            await banishCard(turnManager, player, card, card);
            turnManager.trackZoneChange(card, ZoneType.Play, ZoneType.Discard);
            turnManager.logger.action(player.name, `Banished ${card.name} to pay cost`);
        }
    }

    payload = { ...payload, outcomes: paying.outcomes };

    // Extract ability name for logging
    let abilityDisplayName = effect.abilityName;
    if (!abilityDisplayName && effect.rawText) {
        // Try to extract ability name from rawText (format: "NAME Effect text")
        const nameMatch = effect.rawText.match(/^([A-Z][A-Z\s'-]+?)\s+(?:[⟳]|When|Whenever|While|Shift|Singer|Support|Evasive|Ward|Challenger|Reckless|Bodyguard|Rush)/);
        if (nameMatch) {
            abilityDisplayName = nameMatch[1].trim();
        } else {
            // Fallback to first 30 characters of rawText
            abilityDisplayName = effect.rawText.substring(0, 30) + (effect.rawText.length > 30 ? '...' : '');
        }
    }

    turnManager.logger.action(player.name, `Activated ${card.name}'s ability: ${abilityDisplayName || 'Unnamed Ability'}`);

    // Mark ability as used this turn
    card.meta.usedAbilities[usedKey(effect, abilityIndex)] = turnManager.game.state.turnCount;

    // Resolve Target (if any)
    let targetCard: CardInstance | undefined;
    if (payload?.targetId) {
        // Check Play (All Players)
        const allPlayers = Object.values(turnManager.game.state.players);
        for (const p of allPlayers) {
            const found = p.play.find(c => c.instanceId === payload.targetId);
            if (found) {
                targetCard = found;
                break;
            }
        }
    }

    // Execute Effect
    await executeResolveEffect(turnManager, player, effect, card, targetCard, payload);

    for (const c of exerted) {
        await turnManager.abilitySystem.emitEvent(GameEvent.CARD_EXERTED, {
            event: GameEvent.CARD_EXERTED, card: c, sourceCard: c, player, reason: 'ability', timestamp: Date.now()
        });
    }

    return true;
}
