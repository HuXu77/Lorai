import { TurnManager } from '../actions';
import { PlayerState } from '../state';
import { CardInstance, ChoiceType, ZoneType, ActivationCost } from '../models';
import { executeResolveEffect } from '../effects/resolve';
import { chooseAndDiscard, discardCards } from '../effects/discard';
import { banishCard } from '../combat/banishment';
import { dealDamage } from '../combat/deal-damage';
import { GameEvent, EventContext } from '../abilities';
import { gateOpen } from '../conditions';
import { payInk, readyInk } from './pay-ink';

const isType = (card: CardInstance, type: string) => (card.type || '').toLowerCase() === type;

/** The cards in hand that can pay a discard cost. */
export function discardable(player: PlayerState, cost: ActivationCost): CardInstance[] {
    return player.hand.filter(c => !cost.discardType || isType(c, cost.discardType));
}

/** What a "banish one of your …" cost can be paid with. */
export function banishable(player: PlayerState, source: CardInstance, cost: ActivationCost): CardInstance[] {
    const type = cost.banishTarget === 'other_character' ? 'character' : 'item';
    return player.play.filter(c => isType(c, type) && (cost.banishTarget === 'item' || c.instanceId !== source.instanceId));
}

/** Why a card can't be exerted to pay a cost, or null if it can. */
function exertProblem(turnManager: TurnManager, card: CardInstance): string | null {
    if (!card.ready) return 'it is exerted';
    // Only characters have to be dry
    if (isType(card, 'character') && card.turnPlayed === turnManager.game.state.turnCount) return 'it is drying';
    return null;
}

/** What "⟳ one of your …" can be paid with. */
function exertable(turnManager: TurnManager, player: PlayerState, { exertOther }: ActivationCost): CardInstance[] {
    return player.play.filter(c => isType(c, exertOther!.cardType)
        && (!exertOther!.subtype || c.subtypes?.includes(exertOther!.subtype))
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
        if (c.type === 'damage_self') cost.damageSelf = c.amount;
        if (c.type === 'discard') {
            cost.discard = (cost.discard || 0) + (c.amount || 0);
            if (c.cardType) cost.discardType = c.cardType;
        }
        if (c.type === 'banish') {
            cost.banish = true;
            if (c.target && c.target !== 'self') cost.banishTarget = c.target; // e.g. 'other_character' (Hades)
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
    || !Object.values(activationCost(ability)).some(Boolean);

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
    return whyUnpayable(turnManager, player, card, costNow(turnManager, card, ability));
}

/** Why the player can't pay this cost now, or null if they can. */
export function whyUnpayable(turnManager: TurnManager, player: PlayerState, card: CardInstance, cost: ActivationCost): string | null {
    // "Banish one of your other characters" (Hades), "… of your items": it cannot be used without one.
    if (cost.banishTarget && banishable(player, card, cost).length === 0) return 'no card to banish';
    const exertedOrDrying = cost.exert ? exertProblem(turnManager, card) : null;
    if (exertedOrDrying) return exertedOrDrying;
    if (cost.exertOther && exertable(turnManager, player, cost).length === 0) {
        const { subtype, cardType } = cost.exertOther;
        return `no ${[subtype, cardType].filter(Boolean).join(' ')} to exert`;
    }
    if (cost.ink && readyInk(player) < cost.ink) return `not enough ink (need ${cost.ink}, have ${readyInk(player)})`;
    if (cost.lore && player.lore < cost.lore) return `not enough lore (need ${cost.lore}, have ${player.lore})`;
    if (cost.discard && discardable(player, cost).length < cost.discard) return `not enough cards to discard (need ${cost.discard})`;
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

    /** The player picks one of the cards that can pay a cost. It isn't optional: no answer takes the first. */
    const choosePayment = async (cards: CardInstance[], type: ChoiceType, prompt: string): Promise<CardInstance> => {
        const response = await turnManager.requestChoice({
            id: `cost_${Date.now()}`,
            type,
            playerId: player.id,
            prompt,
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
        const { cardType } = cost.exertOther;
        exerted.push(await choosePayment(exertable(turnManager, player, cost),
            cardType === 'item' ? ChoiceType.TARGET_ITEM : ChoiceType.TARGET_CHARACTER, `Choose ${/^[aeiou]/.test(cardType) ? 'an' : 'a'} ${cardType} to exert`));
    }
    if (cost.exert) exerted.push(card);
    for (const c of exerted) c.ready = false;

    if (cost.ink) payInk(player, cost.ink);
    if (cost.lore) player.lore -= cost.lore;
    if (cost.discard) {
        const { discardType } = cost;
        const context: any = { card, player, abilityName: effectAny.abilityName, abilityText: effectAny.rawText };
        const paidWith = discardable(player, cost).find(c => c.instanceId === payload?.discardCardId);
        if (paidWith && cost.discard === 1) {
            await discardCards(turnManager, player, [paidWith], { context, asCost: true });
        } else {
            await chooseAndDiscard(turnManager, player, cost.discard, {
                context, asCost: true, only: discardType ? c => isType(c, discardType) : undefined,
            });
        }
        payload = { ...payload, outcomes: context.outcomes }; // "… equal to the discarded character's ◊"
    }
    // Resist can reduce it to nothing: the cost is paid all the same.
    if (cost.damageSelf) await dealDamage(turnManager, [card], cost.damageSelf, card);

    if (cost.banish) {
        if (cost.banishTarget === 'other_character') {
            // "Banish one of your OTHER characters" (Hades). Pick the payload's choice, else the
            // least valuable other character (bot). Record it so a same_as_banished effect can
            // reference its name (e.g. "play a character with the same name … for free").
            const others = banishable(player, card, cost);
            const chosen = (payload?.banishTargetId && others.find((c: any) => c.instanceId === payload.banishTargetId))
                || [...others].sort((a: any, b: any) => (a.cost || 0) - (b.cost || 0))[0];
            if (chosen) {
                card.meta.lastBanishedForCost = { name: chosen.name, fullName: chosen.fullName, instanceId: chosen.instanceId };
                await banishCard(turnManager, player, chosen, card);
                turnManager.logger.action(player.name, `Banished ${chosen.name} to pay ${card.name}'s cost`);
            }
        } else if (cost.banishTarget) {
            const items = banishable(player, card, cost);
            const item = items.find(c => c.instanceId === payload?.banishTargetId)
                ?? await choosePayment(items, ChoiceType.TARGET_ITEM, 'Choose an item to banish');
            await banishCard(turnManager, player, item, card);
            turnManager.logger.action(player.name, `Banished ${item.name} to pay ${card.name}'s cost`);
        } else {
            // Banish self (default).
            await banishCard(turnManager, player, card, card);
            turnManager.trackZoneChange(card, ZoneType.Play, ZoneType.Discard);
            turnManager.logger.action(player.name, `Banished ${card.name} to pay cost`);
        }
    }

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
