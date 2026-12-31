import { describeUnknownKeys, matchesFilter } from '../abilities/card-filter';
import { ZoneType } from '../models';
import { turnEntries } from './turn-log';
import type { GateContext } from './types';
import { gateOpen } from './index';

/**
 * Legacy conditions — one evaluator for the pre-gate formats (`ability.condition`,
 * `ability.conditions`, `ability.eventConditions`, `triggerFilter.condition`, and the static and
 * cost conditions their own evaluators don't handle). New clauses belong in a ConditionRule;
 * this file exists so the old formats stop having several evaluators that disagree.
 *
 * Unknown conditions fail CLOSED and are logged. `legacy-condition-guard.test.ts` walks every card
 * and fails when one uses a condition its evaluator doesn't know.
 */
export interface LegacyContext extends GateContext {
    /** The event the ability listens for. Event contexts don't reliably carry it themselves. */
    triggerEvent?: string;
    /** For static abilities: the card or player the effect would apply to, when the caller asks per target. */
    subject?: any;
}

type Evaluate = (condition: any, ctx: LegacyContext) => boolean;

const isCharacter = (card: any) => String(card?.type ?? '').toLowerCase() === 'character';
const isExerted = (card: any) => card?.ready === false;
const isSame = (a: any, b: any) =>
    !!a && !!b && (a === b || (a.instanceId !== undefined && a.instanceId === b.instanceId));

const stateOf = (ctx: LegacyContext) => ctx.turnManager?.game?.state;
const inPlay = (ctx: LegacyContext): any[] => ctx.player?.play ?? [];
const opponents = (ctx: LegacyContext): any[] =>
    Object.values<any>(stateOf(ctx)?.players ?? {}).filter(p => p.id !== ctx.player?.id);
const matches = (card: any, filter: any, ctx: LegacyContext) =>
    matchesFilter(card, filter, { player: ctx.player, card: ctx.card }, ctx.turnManager?.logger);

/** This location's characters. Only their own player can move characters to a location. */
const charactersHere = (ctx: LegacyContext) =>
    inPlay(ctx).filter(c => isCharacter(c) && !!c.locationId && c.locationId === ctx.card?.instanceId);

function compare(actual: number, operator: string | undefined, wanted: number): boolean {
    switch (operator) {
        case 'eq': case 'equal': case '=': case '==': return actual === wanted;
        case 'lte': case 'less_or_equal': case '<=': return actual <= wanted;
        case 'lt': case 'less_than': case '<': return actual < wanted;
        case 'gt': case 'greater_than': case '>': return actual > wanted;
        default: return actual >= wanted;
    }
}

/**
 * Distinct cards of this player that entered a zone this turn. Neither source is complete alone:
 * zoneChanges misses banishes, played actions and the normal ink action; the turn log misses mills
 * and cards put into the inkwell by effects.
 */
function cardsMovedThisTurn(ctx: LegacyContext, zone: string, logged: (entry: any) => boolean): number {
    const state = stateOf(ctx);
    const ids = new Set<string>();
    for (const change of state?.turnHistory?.zoneChanges ?? []) {
        if (change.turnNumber === state.turnCount && change.playerId === ctx.player?.id
            && String(change.toZone).toLowerCase() === zone) ids.add(change.cardId);
    }
    for (const entry of turnEntries(ctx.turnManager)) {
        if (entry.card?.ownerId === ctx.player?.id && logged(entry)) ids.add(entry.card!.instanceId);
    }
    return ids.size;
}

const cardsInkedThisTurn = (ctx: LegacyContext) =>
    cardsMovedThisTurn(ctx, 'inkwell', e => e.event === 'card_inked');
const cardsDiscardedThisTurn = (ctx: LegacyContext) =>
    cardsMovedThisTurn(ctx, 'discard', e => e.event === 'card_banished' || e.event === 'card_discarded'
        || (e.event === 'card_played' && e.card?.type === 'Action'));
const songPlayedThisTurn = (ctx: LegacyContext) =>
    turnEntries(ctx.turnManager, 'card_played').some(e =>
        e.playerId === ctx.player?.id && !!e.card?.subtypes.includes('Song'));
const challengedThisTurn = (ctx: LegacyContext) =>
    turnEntries(ctx.turnManager, 'card_challenges').some(e => e.playerId === ctx.player?.id);

/** "Whenever one of your other characters is banished": the condition describes the event's own card. */
const eventCharacterMatches = (condition: any, ctx: LegacyContext) =>
    isCharacter(ctx.eventContext?.card) && matches(ctx.eventContext.card, condition.filter, ctx);

/** `event_occurred` conditions that restate the trigger, mapped to the trigger they restate. */
const RESTATED_TRIGGERS: Record<string, string> = {
    character_banished: 'card_banished',
    character_banished_in_challenge: 'character_banished_in_challenge',
};

/** `event_occurred` conditions about something earlier this turn. */
const EVENTS_THIS_TURN: Record<string, Evaluate> = {
    character_challenged: (_c, ctx) => challengedThisTurn(ctx),
    no_character_challenged_this_turn: (_c, ctx) => !challengedThisTurn(ctx),
    played_another_character_this_turn: (_c, ctx) =>
        turnEntries(ctx.turnManager, 'card_played').some(e =>
            e.playerId === ctx.player?.id && e.card?.type === 'Character'
            && e.card.instanceId !== ctx.card?.instanceId),
};

const yourTurn: Evaluate = (_c, ctx) => !!ctx.player && stateOf(ctx)?.turnPlayerId === ctx.player.id;
const opponentsTurn: Evaluate = (_c, ctx) =>
    !!ctx.player && !!stateOf(ctx) && stateOf(ctx).turnPlayerId !== ctx.player.id;
const handEmpty: Evaluate = (_c, ctx) => ctx.player?.hand?.length === 0;

const presence: Evaluate = (condition, ctx) => {
    if (!condition.filter) return false;
    const { characterAtLocation, exerted, ...filter } = condition.filter;
    return (characterAtLocation ? charactersHere(ctx) : inPlay(ctx)).filter(c =>
        (!exerted || isExerted(c)) && matches(c, filter, ctx)).length >= (condition.amount ?? 1);
};

const characterHere: Evaluate = (condition, ctx) => {
    const { subtype, subtypes, status, count, comparison } = condition;
    const found = charactersHere(ctx).filter(c => matches(c, { subtype, subtypes }, ctx)
        && (status !== 'damaged' || (c.damage ?? 0) > 0)
        && (status !== 'exerted' || isExerted(c)));
    return compare(found.length, comparison, count ?? 1);
};

const exertedCharacterHere: Evaluate = (_c, ctx) => charactersHere(ctx).some(isExerted);

/**
 * On a location, "here" is that location; on anything else, the card is at any location. The card is
 * the one the static effect would apply to, or else the triggering event's.
 */
const atLocation: Evaluate = (_c, ctx) => {
    const who = ctx.subject ?? ctx.eventContext?.card;
    if (ctx.card?.type === 'Location') {
        return !!who?.locationId && who.locationId === ctx.card.instanceId;
    }
    return !!(who ?? ctx.card)?.locationId;
};

const exertedSelf: Evaluate = (_c, ctx) => isExerted(ctx.card);

const RULES: Record<string, Evaluate> = {
    // Not legacy: registry conditions governing one effect of an ability (see partial.ts).
    gate: (condition, ctx) => condition.gate?.length > 0 && gateOpen(condition.gate, ctx),

    // Combinators
    and: (condition, ctx) => condition.conditions.every((c: any) => evaluateLegacyCondition(c, ctx)),
    // "Unless …": holds, so the restriction applies, while the clause inside does not.
    unless_gate: (condition, ctx) => !gateOpen(condition.gate, ctx),
    unless_presence: (condition, ctx) => !presence(condition, ctx),
    unless_have_card: (condition, ctx) => !presence(condition, ctx),
    unless_location: (_c, ctx) => !ctx.card?.locationId,
    // Peter Pan - Never Land Prankster: asked about each opposing player separately.
    unless_opponent_challenged_this_turn: (_c, ctx) => !turnEntries(ctx.turnManager, 'card_challenged')
        .some(e => e.challenger?.ownerId === ctx.subject?.id),

    // Whose turn
    during_your_turn: yourTurn,
    my_turn: yourTurn,
    opponent_turn: opponentsTurn,
    opponents_turn: opponentsTurn,
    during_opponents_turns: opponentsTurn,
    during_opponents_turn: opponentsTurn,

    // The triggering event
    is_self: (_c, { card, eventContext }) => {
        // "Whenever you move a character HERE": the location is the destination, not the mover.
        const subject = card?.type === 'Location' && eventContext?.destinationLocation
            ? eventContext.destinationLocation : eventContext?.card;
        return isSame(subject, card);
    },
    is_self_or_has_subtype: (condition, ctx) => {
        const played = ctx.eventContext?.card;
        return isSame(played, ctx.card)
            || (isCharacter(played) && matches(played, { mine: true, subtype: condition.subtype }, ctx));
    },
    // Challenger +N: performChallenge adds the bonus itself, so outside it the buff is simply off.
    while_challenging: () => false,
    in_challenge: (_c, ctx) => ctx.eventContext?.inChallenge === true,
    played_via_shift: (_c, ctx) => ctx.eventContext?.wasShifted === true,
    while_here: atLocation,
    at_location: atLocation,
    character_with_keyword_banished: (condition, ctx) =>
        eventCharacterMatches({ filter: { mine: true, keyword: condition.keyword } }, ctx),
    // Belle - Snowfield Strategist: "one of your characters" parses to the subtype 'character'.
    target_has_subtype: (condition, ctx) => String(condition.subtype).toLowerCase() === 'character'
        ? eventCharacterMatches({ filter: { mine: true } }, ctx)
        : matches(ctx.eventContext?.targetCard, { subtype: condition.subtype }, ctx),
    event_occurred: (condition, ctx) =>
        ctx.triggerEvent !== undefined && RESTATED_TRIGGERS[condition.event] === ctx.triggerEvent
            ? eventCharacterMatches(condition, ctx)
            : EVENTS_THIS_TURN[condition.event]?.(condition, ctx) ?? false,

    // This turn
    card_put_under_this_turn: (_c, ctx) =>
        turnEntries(ctx.turnManager, 'card_put_under').some(e => e.card?.instanceId === ctx.card?.instanceId),
    no_ink_this_turn: (_c, ctx) => cardsInkedThisTurn(ctx) === 0,
    second_card_inkwell_this_turn: (_c, ctx) => cardsInkedThisTurn(ctx) === 2,
    played_song_this_turn: (_c, ctx) => songPlayedThisTurn(ctx),
    not_played_song_this_turn: (_c, ctx) => !songPlayedThisTurn(ctx),
    drawn_cards_count_check: (condition, ctx) => {
        const drawer = ctx.eventContext?.player?.id;
        return !!drawer && turnEntries(ctx.turnManager, 'card_drawn')
            .filter(e => e.playerId === drawer).length === condition.count;
    },

    // This card
    self_exerted: exertedSelf,
    while_self_exerted: exertedSelf,
    while_exerted: exertedSelf,
    self_status: (condition, ctx) => isExerted(ctx.card) === (condition.status === 'exerted'),
    has_no_damage: (_c, ctx) => (ctx.card?.damage ?? 0) === 0,
    has_card_under: (_c, ctx) => (ctx.card?.meta?.cardsUnder ?? ctx.card?.cardsUnder ?? []).length > 0,
    self_has_damage: (_c, ctx) => (ctx.card?.damage ?? 0) > 0,
    self_stat_check: (condition, ctx) =>
        compare(ctx.card?.[condition.stat] ?? 0, condition.operator, condition.value),
    in_discard: (_c, ctx) => ctx.card?.zone === ZoneType.Discard,
    at_any_location: (_c, ctx) => !!ctx.card?.locationId,

    // Characters at this location
    control_character_at_location: characterHere,
    character_at_location: characterHere,
    has_character_here: characterHere,
    location_has_character: characterHere,
    characters_at_location: characterHere,
    while_here_exerted: exertedCharacterHere,
    has_exerted_character_at_this_location: exertedCharacterHere,

    // Your board, hand and discard
    presence,
    has_character: presence,
    have_character_in_play: presence,
    has_other_exerted_character: (_c, ctx) =>
        inPlay(ctx).some(c => isCharacter(c) && isExerted(c) && !isSame(c, ctx.card)),
    min_other_characters: (condition, ctx) =>
        inPlay(ctx).filter(c => isCharacter(c) && !isSame(c, ctx.card)).length >= (condition.amount ?? 2),
    has_character_with_stat: (condition, ctx) => inPlay(ctx).some(c =>
        isCharacter(c) && compare(c[condition.stat] ?? 0, condition.operator, condition.amount)),
    count_check: (condition, ctx) => {
        const { event, atLocation: here, ...filter } = condition.filter ?? {};
        const count = event ? cardsDiscardedThisTurn(ctx)
            : (here ? charactersHere(ctx) : inPlay(ctx)).filter(c => matches(c, filter, ctx)).length;
        return compare(count, condition.operator, condition.amount);
    },
    // "3 or more items" / "2 or more other Toy characters" / subtype 'other' = any other character
    card_count_in_play: (condition, ctx) => {
        const type = condition.cardType ? String(condition.cardType).replace(/s$/, '') : 'character';
        const subtype = condition.subtype === 'other' ? undefined : condition.subtype;
        const count = inPlay(ctx).filter(c => matches(c, { type, subtype, other: condition.other }, ctx)).length;
        return compare(count, condition.operator, condition.amount);
    },
    control_card: (condition, ctx) => inPlay(ctx).some(c => matches(c, { type: condition.cardType }, ctx)),
    items_in_play: (condition, ctx) =>
        inPlay(ctx).filter(c => c.type === 'Item').length >= condition.threshold,
    hand_empty: handEmpty,
    empty_hand: handEmpty,
    hand_size: (condition, ctx) =>
        !!ctx.player?.hand && ctx.player.hand.length >= (condition.min ?? condition.amount),
    while_hand_size: (condition, ctx) =>
        !!ctx.player?.hand && compare(ctx.player.hand.length, condition.operator, condition.amount),
    ink_count: (condition, ctx) =>
        !!ctx.player?.inkwell && compare(ctx.player.inkwell.length, condition.comparison, condition.amount),
    card_in_discard: (condition, ctx) =>
        (ctx.player?.discard ?? []).some((c: any) => matches(c, { name: condition.name }, ctx)),

    // Opponents
    opponent_has_more_cards: (_c, ctx) => opponents(ctx).some(p => p.hand.length > ctx.player.hand.length),
    opponent_has_more_ink: (_c, ctx) => opponents(ctx).some(p => p.inkwell.length > ctx.player.inkwell.length),
    opposing_character_has_damage: (_c, ctx) =>
        opponents(ctx).some(p => p.play.some((c: any) => isCharacter(c) && (c.damage ?? 0) > 0)),
    opposing_character_damaged_this_turn: (_c, ctx) => gateOpen([{
        type: 'gate_took_damage', subject: { noun: { type: 'Character' }, owner: 'opponent', min: 1 },
    }], ctx),
    // Genie - Towering Phantasm: "if each Illumineer has an exerted character in play"
    each_opponent_has: (condition, ctx) => {
        const { status, zone: _zone, ...filter } = condition.filter ?? {};
        const all = opponents(ctx);
        return all.length > 0 && all.every(p => p.play.some((c: any) =>
            (status !== 'exerted' || isExerted(c)) && matches(c, filter, ctx)));
    },
};

/** Conditions whose type is known but which carry a sub-form nothing evaluates. */
const SUPPORTED_FORM: Record<string, (condition: any) => boolean> = {
    event_occurred: c => c.event in RESTATED_TRIGGERS || c.event in EVENTS_THIS_TURN,
    count_check: c => !c.filter?.event || c.filter.event === 'cards_put_into_discard_this_turn',
    and: c => c.conditions.every((inner: any) => knowsLegacyCondition(inner, false, true)),
    hand_size: c => typeof (c.min ?? c.amount) === 'number',
};

const normalise = (condition: any) => typeof condition === 'string' ? { type: condition } : condition;

/** "Whenever one of your characters quests" parses to a bare filter, `{ mine: true }`. */
const isBareFilter = (condition: any) =>
    condition?.type === undefined && !!condition && Object.keys(condition).length > 0
    && describeUnknownKeys(condition).length === 0;

/** Conditions about the triggering event's card, which static abilities and costs don't have. */
const NEEDS_EVENT = new Set(['is_self', 'is_self_or_has_subtype', 'in_challenge', 'played_via_shift',
    'while_here', 'at_location', 'character_with_keyword_banished', 'target_has_subtype', 'drawn_cards_count_check']);

/** Conditions about the card or player a static effect applies to, for callers that say who that is. */
const NEEDS_SUBJECT = new Set(['while_here', 'at_location']);

export function knowsLegacyCondition(raw: any, hasEvent = true, hasSubject = false): boolean {
    const condition = normalise(raw);
    if (isBareFilter(condition)) return hasEvent;
    if (!hasEvent && !(hasSubject && NEEDS_SUBJECT.has(condition?.type)) && (NEEDS_EVENT.has(condition?.type) || condition?.event in RESTATED_TRIGGERS)) return false;
    return Object.prototype.hasOwnProperty.call(RULES, condition?.type)
        && (SUPPORTED_FORM[condition.type]?.(condition) ?? true);
}

const reported = new Set<string>();

export function evaluateLegacyCondition(raw: any, ctx: LegacyContext): boolean {
    const condition = normalise(raw);
    if (!knowsLegacyCondition(condition, !!ctx.eventContext, !!ctx.subject)) {
        const shape = JSON.stringify(condition);
        const card = ctx.card?.fullName || ctx.card?.name || 'unknown card';
        // Continuous effects ask on every recalculation; say it once per card and condition.
        if (!reported.has(card + shape)) {
            reported.add(card + shape);
            console.error(`[LegacyCondition] Nothing evaluates ${shape} on "${card}" — treating it as not met.`);
        }
        return false;
    }
    return isBareFilter(condition)
        ? eventCharacterMatches({ filter: condition }, ctx)
        : RULES[condition.type](condition, ctx) !== !!condition.negate; // `negate`: "unless …"
}

/** Do all of an ability's legacy conditions hold? */
export function legacyConditionsHold(ability: any, ctx: LegacyContext): boolean {
    return [ability.eventConditions, ability.condition, ability.conditions]
        .flat()
        .filter(Boolean)
        .every(condition => evaluateLegacyCondition(condition, ctx));
}
