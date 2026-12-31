/**
 * Turn log — an append-only record of the events emitted this turn.
 *
 * Fed from two choke points:
 *  - AbilitySystemManager.emitEvent, before listeners run, so a trigger can see the event that
 *    caused it.
 *  - the zone movers in engine/state.ts (CARD_MOVED). Many paths discard, mill or banish without
 *    emitting an event, but every one of them moves the card.
 * Entries hold plain snapshots, not live cards: a character banished this turn must still read as
 * it was when it was banished. The log resets itself when the turn changes.
 */
import type { GameState, ZoneType } from '../models';
import { GameEvent } from '../abilities/events';

/** Log-only entry: a card changed zone (`from` / `to`). Never emitted to listeners. */
export const CARD_MOVED = 'card_moved';

/**
 * Why a card moved, where the zones alone are ambiguous. 'played': an action goes Hand → Discard
 * just like a discard does, and a permanent put into play was not played. */
export type MoveReason = 'played';

export interface TurnLogCard {
    instanceId: string;
    ownerId: string;
    name: string;
    fullName?: string;
    type: string;
    subtypes: string[];
    cost: number;
    damage: number;
}

export interface TurnLogEntry {
    event: string;
    playerId?: string;
    card?: TurnLogCard;
    sourceCard?: TurnLogCard;
    targetCard?: TurnLogCard;
    challenger?: TurnLogCard;
    amount?: number;
    /** The player whose effect did it, when that can differ from the card's owner. */
    byPlayerId?: string;
    from?: ZoneType;
    to?: ZoneType;
    reason?: MoveReason;
    wasShifted?: boolean;
    inChallenge?: boolean;
    singerIds?: string[];
}

export interface TurnLog {
    key: string;
    entries: TurnLogEntry[];
}

function snapshot(card: any): TurnLogCard | undefined {
    if (!card?.instanceId) return undefined;
    return {
        instanceId: card.instanceId,
        ownerId: card.ownerId,
        name: card.name,
        fullName: card.fullName,
        type: card.type,
        subtypes: [...(card.subtypes || [])],
        cost: card.cost ?? 0,
        damage: card.damage ?? 0,
    };
}

/** Zone movers only receive a player, so remember which game each player belongs to. */
const gameOfPlayer = new WeakMap<object, GameState>();

export function trackPlayer(player: object, state: GameState): void {
    gameOfPlayer.set(player, state);
}

export function gameOf(player: object): GameState | undefined {
    return gameOfPlayer.get(player);
}

/**
 * The log of the turn each event happened in, so that an ability checked late still sees its own turn.
 */
const logOfEvent = new WeakMap<object, TurnLog>();

function currentLog(state: GameState | undefined): TurnLog | undefined {
    if (!state) return undefined;
    const key = `${state.turnCount}:${state.turnPlayerId}`;
    if (state.turnLog?.key !== key) state.turnLog = { key, entries: [] };
    return state.turnLog;
}

export function recordTurnEvent(turnManager: any, event: string, context: any): void {
    const log = currentLog(turnManager?.game?.state);
    if (!log) return;
    if (context) logOfEvent.set(context, log);
    log.entries.push({
        event,
        playerId: context?.player?.id,
        card: snapshot(context?.card),
        sourceCard: snapshot(context?.sourceCard),
        targetCard: snapshot(context?.targetCard),
        challenger: snapshot(context?.challenger),
        amount: context?.amount ?? context?.amountHealed,
        byPlayerId: context?.byPlayerId,
        wasShifted: context?.wasShifted,
        inChallenge: context?.inChallenge,
    });
}

export function recordMove(player: any, card: any, from: ZoneType, to: ZoneType, reason?: MoveReason): void {
    if (from === to && !reason) return; // an action played from the discard ends up there again
    currentLog(gameOfPlayer.get(player))?.entries.push({
        event: CARD_MOVED, playerId: player.id, card: snapshot(card), from, to, reason,
    });
    moveListeners.get(gameOfPlayer.get(player)!)?.(player, card, from);
}

type MoveListener = (player: any, card: any, from: ZoneType) => void;
const moveListeners = new WeakMap<object, MoveListener>();

/** Tell the game's ability system about each card that changes zone. */
export function onCardMoved(state: GameState | undefined, listener: MoveListener): void {
    if (state) moveListeners.set(state, listener);
}

/** Log-only entry: a song is about to resolve, sung by `singerIds`. */
export const SONG_SUNG = 'song_sung';

/** CARD_SINGS_SONG is emitted after the song resolves, too late for the song's own "if a character sang this song". */
export function recordSingers(turnManager: any, song: any, singers: any[]): void {
    currentLog(turnManager?.game?.state)?.entries.push({
        event: SONG_SUNG, playerId: song.ownerId, card: snapshot(song), singerIds: singers.map(s => s.instanceId),
    });
}

/** Log-only entry: a player moved a character to a location at a cost, which a discount may have brought to 0. */
export const PAID_TO_MOVE = 'paid_to_move';

export function recordPaidMove(turnManager: any, character: any): void {
    currentLog(turnManager?.game?.state)?.entries.push({
        event: PAID_TO_MOVE, playerId: character.ownerId, card: snapshot(character),
    });
}

/** Who sang this song, the last time it was played this turn. Empty when it was paid for or played for free. */
export function singersOf(turnManager: any, song: any): string[] {
    const last = turnEntries(turnManager).filter(e => e.card?.instanceId === song?.instanceId
        && (e.event === SONG_SUNG || (e.event === CARD_MOVED && e.reason === 'played'))).pop();
    return last?.singerIds ?? [];
}

/** Log-only entry: `amount` ink drops were removed to play this card, which has just moved to where it goes. */
export const DROPS_REMOVED_TO_PLAY = 'drops_removed_to_play';

export function recordDropsToPlay(turnManager: any, card: any, amount: number): void {
    if (amount > 0) {
        currentLog(turnManager?.game?.state)?.entries.push({
            event: DROPS_REMOVED_TO_PLAY, playerId: card.ownerId, card: snapshot(card), amount,
        });
    }
}

/**
 * "If you removed an ink drop to play her / this action": how many, the last time this card was played this
 * turn. 0 if it was free or sung, and once it has moved again: that was another card, by the rules.
 */
export function dropsRemovedToPlay(turnManager: any, card: any, eventContext?: object): number {
    const last = turnEntries(turnManager, undefined, eventContext).filter(e => e.card?.instanceId === card?.instanceId
        && [DROPS_REMOVED_TO_PLAY, CARD_MOVED].includes(e.event)).pop();
    return last?.event === DROPS_REMOVED_TO_PLAY ? last.amount ?? 0 : 0;
}

/** Damage put on a card without going through TurnManager.applyDamage, which emits the event. */
export function recordDamage(turnManager: any, card: any, amount: number): void {
    if (amount > 0) {
        currentLog(turnManager?.game?.state)?.entries.push({
            event: GameEvent.CARD_DAMAGED, playerId: card.ownerId, card: snapshot(card), amount,
        });
    }
}

/** This turn's entries or, given a triggering event, those of the turn that event happened in. */
export function turnEntries(turnManager: any, event?: string, eventContext?: object): TurnLogEntry[] {
    const log = (eventContext && logOfEvent.get(eventContext)) ?? currentLog(turnManager?.game?.state);
    const entries = log?.entries ?? [];
    return event ? entries.filter(e => e.event === event) : entries;
}
