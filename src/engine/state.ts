import {
    GameState,
    Player,
    CardInstance,
    ZoneType,
    Card,
    CostReduction,
    ContinuousEffect
} from './models';
import { cardsUnder, shiftedUnder, underArrays } from './cards-under';
import { parseToAbilityDefinition } from './ability-parser';
import { gameOf, MoveReason, recordMove, trackPlayer } from './conditions/turn-log';
// import { v4 as uuidv4 } from 'uuid';

// Simple ID generator if we don't want to add uuid dependency yet
const generateId = () => Math.random().toString(36).substring(2, 15);

/** The zone arrays a player holds, paired with the ZoneType each represents. */
const ZONE_KEYS: [ZoneType, 'deck' | 'hand' | 'play' | 'discard' | 'inkwell' | 'resolving'][] = [
    [ZoneType.Deck, 'deck'], [ZoneType.Hand, 'hand'], [ZoneType.Play, 'play'],
    [ZoneType.Discard, 'discard'], [ZoneType.Inkwell, 'inkwell'],
    [ZoneType.Resolving, 'resolving'],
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

/**
 * Up to `amount` top cards, in their existing bottom-to-top order. They stay in the deck until
 * something moves them: a card held outside every zone while a player chooses is lost if the
 * effect then doesn't place it.
 */
export function peekCardsFromTop(player: any, amount: number): CardInstance[] {
    return amount > 0 ? player.deck.slice(-amount) : [];
}

/** Take an existing card out of wherever it is, to be put under another card. */
export function takeCardToPutUnder(player: any, card: CardInstance): void {
    const stack = takeStack(card, detachCard(player, card).from, UNDER);
    card.zone = UNDER;
    for (const under of stack) relocate(player, under, ZoneType.Discard, 'push');
}

const isSame = (a: any, b: any) => (b.instanceId != null ? a.instanceId === b.instanceId : a === b);

/** The player whose zones a card belongs in: its owner, if we know the game they are in. */
function ownerOf(player: any, card: any): any {
    return gameOf(player)?.players[card.ownerId] ?? player;
}

/**
 * Remove a card from wherever it is, in either player's zones or under a card in play. Returns
 * whether it was found, and the zone it came from.
 */
function detachCard(player: any, card: CardInstance): { wasSomewhere: boolean; from: ZoneType } {
    let wasSomewhere = false;
    let from = card.zone; // already taken out of its array (e.g. off the top of the deck)
    for (const p of new Set<any>([player, ...Object.values(gameOf(player)?.players ?? {})])) {
        if (!p) continue;
        for (const [zone, key] of ZONE_KEYS) {
            const arr = p[key];
            if (!Array.isArray(arr)) continue;
            for (let i = arr.length - 1; i >= 0; i--) {
                if (!isSame(arr[i], card)) continue;
                arr.splice(i, 1);
                if (!wasSomewhere) from = zone;
                wasSomewhere = true;
            }
        }
        // Under-cards live on their host, not in a zone array, so a card returned from under one
        // would otherwise stay there as well as appearing in its new zone.
        for (const host of p.play || []) {
            for (const under of underArrays(host)) {
                for (let i = under.length - 1; i >= 0; i--) {
                    if (!isSame(under[i], card)) continue;
                    under.splice(i, 1);
                    wasSomewhere = true;
                }
            }
            for (const above of [host, ...shiftedUnder(host)]) {
                if (!above.meta?.shiftedUnder || !isSame(above.meta.shiftedUnder, card)) continue;
                above.meta.shiftedUnder = above.meta.shiftedUnder.meta?.shiftedUnder;
                from = UNDER;
                wasSomewhere = true;
                break;
            }
        }
    }
    return { wasSomewhere, from };
}

/** Where a card under another one is, as far as the turn log is concerned: in no zone. */
const UNDER = 'under_character' as ZoneType;

/** `card` stops being on top of, or under, anything and loses what it had in play. */
export function resetUnder(card: any): void {
    card.damage = 0;
    if (card.baseStrength !== undefined) card.strength = card.baseStrength;
    if (card.baseWillpower !== undefined) card.willpower = card.baseWillpower;
    if (card.baseLore !== undefined) card.lore = card.baseLore;
    forgetUnder(card);
}

function forgetUnder(card: any): void {
    delete card.cardsUnder;
    if (card.meta) {
        delete card.meta.cardsUnder;
        delete card.meta.shiftedUnder;
        delete card.meta.temporary;
    }
}

/**
 * A stack leaves play together: the cards under `card` go to the same zone it does. `card` keeps
 * a list of them, for abilities that ask what was under it, until it enters play again.
 */
function takeStack(card: any, from: ZoneType, to: ZoneType): any[] {
    if (from !== ZoneType.Play && to === ZoneType.Play) {
        delete card.locationId; // kept until now for "banished while here"
        forgetUnder(card);
    }
    if (from === UNDER) resetUnder(card);
    if (from !== ZoneType.Play || to === ZoneType.Play) return [];
    if (card.baseSubtypes) card.subtypes = card.baseSubtypes; // without what an effect gave it
    const stack: any[] = cardsUnder(card);
    if (stack.length) {
        // One list: the chain of characters it was shifted onto comes apart
        forgetUnder(card);
        card.meta = { ...card.meta, cardsUnder: stack };
    }
    for (const under of stack) {
        resetUnder(under);
        under.zone = UNDER;
        under.facedown = to === ZoneType.Inkwell;
        under.ready = to !== ZoneType.Inkwell || card.ready; // "into your inkwell facedown and exerted"
    }
    return stack;
}

/** The one place a card changes zone. `end` is the end of the array it is added to. */
function relocate(player: any, card: any, to: ZoneType, end: 'push' | 'unshift', reason?: MoveReason): boolean {
    const key = ZONE_KEYS.find(([z]) => z === to)?.[1];
    if (!key) throw new Error(`Unknown zone: ${to}`);
    const { wasSomewhere, from } = detachCard(player, card);
    const stack = takeStack(card, from, to);
    const owner = ownerOf(player, card);
    card.zone = to;
    (owner[key] ??= [])[end](card);
    recordMove(owner, card, from, to, reason);
    for (const under of stack) relocate(player, under, to, end);
    return wasSomewhere;
}

/** Place existing instances on top, preserving the cards' supplied bottom-to-top order. */
export function putCardsOnTop(player: any, ...cards: any[]): void {
    for (const card of cards) relocate(player, card, ZoneType.Deck, 'push');
}

/** Place existing instances on bottom, preserving the cards' supplied bottom-to-top order. */
export function putCardsOnBottom(player: any, ...cards: any[]): void {
    for (const card of [...cards].reverse()) relocate(player, card, ZoneType.Deck, 'unshift');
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
 * A card only ever goes to its OWNER's zones, whichever player is passed, and takes the cards
 * under it along when it leaves play.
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
    return relocate(player, card, toZone, 'push', reason);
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
    resolving: CardInstance[] = [];
    inkedThisTurn: boolean = false;
    additionalInks = 0; // granted for this turn
    additionalInksUsed = 0;
    /** Not set until the player gets their first. See effects/ink-drops.ts. */
    inkDrops?: number;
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
            case ZoneType.Resolving: return this.resolving;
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
