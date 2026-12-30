/**
 * Debug Game State Builder
 * 
 * Allows setting up any board state by card name for quick bug reproduction
 * and testing. Use this instead of creating minimal mocks.
 * 
 * Usage:
 *   const { game, turnManager, p1, p2 } = await createDebugGameState({
 *     player1: {
 *       hand: ['Mickey Mouse - Brave Little Tailor', 'Elsa - Spirit of Winter'],
 *       play: ['Stitch - Rock Star'],
 *       discard: ['Aladdin - Street Rat'],
 *       ink: 10
 *     },
 *     player2: {
 *       hand: ['Moana - Of Motunui'],
 *       play: ['Maui - Hero to All'],
 *       ink: 5
 *     }
 *   });
 */

import { SharedTestFixture } from '../test-fixtures';
import { GameStateManager } from '../../engine/state';
import { TurnManager } from '../../engine/actions';
import { Card, CardInstance } from '../../engine/models';
import { parseToAbilityDefinition } from '../../engine/ability-parser';

export interface PlayerDebugConfig {
    /** Card names to place in hand */
    hand?: string[];
    /** Card names to place in play area */
    play?: string[];
    /** Card names to place in discard pile */
    discard?: string[];
    /** Card names to place in deck (top to bottom) */
    deck?: string[];
    /** Number of ink available (creates mock inkwell cards) */
    ink?: number;
    /** Initial lore count */
    lore?: number;
    /** Cards in play that should be exerted (by name) */
    exerted?: string[];
    /** Cards in play with damage, format: { 'Card Name': damageAmount } */
    damaged?: Record<string, number>;
}

export interface DebugGameConfig {
    player1?: PlayerDebugConfig;
    player2?: PlayerDebugConfig;
    /** Which player's turn it is (1 or 2), defaults to 1 */
    activePlayer?: 1 | 2;
    /** Turn number, defaults to 1 */
    turnCount?: number;
}

export interface DebugGameResult {
    game: GameStateManager;
    turnManager: TurnManager;
    fixture: SharedTestFixture;
    p1Id: string;
    p2Id: string;
    /** Helper to get a card instance from player 1's play area by name */
    getP1Card: (name: string) => CardInstance | undefined;
    /** Helper to get a card instance from player 2's play area by name */
    getP2Card: (name: string) => CardInstance | undefined;
    /** Helper to find any card by name across all zones */
    findCard: (name: string) => CardInstance | undefined;
}

let instanceCounter = 0;

/**
 * Create a card instance from a Card definition
 */
function createCardInstance(
    card: Card,
    ownerId: string,
    zone: 'Hand' | 'Play' | 'Discard' | 'Deck',
    turnPlayed: number = 0
): CardInstance {
    instanceCounter++;

    // Parse abilities for the card
    const parsedEffects = parseToAbilityDefinition(card);

    return {
        ...card,
        instanceId: `debug-${instanceCounter}-${Date.now()}`,
        ownerId,
        zone,
        ready: true,
        damage: 0,
        turnPlayed,
        meta: {},
        parsedEffects: parsedEffects as any[]
    } as CardInstance;
}

/**
 * Create a debug game state with specified board configuration
 * 
 * This is the primary way to set up test scenarios. All cards are looked up
 * by name from allCards.json, so you can use either:
 * - Full name: "Mickey Mouse - Brave Little Tailor"
 * - Partial name: "Mickey Mouse" (will fuzzy match)
 * 
 * @example
 * ```typescript
 * const { game, turnManager, p1Id, p2Id } = await createDebugGameState({
 *   player1: {
 *     hand: ['Lady - Miss Park Avenue'],
 *     play: ['Stitch - Rock Star'],
 *     discard: ['Mickey Mouse - Brave Little Tailor'],
 *     ink: 10
 *   },
 *   player2: {
 *     play: ['Moana - Of Motunui'],
 *     exerted: ['Moana - Of Motunui'],
 *     ink: 5
 *   }
 * });
 * ```
 */
export async function createDebugGameState(config: DebugGameConfig = {}): Promise<DebugGameResult> {
    const fixture = await SharedTestFixture.getInstance();

    // Create clean game state
    const game = new GameStateManager();
    const turnManager = new TurnManager(game);
    const p1Id = game.addPlayer('Player 1');
    const p2Id = game.addPlayer('Player 2');

    // Set turn state
    game.state.turnPlayerId = config.activePlayer === 2 ? p2Id : p1Id;
    game.state.turnCount = config.turnCount ?? 1;

    // Helper to look up card by name
    const lookupCard = (name: string): Card => {
        const card = fixture.getCardByName(name);
        if (!card) {
            throw new Error(`Card not found: "${name}". Check spelling or try a different name.`);
        }
        return card;
    };

    // Setup player 1
    if (config.player1) {
        setupPlayer(game, p1Id, config.player1, lookupCard, game.state.turnCount);
    }

    // Setup player 2  
    if (config.player2) {
        setupPlayer(game, p2Id, config.player2, lookupCard, game.state.turnCount);
    }

    // Helper functions for easy card access
    const getP1Card = (name: string): CardInstance | undefined => {
        const player = game.getPlayer(p1Id);
        return player?.play.find(c =>
            c.name === name ||
            c.fullName === name ||
            c.name.toLowerCase().includes(name.toLowerCase())
        );
    };

    const getP2Card = (name: string): CardInstance | undefined => {
        const player = game.getPlayer(p2Id);
        return player?.play.find(c =>
            c.name === name ||
            c.fullName === name ||
            c.name.toLowerCase().includes(name.toLowerCase())
        );
    };

    const findCard = (name: string): CardInstance | undefined => {
        const p1 = game.getPlayer(p1Id);
        const p2 = game.getPlayer(p2Id);

        const searchZones = (player: any) => {
            for (const zone of ['hand', 'play', 'discard', 'deck']) {
                const cards = player[zone] as CardInstance[];
                const found = cards?.find(c =>
                    c.name === name ||
                    c.fullName === name ||
                    c.name.toLowerCase().includes(name.toLowerCase())
                );
                if (found) return found;
            }
            return undefined;
        };

        return searchZones(p1) || searchZones(p2);
    };

    return { game, turnManager, fixture, p1Id, p2Id, getP1Card, getP2Card, findCard };
}

function setupPlayer(
    game: GameStateManager,
    playerId: string,
    config: PlayerDebugConfig,
    lookupCard: (name: string) => Card,
    turnCount: number
): void {
    const player = game.getPlayer(playerId);
    if (!player) throw new Error(`Player ${playerId} not found`);

    // Setup ink
    if (config.ink !== undefined) {
        player.inkwell = [];
        for (let i = 0; i < config.ink; i++) {
            player.inkwell.push({
                instanceId: `ink-${playerId}-${i}`,
                id: -1,
                name: 'Ink',
                type: 'Item',
                cost: 0,
                ready: true  // CRITICAL: Must be ready to pay costs
            } as any);
        }
    }

    // Setup lore
    if (config.lore !== undefined) {
        player.lore = config.lore;
    }

    // Setup hand
    if (config.hand) {
        player.hand = config.hand.map(name => {
            const card = lookupCard(name);
            return createCardInstance(card, playerId, 'Hand', turnCount);
        });
    }

    // Setup play area
    if (config.play) {
        player.play = config.play.map(name => {
            const card = lookupCard(name);
            const instance = createCardInstance(card, playerId, 'Play', turnCount);
            instance.ready = true; // Default to ready
            return instance;
        });
    }

    // Apply exerted status
    if (config.exerted && player.play) {
        for (const name of config.exerted) {
            const card = player.play.find(c =>
                c.name === name ||
                c.fullName === name ||
                c.name.toLowerCase().includes(name.toLowerCase())
            );
            if (card) {
                card.ready = false;
            }
        }
    }

    // Apply damage
    if (config.damaged && player.play) {
        for (const [name, damage] of Object.entries(config.damaged)) {
            const card = player.play.find(c =>
                c.name === name ||
                c.fullName === name ||
                c.name.toLowerCase().includes(name.toLowerCase())
            );
            if (card) {
                card.damage = damage;
            }
        }
    }

    // Setup discard pile
    if (config.discard) {
        player.discard = config.discard.map(name => {
            const card = lookupCard(name);
            return createCardInstance(card, playerId, 'Discard', turnCount);
        });
    }

    // Setup deck
    if (config.deck) {
        player.deck = config.deck.map(name => {
            const card = lookupCard(name);
            return createCardInstance(card, playerId, 'Deck', turnCount);
        });
    }
}

/**
 * Quick helper to create a minimal debug game with just ink
 * for basic testing without specifying full board state
 */
export async function createQuickDebugGame(p1Ink: number = 10, p2Ink: number = 10): Promise<DebugGameResult> {
    return createDebugGameState({
        player1: { ink: p1Ink },
        player2: { ink: p2Ink }
    });
}

/**
 * Add a card to a player's hand by name
 */
export async function addCardToHand(
    result: DebugGameResult,
    playerId: string,
    cardName: string
): Promise<CardInstance> {
    const card = result.fixture.getCardByName(cardName);
    if (!card) throw new Error(`Card not found: ${cardName}`);

    const player = result.game.getPlayer(playerId);
    if (!player) throw new Error(`Player not found: ${playerId}`);

    const instance = createCardInstance(card, playerId, 'Hand', result.game.state.turnCount);
    player.hand.push(instance);
    return instance;
}

/**
 * Put a card into play for a player by name
 */
export async function putCardIntoPlay(
    result: DebugGameResult,
    playerId: string,
    cardName: string,
    options: { exerted?: boolean; damage?: number } = {}
): Promise<CardInstance> {
    const card = result.fixture.getCardByName(cardName);
    if (!card) throw new Error(`Card not found: ${cardName}`);

    const player = result.game.getPlayer(playerId);
    if (!player) throw new Error(`Player not found: ${playerId}`);

    const instance = createCardInstance(card, playerId, 'Play', result.game.state.turnCount);
    instance.ready = !options.exerted;
    instance.damage = options.damage ?? 0;
    player.play.push(instance);
    return instance;
}

/**
 * Add cards to a player's discard pile by name
 */
export async function addCardsToDiscard(
    result: DebugGameResult,
    playerId: string,
    cardNames: string[]
): Promise<CardInstance[]> {
    const player = result.game.getPlayer(playerId);
    if (!player) throw new Error(`Player not found: ${playerId}`);

    const instances: CardInstance[] = [];
    for (const name of cardNames) {
        const card = result.fixture.getCardByName(name);
        if (!card) throw new Error(`Card not found: ${name}`);

        const instance = createCardInstance(card, playerId, 'Discard', result.game.state.turnCount);
        player.discard.push(instance);
        instances.push(instance);
    }
    return instances;
}
