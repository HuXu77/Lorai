import { TurnManager } from '../actions';
import { PlayerState } from '../state';
import { CardInstance, ChoiceType, ZoneType, ActivationCost } from '../models';
import { executeResolveEffect } from '../effects/resolve';
import { chooseAndDiscard, discardCards } from '../effects/discard';
import { banishCard } from '../combat/banishment';
import { GameEvent, EventContext } from '../abilities';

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
    const card = player.play.find(c => c.instanceId === cardId);
    if (!card) return false;

    if (!card.parsedEffects || !card.parsedEffects[abilityIndex]) {
        turnManager.logger.debug(`[${player.name}] Invalid ability index ${abilityIndex} on ${card.name}.`);
        return false;
    }
    const effect = card.parsedEffects[abilityIndex];

    // Allow 'activated' AND 'on_start_turn' (for optional triggers handled manually)
    // CRITICAL FIX: Check both 'trigger' and 'type' fields since abilities can be represented either way
    // Also check for Boost keyword which is an activated ability
    const effectAny = effect as any;
    const isActivated = effectAny.trigger === 'activated' ||
        effectAny.type === 'activated' ||
        (effectAny.keyword === 'boost' && effectAny.costs);
    const isStartTurn = effectAny.trigger === 'on_start_turn';

    if (!isActivated && !isStartTurn) {
        turnManager.logger.debug(`[${player.name}] Not an activated or start-of-turn ability (Trigger: ${effectAny.trigger}, Type: ${effectAny.type}, Keyword: ${effectAny.keyword})`);
        return false;
    }

    // INFINITE LOOP PROTECTION: Check if ability already used this turn
    if (!card.meta) card.meta = {};
    if (!card.meta.usedAbilities) card.meta.usedAbilities = {};

    // For Boost, use the shared 'boost' key to match executor
    let abilityKey = `ability_${abilityIndex}`;
    if (effectAny.keyword?.toLowerCase() === 'boost') {
        abilityKey = 'boost';
    }
    const currentTurn = turnManager.game.state.turnCount;

    if (card.meta.usedAbilities[abilityKey] === currentTurn) {
        turnManager.logger.debug(`[${player.name}] ${card.name}'s ability ${abilityIndex} already used this turn.`);
        return false;
    }

    // Validate Costs
    let cost: ActivationCost = effect.cost ? { ...effect.cost } : {};

    // BACKWARD COMPATIBILITY: Map 'costs' array (from new parser) to ActivationCost object
    // CRITICAL FIX: If 'costs' array exists, it is the source of truth. 
    // We must reset 'cost' to avoid double-counting if the parser populated both.
    if ((effect as any).costs && Array.isArray((effect as any).costs) && (effect as any).costs.length > 0) {
        cost = {}; // Reset to build from costs array
        (effect as any).costs.forEach((c: any) => {
            if (c.type === 'exert') cost.exert = true;
            if (c.type === 'ink') cost.ink = (cost.ink || 0) + (c.amount || 0);
            if (c.type === 'discard') {
                cost.discard = (cost.discard || 0) + (c.amount || 0);
                if (c.cardType) cost.discardType = c.cardType;
            }
            if (c.type === 'banish') {
                cost.banish = true;
                if (c.target && c.target !== 'self') cost.banishTarget = c.target; // e.g. 'other_character' (Hades)
            }
        });
    }

    // "Banish one of your other characters" (Hades), "… of your items": it cannot be used without one.
    if (cost.banish && cost.banishTarget && banishable(player, card, cost).length === 0) {
        turnManager.logger.debug(`[${player.name}] ${card.name} needs a card to banish; cannot activate.`);
        return false;
    }

    // 1. Exert Cost
    if (cost.exert) {
        if (!card.ready) {
            turnManager.logger.debug(`[${player.name}] ${card.name} is exerted and cannot use this ability.`);
            return false;
        }
        // Check drying (activated abilities requiring exert usually require drying)
        // Only Characters have drying sickness (summoning sickness)
        if (card.type === 'Character' && card.turnPlayed === turnManager.game.state.turnCount) {
            // Exception: Rush (if ability is an attack? No, Rush is for challenging)
            turnManager.logger.debug(`[${player.name}] ${card.name} is drying and cannot use exert ability.`);
            return false;
        }
    }

    // 2. Ink Cost
    if (cost.ink) {
        const readyInk = player.inkwell.filter(i => i.ready).length;
        if (readyInk < cost.ink) {
            turnManager.logger.debug(`[${player.name}] Not enough ink (Need ${cost.ink}, Have ${readyInk}).`);
            return false;
        }
    }

    // 3. Discard Cost
    if (cost.discard) {
        if (discardable(player, cost).length < cost.discard) {
            turnManager.logger.debug(`[${player.name}] Not enough cards to discard (Need ${cost.discard}, Have ${player.hand.length}).`);
            return false;
        }
    }

    // Pay Costs
    if (cost.exert) {
        card.ready = false;
    }

    if (cost.ink) {
        let paid = 0;
        for (const inkCard of player.inkwell) {
            if (inkCard.ready && paid < cost.ink) {
                inkCard.ready = false;
                paid++;
            }
        }
    }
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
            const response = payload?.banishTargetId ? undefined : await turnManager.requestChoice({
                id: `cost_${Date.now()}`,
                type: ChoiceType.TARGET_ITEM,
                playerId: player.id,
                prompt: 'Choose an item to banish',
                options: items.map(c => ({ id: c.instanceId, display: c.fullName || c.name, card: c, valid: true })),
                min: 1,
                max: 1,
                source: { card, player, abilityName: (effect as any).abilityName },
                timestamp: Date.now(),
            });
            const id = payload?.banishTargetId ?? response?.selectedIds?.[0];
            const item = items.find(c => c.instanceId === id) ?? items[0];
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
    card.meta.usedAbilities[abilityKey] = currentTurn;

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

    if (cost.exert) {
        await turnManager.abilitySystem.emitEvent(GameEvent.CARD_EXERTED, {
            event: GameEvent.CARD_EXERTED, card, sourceCard: card, player, reason: 'ability', timestamp: Date.now()
        });
    }

    return true;
}
