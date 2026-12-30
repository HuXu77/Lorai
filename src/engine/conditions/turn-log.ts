/**
 * Turn log — an append-only record of the events emitted this turn.
 *
 * Fed from the one place every event passes through (AbilitySystemManager.emitEvent), before
 * listeners run, so a trigger can see the event that caused it. Entries hold plain snapshots, not
 * live cards: a character banished this turn must still read as it was when it was banished.
 * The log resets itself when the turn changes.
 */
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
    amount?: number;
    wasShifted?: boolean;
    inChallenge?: boolean;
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

function currentLog(turnManager: any): TurnLog | undefined {
    const state = turnManager?.game?.state;
    if (!state) return undefined;
    const key = `${state.turnCount}:${state.turnPlayerId}`;
    if (state.turnLog?.key !== key) state.turnLog = { key, entries: [] };
    return state.turnLog;
}

export function recordTurnEvent(turnManager: any, event: string, context: any): void {
    currentLog(turnManager)?.entries.push({
        event,
        playerId: context?.player?.id,
        card: snapshot(context?.card),
        sourceCard: snapshot(context?.sourceCard),
        targetCard: snapshot(context?.targetCard),
        amount: context?.amount,
        wasShifted: context?.wasShifted,
        inChallenge: context?.inChallenge,
    });
}

export function turnEntries(turnManager: any, event?: string): TurnLogEntry[] {
    const entries = currentLog(turnManager)?.entries ?? [];
    return event ? entries.filter(e => e.event === event) : entries;
}
