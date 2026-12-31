import { TurnManager } from '../actions';
import { moveCardToZone, PlayerState } from '../state';
import { CardInstance, ChoiceType, ZoneType, ActivationCost } from '../models';
import { executeResolveEffect } from '../effects/resolve';
import { banishCard } from '../combat/banishment';
import { GameEvent, EventContext } from '../abilities';
import { matchesFilter } from '../abilities/card-filter';
import { recordOutcome } from '../conditions/outcome';

const discardable = (player: PlayerState, cost: ActivationCost): CardInstance[] =>
    player.hand.filter(c => matchesFilter(c, cost.discardFilter));

/** "Choose and discard a card —". Returns what was discarded, for an effect that asks about it. */
async function payDiscard(
    turnManager: TurnManager, player: PlayerState, card: CardInstance, ability: any, cost: ActivationCost, payload: any
): Promise<any> {
    const context: any = {};
    const discarded: CardInstance[] = [];
    for (let i = 0; i < cost.discard!; i++) {
        const options = discardable(player, cost);
        let chosen = options.find(c => c.instanceId === payload?.discardCardId);
        if (!chosen) {
            const response = await turnManager.requestChoice({
                id: `discard_cost_${Date.now()}_${i}`,
                type: ChoiceType.DISCARD_FROM_HAND,
                playerId: player.id,
                prompt: `Choose a card to discard for ${card.fullName || card.name}`,
                options: options.map(c => ({ id: c.instanceId, display: c.fullName || c.name, label: c.name, card: c, valid: true })),
                min: 1,
                max: 1,
                source: { card, player, abilityName: ability.abilityName, abilityText: ability.rawText },
                timestamp: Date.now(),
            } as any);
            // The cost was accepted by using the ability, so it is paid even without an answer.
            chosen = options.find(c => c.instanceId === response.selectedIds[0]) ?? options[0];
        }
        moveCardToZone(player, chosen, ZoneType.Discard);
        turnManager.trackZoneChange(chosen, ZoneType.Hand, ZoneType.Discard);
        turnManager.logger.action(player.name, `Paid discard cost: ${chosen.name}`);
        discarded.push(chosen);
        await turnManager.abilitySystem.emitEvent(GameEvent.CARD_DISCARDED, { card: chosen, player, source: card });
    }
    recordOutcome(context, 'discarded', discarded);
    return context.outcomes;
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
                cost.discardFilter = c.filter;
            }
            if (c.type === 'banish') {
                cost.banish = true;
                if (c.target) cost.banishTarget = c.target; // e.g. 'other_character' (Hades)
            }
        });
    }

    // "Banish one of your other characters" (Hades) — the ability cannot be used without one.
    const otherCharacters = () => player.play.filter(
        (c: any) => (c.type || '').toLowerCase() === 'character' && c.instanceId !== card.instanceId);
    if (cost.banish && cost.banishTarget === 'other_character' && otherCharacters().length === 0) {
        turnManager.logger.debug(`[${player.name}] ${card.name} needs another character to banish; cannot activate.`);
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
        payload = { ...payload, outcomes: await payDiscard(turnManager, player, card, effect, cost, payload) };
    }

    if (cost.banish) {
        if (cost.banishTarget === 'other_character') {
            // "Banish one of your OTHER characters" (Hades). Pick the payload's choice, else the
            // least valuable other character (bot). Record it so a same_as_banished effect can
            // reference its name (e.g. "play a character with the same name … for free").
            const others = otherCharacters();
            const chosen = (payload?.banishTargetId && others.find((c: any) => c.instanceId === payload.banishTargetId))
                || [...others].sort((a: any, b: any) => (a.cost || 0) - (b.cost || 0))[0];
            if (chosen) {
                card.meta.lastBanishedForCost = { name: chosen.name, fullName: chosen.fullName, instanceId: chosen.instanceId };
                await banishCard(turnManager, player, chosen, card);
                turnManager.logger.action(player.name, `Banished ${chosen.name} to pay ${card.name}'s cost`);
            }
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
