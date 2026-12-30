import {
    GameState,
    Player,
    CardInstance,
    ZoneType,
    Card,
    CostReduction,
    ContinuousEffect
} from './models';
import { parseToAbilityDefinition } from './ability-parser';
import { MoveReason, recordMove, trackPlayer } from './conditions/turn-log';
// import { v4 as uuidv4 } from 'uuid';

// Simple ID generator if we don't want to add uuid dependency yet
const generateId = () => Math.random().toString(36).substring(2, 15);

/** The zone arrays a player holds, paired with the ZoneType each represents. */
const ZONE_KEYS: [ZoneType, 'deck' | 'hand' | 'play' | 'discard' | 'inkwell'][] = [
    [ZoneType.Deck, 'deck'], [ZoneType.Hand, 'hand'], [ZoneType.Play, 'play'],
    [ZoneType.Discard, 'discard'], [ZoneType.Inkwell, 'inkwell'],
];

/**
 * Deck ordering convention
 * ------------------------
 * Index 0 is the BOTTOM of the deck; the final array entry is the TOP.
 * Engine code must use the helpers below instead of choosing an array end itself.
 */
export function peekDeckTop(player: any): any {
    return player.deck[player.deck.length - 1];
}

export function peekDeckBottom(player: any): any {
    return player.deck[0];
}

export function takeCardFromTop(player: any): any {
    return player.deck.pop();
}

export function takeCardFromBottom(player: any): any {
    return player.deck.shift();
}

/** Remove up to `amount` top cards, returned in their existing bottom-to-top order. */
export function takeCardsFromTop(player: any, amount: number): CardInstance[] {
    if (amount <= 0) return [];
    return player.deck.splice(-Math.min(amount, player.deck.length));
}

/** Remove a card from wherever it is. Returns whether it was found, and the zone it came from. */
function detachCard(player: any, card: CardInstance): { wasSomewhere: boolean; from: ZoneType } {
    let wasSomewhere = false;
    let from = card.zone; // already taken out of its array (e.g. off the top of the deck)
    for (const [zone, key] of ZONE_KEYS) {
        const arr = player[key];
        if (!Array.isArray(arr)) continue;
        for (let i = arr.length - 1; i >= 0; i--) {
            const sameInstance = card.instanceId != null
                ? arr[i].instanceId === card.instanceId
                : arr[i] === card;
            if (sameInstance) {
                arr.splice(i, 1);
                if (!wasSomewhere) from = zone;
                wasSomewhere = true;
            }
        }
    }
    // Also detach from UNDER a host in play (Boost / "put a card under this character-or-location").
    // Under-cards live in `host.cardsUnder` (=== `host.meta.cardsUnder`), not a player zone, so
    // without this a card returned from under a host stayed dangling under it while also appearing
    // in its new zone (e.g. Graveyard of Christmas Future returning its stashed cards to hand).
    for (const host of (player.play || [])) {
        const under = host?.meta?.cardsUnder ?? host?.cardsUnder;
        if (!Array.isArray(under)) continue;
        for (let i = under.length - 1; i >= 0; i--) {
            const same = card.instanceId != null ? under[i].instanceId === card.instanceId : under[i] === card;
            if (same) {
                under.splice(i, 1); // cardsUnder and meta.cardsUnder are the same array reference
                wasSomewhere = true;
            }
        }
    }
    return { wasSomewhere, from };
}

/** Place existing instances on top, preserving the cards' supplied bottom-to-top order. */
export function putCardsOnTop(player: any, ...cards: any[]): void {
    for (const card of cards) {
        const { from } = detachCard(player, card);
        recordMove(player, card, from, ZoneType.Deck);
        card.zone = ZoneType.Deck;
        player.deck.push(card);
    }
}

/** Place existing instances on bottom, preserving the cards' supplied bottom-to-top order. */
export function putCardsOnBottom(player: any, ...cards: any[]): void {
    for (const card of cards) recordMove(player, card, detachCard(player, card).from, ZoneType.Deck);
    for (const card of cards) card.zone = ZoneType.Deck;
    player.deck.unshift(...cards);
}

/** Draw the top card without re-instantiating it or changing its instance ID. */
export function drawCard(player: any): CardInstance | undefined {
    const card = takeCardFromTop(player);
    if (card) moveCardToZone(player, card, ZoneType.Hand);
    return card;
}

/**
 * Move an EXISTING card to `toZone`, keeping array membership and `card.zone` in lockstep
 * (architecture-review §6). Removes the instance from EVERY zone array first (so a stale
 * duplicate can't linger), then adds it once to the target and sets `card.zone`.
 *
 * The §6 bug class is a card whose array and `card.zone` disagree — `banishCard` gated on the
 * stale `card.zone` and silently did nothing. Anything routed through here can't produce that.
 * It touches ONLY location; state resets (ready, damage) are the caller's business. Works on
 * any player-shaped object with the five zone arrays (not just `PlayerState`), so mocks and
 * real state alike stay consistent.
 *
 * Every move is recorded in the turn log; pass `reason` where the zones alone don't say what
 * happened (see MoveReason).
 *
 * @returns true if the card was found in some zone and moved; false if it was floating.
 */
export function moveCardToZone(player: any, card: CardInstance, toZone: ZoneType, reason?: MoveReason): boolean {
    const { wasSomewhere, from } = detachCard(player, card);
    card.zone = toZone;
    const targetKey = ZONE_KEYS.find(([z]) => z === toZone)?.[1];
    if (!targetKey) throw new Error(`Unknown zone: ${toZone}`);
    player[targetKey].push(card);
    recordMove(player, card, from, toZone, reason);
    return wasSomewhere;
}

export class PlayerState implements Player {
    id: string;
    name: string;
    lore: number = 0;
    loreGoal: number = 20;
    deck: CardInstance[] = [];
    hand: CardInstance[] = [];
    play: CardInstance[] = [];
    discard: CardInstance[] = [];
    inkwell: CardInstance[] = [];
    inkedThisTurn: boolean = false;
    costReductions: CostReduction[] = [];
    restrictions: ContinuousEffect[] = [];
    handRevealed: boolean = false;


    constructor(id: string, name: string) {
        this.id = id;
        this.name = name;
    }

    /**
     * Create a card instance and add it to a specific zone
     * 
     * Creates a new CardInstance from a Card definition, generates a unique instance ID,
     * parses abilities if not already parsed, and adds it to the specified zone.
     * 
     * **Note**: This method does NOT register the card with the AbilitySystemManager.
     * Registration happens in TurnManager.startGame() for initial cards and
     * TurnManager.playCard() for newly played cards.
     * \n     * @param card - The card definition to instantiate
     * @param zone - The zone to add the card to
     * @returns The created CardInstance
     */
    addCardToZone(card: Card, zone: ZoneType): CardInstance {
        const instance: CardInstance = {
            ...card,
            instanceId: generateId(),
            ownerId: this.id,
            zone: zone,
            ready: true,
            damage: 0,
            turnPlayed: 0,
            meta: {},
            baseStrength: card.strength,
            baseWillpower: card.willpower,
            baseLore: card.lore,
            baseCost: card.cost,
            baseKeywords: card.baseKeywords  // Explicitly copy baseKeywords!
        };

        // Parse abilities if not already parsed
        // Check for abilities array OR fullTextSections OR keywordAbilities
        // Cards like Flynn Rider have keywordAbilities and fullTextSections but no abilities array
        const hasAbilitiesArray = instance.abilities && instance.abilities.length > 0;
        const hasFullTextSections = (instance as any).fullTextSections && (instance as any).fullTextSections.length > 0;
        const hasKeywordAbilities = (instance as any).keywordAbilities && (instance as any).keywordAbilities.length > 0;

        if (!instance.parsedEffects && (hasAbilitiesArray || hasFullTextSections || hasKeywordAbilities)) {
            instance.parsedEffects = parseToAbilityDefinition(instance) as any[];
            console.log(`[CARD INSTANCE] ${instance.name}: parsed ${instance.parsedEffects.length} effects (abilities: ${instance.abilities?.length || 0}, fullTextSections: ${(instance as any).fullTextSections?.length || 0}, keywordAbilities: ${(instance as any).keywordAbilities?.length || 0})`);
        }

        // NOTE: Cannot register here - abilitySystem is on TurnManager, not accessible from PlayerState
        // Registration happens in TurnManager.startGame() for existing cards
        // and TurnManager.playCard() for newly played cards

        this.getZone(zone).push(instance);
        return instance;
    }

    getZone(zone: ZoneType): CardInstance[] {
        switch (zone) {
            case ZoneType.Deck: return this.deck;
            case ZoneType.Hand: return this.hand;
            case ZoneType.Play: return this.play;
            case ZoneType.Discard: return this.discard;
            case ZoneType.Inkwell: return this.inkwell;
            default: throw new Error(`Unknown zone: ${zone}`);
        }
    }

    /** Relocate an existing card to `toZone`. See {@link moveCardToZone}. */
    moveCard(card: CardInstance, toZone: ZoneType): boolean {
        return moveCardToZone(this, card, toZone);
    }
}

export class GameStateManager {
    state: GameState;

    constructor() {
        this.state = {
            players: {},
            turnPlayerId: '',
            phase: 'Beginning', // Start in Beginning phase to prevent premature actions
            turnCount: 1,
            activeEffects: [],
            bag: []
        };
    }

    /**
     * Add a player to the game
     * @param id - Player ID (used as name too if second param not provided)
     * @param name - Optional explicit name
     * @returns Player ID
     */
    addPlayer(id: string, name?: string): string {
        // If name is not provided, use id as the name too (test mode)
        // If name is provided, use separate id and name (production mode)
        const playerName = name || id;

        const player = new PlayerState(id, playerName);
        this.state.players[id] = player;
        trackPlayer(player, this.state);
        return id;
    }

    getActivePlayer(): PlayerState {
        return this.state.players[this.state.turnPlayerId] as PlayerState;
    }

    /**
     * Get players in turn order (active player first, then others)
     * Used for ability queue resolution (The Bag - Rule 8.7)
     */
    getTurnOrder(): PlayerState[] {
        const allPlayers = Object.values(this.state.players) as PlayerState[];
        const activePlayerId = this.state.turnPlayerId;
        const activePlayer = allPlayers.find(p => p.id === activePlayerId);
        const otherPlayers = allPlayers.filter(p => p.id !== activePlayerId);

        return activePlayer ? [activePlayer, ...otherPlayers] : allPlayers;
    }

    getPlayer(id: string): PlayerState {
        return this.state.players[id] as PlayerState;
    }

    // Deep copy for AI observation or undo/redo
    serialize(): string {
        return JSON.stringify(this.state);
    }

    static deserialize(json: string): GameStateManager {
        const manager = new GameStateManager();
        manager.state = JSON.parse(json);

        // Re-hydrate PlayerState objects
        Object.keys(manager.state.players).forEach(id => {
            const rawPlayer = manager.state.players[id];
            const player = new PlayerState(rawPlayer.id, rawPlayer.name);
            Object.assign(player, rawPlayer);
            manager.state.players[id] = player;
            trackPlayer(player, manager.state);
        });

        return manager;
    }

    clone(): GameStateManager {
        return GameStateManager.deserialize(this.serialize());
    }
}
