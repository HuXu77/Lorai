/**
 * Play Card Action Handler
 * 
 * Every card that is played goes through here, whether a player takes the action or an effect plays it:
 * - Shift: Play onto existing character with reduced cost
 * - Sing: Use characters to pay for Song cards
 * - Normal Play: Pay ink cost and put into play/discard
 * - Triggered abilities through the event bus
 */

import { cardsUnder, moveEffect, underArrays } from '../cards-under';
import { matchesFilter } from '../abilities/card-filter';
import { spendCostReductions } from '../cost-reductions';
import { recordDropsToPlay, recordSingers } from '../conditions';
import { keepLocationOnShift } from './move-to-location';
import { moveCardToZone, PlayerState } from '../state';
import { CardInstance, CardType, ChoiceRequest, ChoiceType, ZoneType } from '../models';
import { GameEvent } from '../abilities/events';
import type { TurnManager } from '../actions';
import { chooseAndDiscard } from '../effects/discard';
import { alternativeCost, payAlternativeCost } from './alternative-cost';
import { askDrops, payableInk, payWith } from './pay-ink';
import { chooseWayToPlay } from './ways-to-play';
import { canPlayCard, isDuoShift, shiftAbility, shiftCost, shiftDiscard, shiftDrops, shiftPartners, singingRequirement } from '../turn-manager/card-play-helpers';
import type {
    PlayCardValidationOptions,
    SingerValidationCandidate,
} from '../turn-manager/card-play-helpers';

type PreparedPlay =
    | { mode: 'normal'; effectiveCost: number }
    | { mode: 'shift'; shiftTarget?: CardInstance; shiftEffect?: any; effectiveCost: number }
    | {
        mode: 'sing';
        singers: CardInstance[];
        singerCandidates: SingerValidationCandidate[];
        requiredSingingValue: number;
    };

export interface PlayOptions {
    /** Without paying its cost. */
    free?: boolean;
    /** An effect plays the card: from wherever it is, and in any phase. */
    byEffect?: boolean;
    /** "… and it enters play exerted." */
    exerted?: boolean;
    /** The effect says "shift" ('must') or "play or shift" ('may'). Playing for free alone rules Shift out (rule 6.1.7). */
    shift?: 'may' | 'must';
}

/** The card a player can play: from their hand, and by an effect from any of their zones or under one of their cards. */
function findPlayable(player: PlayerState, cardId: string, byEffect?: boolean): CardInstance | undefined {
    const zones = byEffect
        ? [player.hand, player.discard, player.deck, player.inkwell, player.play.flatMap(cardsUnder)]
        : [player.hand];
    return zones.flat().find(c => c.instanceId === cardId);
}

/**
 * Execute play card action
 * 
 * @param turnManager - The TurnManager instance
 * @param player - The player playing the card
 * @param cardId - Instance ID of the card to play
 * @param singerId - Optional: ID of singer for Song cards (legacy single-singer)
 * @param shiftTargetId - Optional: ID of character to shift onto
 * @param targetId - Optional: ID of target for the card's effect
 * @param payload - Optional: Additional data for effects
 * @param singerIds - Optional: Array of singer IDs for multi-singer Songs
 * @returns True if card was played successfully
 */
export async function executePlayCard(
    turnManager: TurnManager,
    player: PlayerState,
    cardId: string,
    singerId?: string,
    shiftTargetId?: string,
    targetId?: string,
    payload?: any,
    singerIds?: string[],
    options?: PlayOptions
): Promise<boolean> {
    const logger = turnManager.logger;
    const game = turnManager.game;
    const card = findPlayable(player, cardId, options?.byEffect)
        ?? player.discard.find(c => c.instanceId === cardId && turnManager.abilitySystem.playFromDiscard(c));
    const fromDiscard = card?.zone === ZoneType.Discard;
    let effectiveSingerIds = singerIds || (singerId ? [singerId] : []);
    if (card && options?.byEffect) {
        const way = await chooseWayToPlay(turnManager, player, card, options);
        if (!way) {
            logger.debug(`${card.name} can't be played now`);
            return false;
        }
        shiftTargetId = way.shiftTargetId;
        effectiveSingerIds = way.singerIds ?? [];
    }
    const prepared = card
        ? preparePlay(turnManager, player, card, shiftTargetId, effectiveSingerIds, options)
        : { mode: 'normal' as const, effectiveCost: 0 };
    const alternative = card && !options?.free && prepared.mode !== 'sing' && prepared.effectiveCost > 0
        ? alternativeCost(turnManager, player, card, prepared.mode === 'shift' ? 'shift' : 'play') : null;

    const validationOptions: PlayCardValidationOptions = prepared.mode === 'normal'
        ? {
            mode: 'normal',
            byEffect: options?.byEffect,
            phase: game.state.phase,
            activeEffects: game.state.activeEffects,
            fromDiscard,
            effectiveCost: alternative ? 0 : prepared.effectiveCost,
        }
        : prepared.mode === 'shift'
            ? {
                mode: 'shift',
                phase: game.state.phase,
                activeEffects: game.state.activeEffects,
                fromDiscard,
                shiftTarget: prepared.shiftTarget,
                shiftEffect: prepared.shiftEffect,
                byEffect: options?.byEffect,
                free: options?.free,
                effectiveCost: alternative ? 0 : prepared.effectiveCost,
            }
            : {
                mode: 'sing',
                byEffect: options?.byEffect,
                phase: game.state.phase,
                activeEffects: game.state.activeEffects,
                singers: prepared.singerCandidates,
                requiredSingingValue: prepared.requiredSingingValue,
            };

    const validation = canPlayCard(player, card, validationOptions);
    if (!validation.valid || !card) {
        logger.debug(validation.reason || `Card ${cardId} cannot be played`);
        return false;
    }

    if (turnManager.abilitySystem.isRestricted('play', card)) {
        logger.debug(`${card.name} can't be played: an effect forbids it`);
        return false;
    }
    if (prepared.mode === 'sing' && prepared.singers.some(singer => singer.turnPlayed === game.state.turnCount)) {
        logger.debug('A drying character can\'t sing');
        return false;
    }
    const silenced = prepared.mode === 'sing'
        && prepared.singers.find(singer => turnManager.abilitySystem.isRestricted('sing', singer)
            || (prepared.singers.length === 1 && turnManager.abilitySystem.isRestricted('sing_alone', singer)));
    if (silenced) {
        logger.debug(`${silenced.name} can't sing`);
        return false;
    }

    // Nothing above this line may mutate gameplay state. Execution starts only after
    // the complete attempt has one successful preflight verdict.
    if (alternative && prepared.mode !== 'sing') {
        if (await payAlternativeCost(turnManager, player, card, alternative)) prepared.effectiveCost = 0;
        else if (payableInk(player) < prepared.effectiveCost) return false;
    }
    if (prepared.mode === 'shift') {
        return handleShift(
            turnManager,
            player,
            card,
            prepared.shiftTarget!,
            prepared.effectiveCost,
            options
        );
    }
    if (prepared.mode === 'sing') {
        return handleSing(turnManager, player, card, prepared.singers, targetId, payload);
    }
    return handleNormalPlay(
        turnManager,
        player,
        card,
        prepared.effectiveCost,
        targetId,
        payload,
        options
    );
}

function preparePlay(
    turnManager: TurnManager,
    player: PlayerState,
    card: CardInstance,
    shiftTargetId: string | undefined,
    singerIds: string[],
    options?: PlayOptions
): PreparedPlay {
    if (shiftTargetId) {
        const shiftTarget = player.play.find(c => c.instanceId === shiftTargetId);
        const shiftEffect = shiftAbility(turnManager, player, card);

        return {
            mode: 'shift',
            shiftTarget,
            shiftEffect,
            effectiveCost: shiftEffect && !options?.free ? shiftCost(turnManager, player, card, shiftTarget) : 0,
        };
    }

    if (singerIds.length > 0) {
        const singerCandidates = singerIds.map(id => {
            const singer = player.play.find(c => c.instanceId === id);
            return {
                id,
                card: singer,
                singingValue: singer ? turnManager.getSingingValue(singer) : 0,
            };
        });
        return {
            mode: 'sing',
            singers: singerCandidates.flatMap(candidate => candidate.card ? [candidate.card] : []),
            singerCandidates,
            requiredSingingValue: singingRequirement(card),
        };
    }

    return {
        mode: 'normal',
        effectiveCost: options?.free ? 0 : turnManager.abilitySystem.getModifiedCost(card, player),
    };
}

/** "The next character you play this turn enters play exerted and gains Bodyguard until …": this is the one. */
function applyNextCardModifiers(turnManager: TurnManager, player: PlayerState, card: CardInstance): void {
    const { state } = turnManager.game;
    const applies = (e: any) => e.modificationType === 'modify_next_card' && e.targetPlayerIds?.includes(player.id)
        && matchesFilter(card, e.params.filter);
    const modifiers = (state.activeEffects as any[]).filter(applies);
    state.activeEffects = state.activeEffects.filter(e => !modifiers.includes(e));
    for (const { params, sourceCardId } of modifiers) {
        if (params.exerted) card.ready = false;
        if (params.keyword) {
            turnManager.addActiveEffect({
                id: `next_card_${card.instanceId}_${Date.now()}`, type: 'modification', modificationType: 'grant_keyword',
                params: { keyword: params.keyword }, targetCardIds: [card.instanceId], targetPlayerIds: [player.id],
                duration: params.duration, sourceCardId, sourcePlayerId: player.id, timestamp: Date.now(),
            } as any);
        }
    }
}

/** The second character a Duo or Combo Shift goes on top of. Duo needs both, Combo may go on one of them alone. */
async function chooseShiftPartner(turnManager: TurnManager, player: PlayerState, card: CardInstance, target: CardInstance): Promise<CardInstance | undefined> {
    const partners = shiftPartners(card, target, player.play);
    const needed = isDuoShift(card);
    if (partners.length === 0 || (needed && partners.length === 1)) return partners[0];
    const response = await turnManager.requestChoice({
        id: `shift_partner_${card.instanceId}_${Date.now()}`,
        type: ChoiceType.TARGET_CHARACTER,
        playerId: player.id,
        prompt: needed
            ? `Choose the other character to put ${card.name} on top of`
            : `You may also put ${card.name} on top of a second character`,
        options: partners.map(partner => ({
            id: partner.instanceId, display: partner.fullName || partner.name, card: partner, valid: true,
        })),
        min: needed ? 1 : 0,
        max: 1,
        optional: !needed,
        source: { card, player, abilityName: 'Shift' },
        timestamp: Date.now(),
    } as ChoiceRequest);
    return partners.find(partner => partner.instanceId === response?.selectedIds?.[0]) ?? (needed ? partners[0] : undefined);
}

/** `top` with `below` at the bottom of its stack. */
function stackOnto(top: CardInstance, below: CardInstance): void {
    let last = top;
    while (last.meta?.shiftedUnder) last = last.meta.shiftedUnder;
    last.meta = { ...last.meta, shiftedUnder: below };
}

/**
 * What effects did to the covered characters stays with the new one; their own text doesn't (rule
 * 8.10.5). What was under them is under it now.
 */
function takeOver(turnManager: TurnManager, card: CardInstance, covered: CardInstance[]): void {
    for (const effect of turnManager.game.state.activeEffects as any[]) {
        // Those of its text are worked out anew
        if (!['while_active', 'while_condition'].includes(effect.duration)) moveEffect(effect, covered, card);
    }
    const shields = covered.flatMap(c => c.damageShields ?? []);
    card.damageShields = shields.length ? shields : undefined;

    const under = [...new Set(covered.flatMap(c => underArrays(c).flat()))];
    for (const c of covered) {
        delete c.cardsUnder;
        delete c.damageShields;
        if (c.meta) delete c.meta.cardsUnder;
    }
    delete card.cardsUnder;
    card.meta = { shiftedUnder: covered[0], ...(under.length && { cardsUnder: under }) };
    if (covered[1]) stackOnto(covered[0], covered[1]);
}

/**
 * Handle Shift: Play card onto existing character with reduced cost
 */
async function handleShift(
    turnManager: TurnManager,
    player: PlayerState,
    card: CardInstance,
    shiftTarget: CardInstance,
    inkCost: number,
    options?: PlayOptions
): Promise<boolean> {
    const logger = turnManager.logger;
    const abilitySystem = turnManager.abilitySystem;

    const partner = await chooseShiftPartner(turnManager, player, card, shiftTarget);
    const covered = partner ? [shiftTarget, partner] : [shiftTarget];
    // "Shift Remove 2 ink drops": besides those that pay ⬡
    const toRemove = options?.free ? 0 : shiftDrops(card);
    const drops = toRemove + await askDrops(turnManager, player, inkCost, { card, abilityName: 'Shift' });

    // Pay the cards ("Shift: Discard a song card"), which the preflight has counted
    const discard = options?.free ? null : shiftDiscard(player, card);
    if (discard) {
        await chooseAndDiscard(turnManager, player, discard.amount, {
            source: card, asCost: true, only: other => discard.payable.includes(other),
        });
        // A "whenever you discard" trigger can take the character away meanwhile.
        if (!player.play.includes(shiftTarget)) {
            logger.debug(`${shiftTarget.name} left play while the Shift cost of ${card.name} was paid`);
            return false;
        }
    }

    spendCostReductions(player, card, true);

    const entersExerted = playsExerted(turnManager, card, options);
    // Replace target in play
    const targetIndex = player.play.findIndex(c => c.instanceId === shiftTarget.instanceId);
    player.play[targetIndex] = card;
    moveCardToZone(player, card, ZoneType.Play, 'played');
    recordDropsToPlay(turnManager, card, drops);

    // Inherit state: of two characters, exerted and drying win (rule 8.10.4.2)
    card.ready = covered.every(c => c.ready) && !entersExerted;
    card.damage = covered.reduce((sum, c) => sum + c.damage, 0) + (turnManager.abilitySystem?.damageOnEntry(card) ?? 0);
    card.turnPlayed = Math.max(...covered.map(c => c.turnPlayed));
    keepLocationOnShift(card, shiftTarget);
    if (partner) player.play = player.play.filter(c => c !== partner);
    takeOver(turnManager, card, covered);
    // "Temporary Shift" (temporary-shift.ts). The parser drops the word, so this asks the printed keyword.
    if (card.abilities?.some(ability => /^temporary\b.*\bshift/i.test(ability.keyword ?? ''))) card.meta.temporary = true;
    applyNextCardModifiers(turnManager, player, card);

    // Paid now that the card has left the hand, and before it listens itself (a card that was in play before still does).
    // What this triggers can wait for a player
    if (drops > 0) abilitySystem.unregisterCard(card);
    const paying = payWith(turnManager, player, inkCost + toRemove, drops, card);
    abilitySystem.registerCard(card);
    covered.forEach(c => {
        abilitySystem.moveGrantedAbilities(c, card);
        abilitySystem.unregisterCard(c);
    });
    turnManager.recalculateEffects();

    logger.action(player.name, `Shifted ${card.name} onto ${covered.map(c => c.name).join(' and ')}`, {
        card,
        cost: inkCost,
        shiftTarget: shiftTarget,
        type: 'shift'
    });

    // "When you play a Floodborn character on this card": all the covered card still listens for
    covered.forEach(c => c.parsedEffects?.filter((ability: any) => ability.triggerFilter?.playedOn || ability.triggerFilter?.isShiftOnSelf)
        .forEach((ability: any) => abilitySystem.registerAbility(c, ability)));
    await paying;

    // Emit CARD_PLAYED event (triggers abilities registered via event system)
    await abilitySystem.emitEvent(GameEvent.CARD_PLAYED, {
        card,
        player,
        wasShifted: true,
        shiftedOnto: covered,
        costPaid: options?.free || discard ? undefined : inkCost
    });
    covered.forEach(c => abilitySystem.unregisterCard(c));

    // A shifted character also enters play (self-gated in the bus).
    await abilitySystem.emitEvent(GameEvent.CARD_ENTERS_PLAY, {
        card,
        sourceCard: card,
        player
    });

    return true;
}

/**
 * Handle Sing: Use characters to pay for Song cards
 */
async function handleSing(
    turnManager: TurnManager,
    player: PlayerState,
    card: CardInstance,
    singers: CardInstance[],
    targetId?: string,
    payload?: any
): Promise<boolean> {
    const logger = turnManager.logger;
    const abilitySystem = turnManager.abilitySystem;

    spendCostReductions(player, card);

    // Exert all singers
    singers.forEach(s => {
        s.ready = false;
    });

    moveCardToZone(player, card, ZoneType.Resolving, 'played');

    recordSingers(turnManager, card, singers);

    // Resolve target
    const targetCard = await resolveTarget(turnManager, targetId);

    // Execute action card abilities
    await resolveActionCard(turnManager, card, player, targetCard, payload);

    // Emit event
    await abilitySystem.emitEvent(GameEvent.CARD_PLAYED, {
        card,
        player,
        targetCard
    });

    if (targetCard) {
        await abilitySystem.emitEvent(GameEvent.CARD_CHOSEN, {
            player,
            card: targetCard,
            sourceCard: card
        });
    }

    for (const singer of singers) {
        await abilitySystem.emitEvent(GameEvent.CARD_EXERTED, {
            card: singer, sourceCard: singer, player, reason: 'sing', timestamp: Date.now()
        });
        await abilitySystem.emitEvent(GameEvent.CARD_SINGS_SONG, {
            card: singer,
            sourceCard: singer,
            player,
            songCard: card
        });
    }

    singers.forEach(s => {
        logger.action(player.name, `${s.name} sings ${card.name}`);
    });

    return true;
}

/**
 * Handle Normal Play: Pay ink cost and put card into play/discard
 */
async function handleNormalPlay(
    turnManager: TurnManager,
    player: PlayerState,
    card: CardInstance,
    effectiveCost: number,
    targetId?: string,
    payload?: any,
    options?: PlayOptions
): Promise<boolean> {
    const logger = turnManager.logger;
    const game = turnManager.game;

    if (options?.free) {
        logger.debug(`Playing ${card.name} for free.`);
    }

    const drops = await askDrops(turnManager, player, effectiveCost, { card });
    spendCostReductions(player, card);

    // Move card to its destination before resolving targets.
    const entersExerted = playsExerted(turnManager, card, options);
    const destination = card.type === CardType.Action ? ZoneType.Resolving : ZoneType.Play;
    moveCardToZone(player, card, destination, 'played');
    recordDropsToPlay(turnManager, card, drops);
    // Paid now that the card has left the hand, and before its own abilities listen (a card that was in play before still does)
    if (drops > 0) turnManager.abilitySystem.unregisterCard(card);
    await payWith(turnManager, player, effectiveCost, drops, card);

    // Resolve target
    const targetCard = await resolveTarget(turnManager, targetId);
    const targetPlayer = targetId && !targetCard ? game.state.players[targetId] : undefined;

    // Nobody pays for a card that is played for free, or sung
    const costPaid = options?.free ? undefined : effectiveCost;
    if (card.type === CardType.Action) {
        return handleActionCard(turnManager, player, card, targetCard, targetPlayer, payload, costPaid);
    } else {
        return handlePermanentCard(turnManager, player, card, targetCard, targetPlayer, entersExerted, costPaid);
    }
}

/** Does it enter play exerted? What lets the player play it from the discard may say so, and remember its name. */
function playsExerted(turnManager: TurnManager, card: CardInstance, options?: PlayOptions): boolean {
    const permission = options?.byEffect ? undefined : turnManager.abilitySystem.playFromDiscard(card);
    permission?.playedNames?.push(card.name);
    return !!(options?.exerted || permission?.entersExerted);
}

/** The action's text happens, and only then does it go into the discard: it can't count or choose itself. */
async function resolveActionCard(turnManager: TurnManager, card: CardInstance, player: PlayerState, target?: any, payload?: any) {
    try {
        await turnManager.abilitySystem.executeActionCard(card, player, target, payload);
    } finally {
        if (card.zone === ZoneType.Resolving) moveCardToZone(player, card, ZoneType.Discard);
    }
}

/**
 * Handle Action card: effects resolve, then it goes to the discard
 */
async function handleActionCard(
    turnManager: TurnManager,
    player: PlayerState,
    card: CardInstance,
    targetCard?: CardInstance,
    targetPlayer?: any,
    payload?: any,
    costPaid?: number
): Promise<boolean> {
    const logger = turnManager.logger;
    const abilitySystem = turnManager.abilitySystem;

    logger.action(player.name, `Played Action ${card.name}`, {
        card,
        cost: card.cost,
        target: targetCard,
        targetPlayer: targetPlayer?.name
    });

    // Execute Action Card Abilities
    await resolveActionCard(turnManager, card, player, targetCard || targetPlayer, payload);

    // Emit CARD_PLAYED event
    await abilitySystem.emitEvent(GameEvent.CARD_PLAYED, {
        card,
        player,
        targetCard: targetCard || targetPlayer,
        costPaid
    });

    if (targetCard) {
        await abilitySystem.emitEvent(GameEvent.CARD_CHOSEN, {
            player,
            card: targetCard,
            sourceCard: card
        });
    }

    // Recalculate effects to ensure changes (e.g. from Action effects) are applied
    turnManager.recalculateEffects();

    return true;
}

/** "This character enters play exerted": not "may enter" (Hamish, Hubert & Harris) or "opposing items enter" (Figaro). */
const exertsItselfOnEntry = (effect: any): boolean => effect.type === 'enters_play_exerted'
    && !effect.optional && (effect.target?.type ?? 'self') === 'self';

/**
 * Handle Permanent card (Character/Item/Location): Goes to play area
 */
async function handlePermanentCard(
    turnManager: TurnManager,
    player: PlayerState,
    card: CardInstance,
    targetCard?: CardInstance,
    targetPlayer?: any,
    exerted?: boolean,
    costPaid?: number
): Promise<boolean> {
    const logger = turnManager.logger;
    const game = turnManager.game;
    const abilitySystem = turnManager.abilitySystem;

    const entersExerted = exerted || card.parsedEffects?.some((e: any) => e.action === 'enters_play_exerted' || e.type === 'enters_play_exerted'
        || (e.effects?.some(exertsItselfOnEntry) && abilitySystem.isGateOpen(e, card)))
        || abilitySystem.isRestricted('enter_play_ready', card);

    // Check for Bodyguard - "may enter play exerted"
    const hasBodyguard = card.parsedEffects?.some((e: any) =>
        e.action === 'keyword_bodyguard' ||
        (e.keyword && e.keyword.toLowerCase() === 'bodyguard') ||
        (e.type === 'static' && e.effects?.some((ef: any) => ef.type === 'bodyguard'))
    );

    let bodyguardExerted = false;
    if (hasBodyguard && !entersExerted && turnManager.requestChoice) {
        const bodyguardRequest: ChoiceRequest = {
            id: `bodyguard_${card.instanceId}_${Date.now()}`,
            type: ChoiceType.YES_NO,
            playerId: player.id,
            prompt: `${card.fullName || card.name} has Bodyguard. Enter play exerted?`,
            options: [
                { id: 'yes', display: 'Yes, enter exerted', valid: true },
                { id: 'no', display: 'No, enter ready', valid: true }
            ],
            optional: true,
            source: {
                card: card,
                abilityName: 'Bodyguard',
                player: player as any
            },
            timestamp: Date.now()
        };

        try {
            const response = await turnManager.requestChoice(bodyguardRequest);
            bodyguardExerted = response.selectedIds?.includes('yes') && !response.declined;
            logger.debug(`[Bodyguard] Player chose: ${bodyguardExerted ? 'exerted' : 'ready'}`);
        } catch (e) {
            // This is not benign: the player never answered, yet the game still commits to
            // one of the two legal outcomes. Say which one we picked and why, at error level
            // — a rules outcome decided by a failed prompt must never be invisible.
            logger.error(
                `[Bodyguard] Choice request FAILED for ${card.name} — entering play READY ` +
                `without asking. The player did not make this choice.`,
                e
            );
        }
    }

    card.ready = !entersExerted && !bodyguardExerted;
    card.turnPlayed = game.state.turnCount;
    applyNextCardModifiers(turnManager, player, card);
    // It may have left play damaged, by way of a deck or an inkwell. "This character enters play with 1 damage."
    card.damage = abilitySystem?.damageOnEntry(card) ?? 0;

    // Register abilities
    if (abilitySystem) {
        abilitySystem.registerCard(card);
    }

    logger.action(player.name, `Played ${card.name}`, {
        card,
        cost: card.cost,
        ready: card.ready
    });

    // Recalculate effects
    turnManager.recalculateEffects();

    // Emit CARD_PLAYED event
    await abilitySystem.emitEvent(GameEvent.CARD_PLAYED, {
        card,
        player,
        targetCard: targetCard || targetPlayer,
        costPaid
    });

    // Emit CARD_ENTERS_PLAY — a permanent entering play. Distinct from CARD_PLAYED (which also
    // fires for actions/songs) and self-gated in the bus, so only the entering card's own
    // "may enter play exerted to…" trigger (Lord Macintosh, Lord Dingwall) can respond.
    await abilitySystem.emitEvent(GameEvent.CARD_ENTERS_PLAY, {
        card,
        sourceCard: card,
        player
    });

    if (targetCard) {
        await abilitySystem.emitEvent(GameEvent.CARD_CHOSEN, {
            player,
            card: targetCard,
            sourceCard: card
        });
    }

    // CRITICAL FIX: Recalculate effects to ensure on-play changes (e.g. Resist +2) are applied
    turnManager.recalculateEffects();

    return true;
}

/**
 * Resolve a target ID to a CardInstance
 */
async function resolveTarget(
    turnManager: TurnManager,
    targetId?: string
): Promise<CardInstance | undefined> {
    if (!targetId) return undefined;

    const game = turnManager.game;
    const allPlayers = Object.values(game.state.players);

    // Check Play
    for (const p of allPlayers) {
        const found = p.play.find(c => c.instanceId === targetId);
        if (found) return found;
    }

    // Check Discard
    for (const p of allPlayers) {
        const found = p.discard.find(c => c.instanceId === targetId);
        if (found) return found;
    }

    return undefined;
}
