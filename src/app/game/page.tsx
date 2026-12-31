'use client'

import { useState, useEffect, useRef, Suspense, useMemo, useCallback } from 'react'
import { useSearchParams } from 'next/navigation'
import Card from '../../components/Card'
import PlayerHand from '../../components/PlayerHand'
import PlayArea from '../../components/PlayArea'
import { GameStatePanel } from '../../components/GameStatePanel'
import InkPile from '../../components/InkPile'
import DiscardPile from '../../components/DiscardPile'
import DiscardPileModal from '../../components/DiscardPileModal'
import PlayerChoiceHandler from '../../components/PlayerChoiceHandler'
import { alternativeCost } from '../../engine/game-actions/alternative-cost';
import { shiftOptions } from '../../engine/turn-manager/card-play-helpers';
import { abilityProblem } from '../../engine/game-actions/use-ability';
    import GameLog from '../../components/GameLog'
import TurnFlow from '../../components/TurnFlow'
import DeckImportModal from '../../components/DeckImportModal'
import { MulliganModal } from '../../components/MulliganModal'
import CardActionMenu from '../../components/CardActionMenu'
import PlayAreaActionMenu from '../../components/PlayAreaActionMenu'
import GameZone from '../../components/GameZone'
import LocationsZone from '../../components/LocationsZone'
import ActiveEffectsPanel from '../../components/ActiveEffectsPanel'
import { AnimationDemo, LoreGainEffect, StatChangeEffect, DrawAnimation, ChallengeEffect, InkEffect } from '../../components/animations'
import VictoryOverlay from '../../components/VictoryOverlay'
import { DebugPanel } from '../../components/DebugPanel'
import GameHeader from '../../components/GameHeader'
import GameSidebar from '../../components/GameSidebar'
import './game-layout.css'
import { CardInstance, ZoneType, ChoiceRequest, ChoiceResponse, ChoiceType, GameState } from '../../engine/models'
import { LogEntry, LogCategory } from '../../types/log'
import { TurnPhase } from '../../types/turn'
import { TurnManager, Phase, ActionType } from '../../engine/actions'
import { parseToAbilityDefinition } from '../../engine/ability-parser'
import { GameStateManager } from '../../engine/state'
import { HumanController } from '../../controllers/HumanController'
import { SimpleBot } from '../../controllers/SimpleBot'
import { HeuristicBot } from '../../ai/heuristic-bot'
import { playBotTurn } from '../../ai/bot-turn'
import { starterDeck1 as deck1Data, starterDeck2 as deck2Data } from '../../decks/starter-decks'

// Import card definitions
const allCards = require('../../../allCards.json');

// Mock data for testing the UI - using real card data for images
const mockCard: CardInstance = {
    instanceId: '1',
    id: 23,
    number: 23,
    setCode: '1',
    fullName: 'Stitch - Rock Star',
    name: 'Stitch',
    version: 'Rock Star',
    cost: 6,
    type: 'Character',
    color: 'Amber',
    inkwell: true,
    subtypes: ['Floodborn', 'Hero', 'Alien'],
    strength: 3,
    willpower: 5,
    lore: 3,
    damage: 0,
    ready: true,
    ownerId: 'player1',
    zone: 'Play',
    turnPlayed: 0,
    meta: {},
    abilities: [{
        type: 'triggered',
        fullText: 'ADORING FANS Whenever you play a character with cost 2 or less, you may exert them to draw a card.',
        effect: 'draw',
        name: 'ADORING FANS'
    }]
} as CardInstance

const mockHand: CardInstance[] = [
    { ...mockCard, instanceId: '2', id: 3, number: 3, setCode: '1', name: 'Cinderella', fullName: 'Cinderella - Gentle and Kind', cost: 4, lore: 2 },
    { ...mockCard, instanceId: '3', id: 88, number: 88, setCode: '1', name: 'Mickey Mouse', fullName: 'Mickey Mouse - Brave Little Tailor', cost: 5, lore: 3 },
    { ...mockCard, instanceId: '4', id: 116, number: 116, setCode: '1', name: 'Moana', fullName: 'Moana - Of Motunui', cost: 5, lore: 2 },
    { ...mockCard, instanceId: '5', id: 2, number: 2, setCode: '1', name: 'Ariel', fullName: 'Ariel - Spectacular Singer', cost: 3, strength: 2, willpower: 3, lore: 1 },
] as CardInstance[]

const mockInk: CardInstance[] = [
    { ...mockCard, instanceId: 'ink1', zone: ZoneType.Inkwell },
    { ...mockCard, instanceId: 'ink2', zone: ZoneType.Inkwell },
    { ...mockCard, instanceId: 'ink3', zone: ZoneType.Inkwell },
]

// Mock discard piles
const mockPlayerDiscard: CardInstance[] = [
    { ...mockCard, instanceId: 'discard1', id: 45, number: 45, setCode: '1', name: 'Elsa', fullName: 'Elsa - Ice Surfer', zone: ZoneType.Discard },
    { ...mockCard, instanceId: 'discard2', id: 72, number: 72, setCode: '1', name: 'Jasmine', fullName: 'Jasmine - Queen of Agrabah', zone: ZoneType.Discard },
    { ...mockCard, instanceId: 'discard3', id: 101, number: 101, setCode: '1', name: 'Maleficent', fullName: 'Maleficent - Monstrous Dragon', zone: ZoneType.Discard },
    { ...mockCard, instanceId: 'discard4', id: 36, number: 36, setCode: '1', name: 'Donald Duck', fullName: 'Donald Duck - Boisterous Fowl', zone: ZoneType.Discard },
]

const mockOpponentDiscard: CardInstance[] = [
    { ...mockCard, instanceId: 'opp-discard1', id: 15, number: 15, setCode: '1', name: 'Belle', fullName: 'Belle - Strange but Special', zone: ZoneType.Discard },
    { ...mockCard, instanceId: 'opp-discard2', id: 89, number: 89, setCode: '1', name: 'Aladdin', fullName: 'Aladdin - Heroic Outlaw', zone: ZoneType.Discard },
]

// Mock zones - empty by default to demonstrate conditional rendering
const mockPlayerLocations: CardInstance[] = []
const mockPlayerItems: CardInstance[] = []
const mockOpponentLocations: CardInstance[] = []
const mockOpponentItems: CardInstance[] = []

// Inner component that uses useSearchParams (must be wrapped in Suspense)
function GamePageInner() {
    // Parse URL parameters for test mode
    const searchParams = useSearchParams()
    // Parse startingHand parameter for testing specific card scenarios
    // Format: comma-separated card full names (e.g., startingHand=Lady - Elegant Spaniel,Tramp - Enterprising Dog)
    const startingHandParam = searchParams.get('startingHand')

    const isTestMode = searchParams.get('test') === 'true' || !!startingHandParam
    const autoMulligan = searchParams.get('autoMulligan') === 'true' || !!startingHandParam
    const isDebugMode = searchParams.get('debug') === 'true'
    const forcedStartingHand = startingHandParam
        ? startingHandParam.split(',').map(s => s.trim())
        : []

    const [selectedCard, setSelectedCard] = useState<CardInstance | null>(null)
    // Backend will control this via GameState - this is just for testing
    const [opponentHandRevealed, setOpponentHandRevealed] = useState(false)
    const [playerDiscardModalOpen, setPlayerDiscardModalOpen] = useState(false)
    const [opponentDiscardModalOpen, setOpponentDiscardModalOpen] = useState(false)
    const [currentChoice, setCurrentChoice] = useState<ChoiceRequest | null>(null)
    const [logEntries, setLogEntries] = useState<LogEntry[]>([])
    const [logOpen, setLogOpen] = useState(false)
    const [currentTurn, setCurrentTurn] = useState(1)
    const [currentPhase, setCurrentPhase] = useState<TurnPhase>(TurnPhase.MAIN)
    const [activePlayer, setActivePlayer] = useState<'player' | 'opponent'>('player')
    const [availableInk, setAvailableInk] = useState(isTestMode ? 50 : 0)

    // Engine state
    const [gameEngine, setGameEngine] = useState<{
        turnManager: TurnManager;
        stateManager: GameStateManager;
        humanController: HumanController;
        botController: HeuristicBot;
    } | null>(null)
    const [engineState, setEngineState] = useState<GameState | null>(null)
    const [gameInitialized, setGameInitialized] = useState(false)
    const gameInitializedRef = useRef(false) // Synchronous guard for race condition
    // In test mode, don't show deck import modal - we'll auto-load default decks
    const [deckImportModalOpen, setDeckImportModalOpen] = useState(!isTestMode && !isDebugMode)
    const [mulliganOpen, setMulliganOpen] = useState(false)
    const [actionMenuCard, setActionMenuCard] = useState<CardInstance | null>(null)
    const [showAnimationDemo, setShowAnimationDemo] = useState(false)
    const [victoryDismissed, setVictoryDismissed] = useState(false)
    const botIsActingRef = useRef(false) // Prevent duplicate bot actions
    const [playAreaMenuCard, setPlayAreaMenuCard] = useState<CardInstance | null>(null) // For quest/challenge menu
    const [playAreaMenuCardPosition, setPlayAreaMenuCardPosition] = useState<{ x: number; y: number }>({ x: 0, y: 0 }) // Track card position for animations
    const [loreAnimation, setLoreAnimation] = useState<{ show: boolean; amount: number; position: { x: number; y: number }; key: number }>({ show: false, amount: 0, position: { x: 0, y: 0 }, key: 0 })
    const [statAnimation, setStatAnimation] = useState<{ show: boolean; amount: number; statType: 'strength' | 'willpower' | 'lore'; position: { x: number; y: number } }>({ show: false, amount: 0, statType: 'strength', position: { x: 0, y: 0 } })
    const [challengeAnimation, setChallengeAnimation] = useState<{ show: boolean; attackerPos: { x: number; y: number }; defenderPos: { x: number; y: number }; attackerDamage: number; defenderDamage: number }>({ show: false, attackerPos: { x: 0, y: 0 }, defenderPos: { x: 0, y: 0 }, attackerDamage: 0, defenderDamage: 0 })
    const [inkAnimation, setInkAnimation] = useState<{ show: boolean; cardName: string; playerName: string; position: { x: number; y: number } }>({ show: false, cardName: '', playerName: '', position: { x: 0, y: 0 } })

    // Draw animation state
    const [drawAnim, setDrawAnim] = useState<{ active: boolean; from?: DOMRect; to?: DOMRect }>({ active: false });
    const lastHandSize = useRef<number>(0);
    const deckRef = useRef<HTMLDivElement>(null);
    const handRef = useRef<HTMLDivElement>(null);



    // Log buffering to reduce re-renders
    const logBufferRef = useRef<LogEntry[]>([]);
    const flushLogTimeoutRef = useRef<any>(null);

    // Add log entry helper (buffered)
    const addLogEntry = (entry: Omit<LogEntry, 'id' | 'timestamp'>) => {
        const newEntry = {
            ...entry,
            id: `log-${Date.now()}-${Math.random()}`,
            timestamp: Date.now()
        };

        // Add to buffer (newest first)
        logBufferRef.current = [newEntry, ...logBufferRef.current];

        // Schedule flush if not already scheduled
        if (!flushLogTimeoutRef.current) {
            flushLogTimeoutRef.current = setTimeout(() => {
                setLogEntries(prev => [...logBufferRef.current, ...prev]);
                logBufferRef.current = [];
                flushLogTimeoutRef.current = null;
            }, 50); // Flush every 50ms (20fps cap for logs)
        }
    };

    // Check if card can be played

    // Check if card can be played
    const canPlayCard = (card: CardInstance) => {
        if (!gameEngine || !yourPlayer || !engineState) return { canPlay: false, reason: "Game not ready" };
        if (activePlayer !== 'player') {
            return { canPlay: false, reason: "Not your turn" };
        }

        if (currentPhase !== TurnPhase.MAIN) {
            return { canPlay: false, reason: "Wait for Main phase" };
        }

        // Get modified cost (accounts for cost reduction abilities like Tramp/Lady synergy)
        const modifiedCost = gameEngine
            ? gameEngine.turnManager.abilitySystem.getModifiedCost(card, yourPlayer)
            : card.cost;

        // Use derived available ink from engine state
        const derivedAvailableInk = yourPlayer.inkwell.filter((c: CardInstance) => c.ready).length;

        console.log(`[UI-DEBUG] Checking ${card.name}: Cost=${modifiedCost}, Ink=${derivedAvailableInk}`);

        // An item to banish, say, can take the place of the ink
        if (modifiedCost > derivedAvailableInk && !alternativeCost(gameEngine.turnManager, yourPlayer, card)) {
            return { canPlay: false, reason: `Need ${modifiedCost}◆` };
        }

        return { canPlay: true, modifiedCost };
    };

    // Handle playing a card
    const handlePlayCard = async (card: CardInstance) => {
        const { canPlay, reason } = canPlayCard(card);

        if (!canPlay) {
            addLogEntry({
                category: LogCategory.SYSTEM,
                message: `Cannot play ${card.name}: ${reason}`,
                details: { card }
            });
            return;
        }

        // Call engine to play card
        if (gameEngine && yourPlayer) {
            try {
                // CRITICAL FIX: Use the authoritative player object from the engine's state manager
                // 'yourPlayer' here is a deep clone from the UI state, and if the engine mutates it (splice),
                // the actual engine state remains unchanged!
                const realPlayer = gameEngine.stateManager.state.players[yourPlayer.id];
                if (realPlayer) {

                    const success = await gameEngine.turnManager.playCard(realPlayer as any, card.instanceId);

                    if (!success) {
                        console.error("Engine returned failure for playCard");
                        addLogEntry({
                            category: LogCategory.SYSTEM,
                            message: `Failed to play ${card.name} (Engine Validation)`,
                            details: { card }
                        });
                    }
                    // State update handled by engine trigger
                    gameEngine.humanController.updateState(gameEngine.stateManager.state);
                } else {
                    console.error("Critical: Player not found in engine state during playCard");
                }
            } catch (e) {
                console.error("Play card failed", e);
            }
        }

        console.log('Card played:', card);
    };

    // Handle inking a card from the action menu
    const handleInkCardAction = () => {
        if (!gameEngine || !actionMenuCard || !engineState) return;
        setActionMenuCard(null); // Dismiss menu first

        const player = gameEngine.stateManager.state.players[gameEngine.humanController.id];
        if (!player) return;

        const success = gameEngine.turnManager.inkCard(player as any, actionMenuCard.instanceId);
        if (success) {
            // Note: Logging is handled by engine
            gameEngine.humanController.updateState(gameEngine.stateManager.state);
        } else {
            addLogEntry({
                category: LogCategory.SYSTEM,
                message: `Failed to ink ${actionMenuCard.name}`,
                details: {}
            });
        }
    };

    // Handle generic ability use
    const handleUseAbility = async (abilityIndex: number) => {
        if (!gameEngine || !playAreaMenuCard || !engineState) return;
        setPlayAreaMenuCard(null); // Dismiss menu first

        try {
            const player = gameEngine.stateManager.getPlayer(gameEngine.humanController.id);
            await gameEngine.turnManager.useAbility(player, playAreaMenuCard.instanceId, abilityIndex);

            // Note: Logging is handled by engine
            setEngineState(gameEngine.stateManager.clone().state);
        } catch (error) {
            console.error('Ability use failed:', error);
            addLogEntry({
                category: LogCategory.SYSTEM,
                message: `Failed to use ability: ${error}`,
                details: { error }
            });
        }
    };

    // Handle playing a card from the action menu
    const handlePlayCardAction = async () => {
        console.log(`[DEBUG-UI] handlePlayCardAction called. GE=${!!gameEngine}, Menu=${!!actionMenuCard}, State=${!!engineState}`);
        if (!gameEngine || !actionMenuCard || !engineState) {
            console.error(`[DEBUG-UI] Missing dependencies: GE=${!!gameEngine}, Menu=${!!actionMenuCard}, State=${!!engineState}`);
            return;
        }

        // Cache card info before clearing state
        const cardToPlay = actionMenuCard;
        setActionMenuCard(null); // Dismiss menu BEFORE async call

        // CRITICAL FIX: Use the authoritative player object from the engine's state manager
        // engineState contains clones for UI rendering; we must pass the real engine object to mutations
        const player = gameEngine.stateManager.state.players[gameEngine.humanController.id];
        if (!player) return;

        try {

            const success = await gameEngine.turnManager.playCard(player as any, cardToPlay.instanceId);


            addLogEntry({
                category: LogCategory.CARD,
                message: `${cardToPlay.fullName || cardToPlay.name} played!`,
                details: {}
            });

            gameEngine.humanController.updateState(gameEngine.stateManager.state);
        } catch (error) {
            console.error('playCard threw error:', error);
            addLogEntry({
                category: LogCategory.SYSTEM,
                message: `Failed to play ${cardToPlay.name}: ${error}`,
                details: {}
            });
        }
    };

    // Initialize game engine
    const initializeGame = (deck1Names?: string[], deck2Names?: string[]) => {
        // Use ref for SYNCHRONOUS guard - state updates are async and cause race conditions
        if (gameInitializedRef.current) {
            console.log('[GamePage] Already initialized, skipping duplicate call');
            return;
        }
        gameInitializedRef.current = true; // This is SYNCHRONOUS, prevents race condition

        setGameInitialized(true);
        setDeckImportModalOpen(false);

        console.log('[GamePage] Initializing game engine...');
        console.log('[GamePage] Deck1 passed:', deck1Names?.slice(0, 3));
        console.log('[GamePage] Deck2 passed:', deck2Names?.slice(0, 3));

        try {
            // Create game state manager
            const stateManager = new GameStateManager();

            // Hook for real-time UI updates from logger
            let triggerUIUpdate = () => { };

            // Create browser-compatible logger (GameLogger uses fs which doesn't work in browser)
            const browserLogger = {
                info: (msg: string, data?: any) => {
                    console.log('[INFO]', msg, data);

                    if (msg.includes('reveals hand:')) {
                        const lowerMsg = msg.toLowerCase();
                        const isOpponent = lowerMsg.includes('bot') || lowerMsg.includes('player 2') || lowerMsg.includes('player2');

                        if (isOpponent) {
                            console.log('[GamePage] Auto-revealing opponent hand via log interception');
                            setOpponentHandRevealed(true);

                            // Auto-hide after 4 seconds
                            setTimeout(() => {
                                setOpponentHandRevealed(false);
                            }, 4000);
                        }
                    }

                    // Also trigger update on critical info logs (like Draw)
                    if (msg.includes('draw') || msg.includes('Turn') || msg.includes('Setup')) {
                        triggerUIUpdate();
                    }
                },
                action: (player: string, action: string, details?: any) => {
                    console.log('[ACTION]', `${player} ${action}`, details);

                    // Default styling
                    let category = LogCategory.SYSTEM;
                    const actionLower = action.toLowerCase();

                    if (actionLower.includes('challenge') || actionLower.includes('combat')) category = LogCategory.COMBAT;
                    else if (actionLower.includes('quest') || actionLower.includes('lore')) category = LogCategory.LORE;
                    else if (actionLower.includes('played') || actionLower.includes('plays')) category = LogCategory.CARD;
                    else if (actionLower.includes('ink')) category = LogCategory.CARD;
                    else if (actionLower.includes('activate') || actionLower.includes('ability')) category = LogCategory.ABILITY;

                    if (typeof details === 'object' && details?.type) {
                        if (details.type.includes('challenge') || details.type.includes('combat')) category = LogCategory.COMBAT;
                        else if (details.type.includes('quest') || details.type.includes('lore')) category = LogCategory.LORE;
                        else if (details.type === 'shift') category = LogCategory.CARD;
                        else if (details.type === 'ink') category = LogCategory.CARD;
                        else if (details.type === 'play') category = LogCategory.CARD;
                        else if (details.type === 'ability') category = LogCategory.ABILITY;
                    }

                    // --- ACTION MESSAGE ENHANCEMENT ---
                    // Helper to verify/resolve card name
                    const getCardName = (obj: any, id?: string): string | undefined => {
                        if (obj) return obj.fullName || obj.name;
                        // In page.tsx we have access to stateManager via closure, but strictly we should check engineState 
                        // However, simpler is to trust details if present, or search simplified mock arrays? 
                        // Actually, we can access stateManager variable captured in closure!
                        if (id && stateManager) {
                            const p1 = stateManager.getPlayer('player1');
                            const p2 = stateManager.getPlayer('player2');
                            // Simple search
                            const all = [...p1.hand, ...p1.play, ...p1.discard, ...p1.inkwell,
                            ...p2.hand, ...p2.play, ...p2.discard, ...p2.inkwell];
                            const c = all.find(x => x.instanceId === id);
                            if (c) return c.fullName || c.name;
                        }
                        return undefined;
                    };

                    // 1. Challenge
                    if (details?.type === 'challenge_start' || details?.type === 'challenge' || actionLower.includes('challenge')) {
                        const attackerName = getCardName(details?.attacker || details?.card, details?.attackerId || details?.cardId) || 'Unknown Card';
                        const targetName = getCardName(details?.defender || details?.target, details?.defenderId || details?.targetId) || 'Unknown Target';
                        action = `challenged **${targetName}** with **${attackerName}**`;
                    }
                    // 2. Play Card
                    else if (details?.type === 'play' || action === 'PlayCard' || action === 'playCard') {
                        const cardName = getCardName(details?.card, details?.cardId) || 'Unknown Card';
                        action = `played **${cardName}**`;
                    }
                    // 3. Quest
                    else if (details?.type === 'quest' || action === 'Quest' || action === 'quest') {
                        const cardName = getCardName(details?.card, details?.cardId) || 'Unknown Card';
                        action = `quested with **${cardName}**`;
                    }
                    // 4. Ink
                    else if (details?.type === 'ink' || action === 'InkCard' || action === 'inkCard') {
                        const cardName = getCardName(details?.card, details?.cardId) || 'Unknown Card';
                        action = `inked **${cardName}**`;
                    }
                    // 5. Ability
                    else if (details?.type === 'ability' || action === 'UseAbility' || action === 'useAbility') {
                        const cardName = getCardName(details?.card, details?.cardId) || 'Unknown Card';
                        action = `used ability of **${cardName}**`;
                    }
                    // 6. Ink (New Structured)
                    else if (details?.type === 'ink') {
                        const cardName = details.card || 'Unknown Card';
                        action = `inked **${cardName}**`;
                        category = LogCategory.CARD;

                        // Trigger Animation
                        // Calculate center position or use specific coordinates based on player
                        const isPlayer = player === 'You' || player === 'Player 1' || player === 'player1';
                        // Position doesn't matter much if we use fixed centered overlay, 
                        // but if we want it to move to inkwell we need start/end.
                        // For now, InkEffect uses fixed center, so position is dummy.
                        setInkAnimation({
                            show: true,
                            cardName: cardName,
                            playerName: player,
                            position: { x: window.innerWidth / 2, y: window.innerHeight / 2 }
                        });
                    }

                    // Actually add to UI log!
                    addLogEntry({
                        category,
                        message: `${player} ${action}`,
                        details
                    });

                    // TRIGGER UI UPDATE
                    // This ensures opponent actions (which log actions) update the visual state immediately
                    triggerUIUpdate();
                },
                effect: (source: string, effect: string, target?: string, details?: any) => {
                    console.log('[EFFECT]', `${source} -> ${effect}${target ? ' on ' + target : ''}`);

                    // Surface effect outcomes (damage, banish, heal, draw, lore, …) in the
                    // player-facing game log. Without this the log only showed "played"
                    // events, so players couldn't see what an ability actually did.
                    const text = `${effect} ${target ?? ''}`.toLowerCase();
                    let category = LogCategory.ABILITY;
                    if (/damage|banish|challeng|exert/.test(text)) category = LogCategory.COMBAT;
                    else if (/lore|quest/.test(text)) category = LogCategory.LORE;
                    else if (/dr(ew|aw)|discard|hand|deck|inkwell|ink|return/.test(text)) category = LogCategory.CARD;

                    addLogEntry({
                        category,
                        message: `${source}: ${effect}${target ? ` (${target})` : ''}`,
                        details: typeof details === 'object' && details ? details : {}
                    });
                },
                debug: (msg: string, data?: any) => console.log('[DEBUG]', msg, data),
                warn: (msg: string, data?: any) => console.warn('[WARN]', msg, data),
                error: (msg: string, data?: any) => console.error('[ERROR]', msg, data),
                getLogs: () => []
            };

            // Create turn manager with browser logger
            const turnManager = new TurnManager(stateManager, browserLogger as any);

            // Create human controller with state enrichment
            const humanController = new HumanController(
                'You',
                (newState) => {
                    const p1Hand = newState.players.player1?.hand?.length;
                    console.log(`[GamePage] State update from engine. P1 Hand Size: ${p1Hand}`);

                    // CRITICAL FIX: Enrich state with effective stats for UI
                    // This ensures Lady shows 2 Lore when Tramp is in play, etc.
                    if (turnManager?.abilitySystem) {
                        Object.values(newState.players).forEach((player: any) => {
                            // Update cards in play
                            player.play.forEach((card: any) => {
                                card.lore = turnManager.abilitySystem.getModifiedStat(card, 'lore');
                                card.strength = turnManager.abilitySystem.getModifiedStat(card, 'strength');
                                card.willpower = turnManager.abilitySystem.getModifiedStat(card, 'willpower');
                                // Determine effective keywords (e.g. Ward granted by Tramp)
                                if (typeof turnManager.abilitySystem.getModifiedKeywords === 'function') {
                                    card.keywords = turnManager.abilitySystem.getModifiedKeywords(card, player);
                                }
                                // Determine effective Resist (for UI badge)
                                if (typeof turnManager.abilitySystem.getModifiedResist === 'function') {
                                    const resist = turnManager.abilitySystem.getModifiedResist(card, player);
                                    if (!card.meta) card.meta = {};

                                    if (resist > 0) {
                                        card.meta.resist = resist;
                                    } else {
                                        // Clear expired resist so it doesn't persist in UI
                                        delete card.meta.resist;
                                    }
                                }
                            });
                            // Update cards in hand (primarily cost)
                            player.hand.forEach((card: any) => {
                                // Store original cost only if not already stored (to preserve true base cost)
                                if (card.baseCost === undefined) {
                                    card.baseCost = card.cost;
                                } else {
                                    // Reset cost to base before recalculating to avoid recursive verification
                                    card.cost = card.baseCost;
                                }

                                card.cost = turnManager.abilitySystem.getModifiedCost(card, player);
                            });
                        });
                    }

                    // FORCE REACT RE-RENDER by creating a new object reference
                    // This is critical because newState is often the exact same object reference 
                    // as the previous state (mutated in place by the engine).
                    // We MUST deep-clone individual card objects (especially in play[]) so that
                    // React.memo's prevProps card references don't get mutated in-place by
                    // subsequent onStateUpdate enrichment passes. Without this, arePropsEqual
                    // never sees transitions like cardsUnder 0→1 because both prev and next
                    // point to the same mutated object.
                    const clonedState = { ...newState };
                    if (clonedState.players) {
                        clonedState.players = { ...clonedState.players };
                        Object.keys(clonedState.players).forEach(pid => {
                            if (clonedState.players[pid]) {
                                const p = clonedState.players[pid];
                                clonedState.players[pid] = {
                                    ...p,
                                    // Deep-clone each card so enrichment doesn't mutate prev-render refs
                                    hand: p.hand ? p.hand.map((c: any) => ({ ...c, meta: c.meta ? { ...c.meta } : {} })) : [],
                                    inkwell: p.inkwell ? [...p.inkwell] : [],
                                    discard: p.discard ? [...p.discard] : [],
                                    play: p.play ? p.play.map((c: any) => ({
                                        ...c,
                                        cardsUnder: c.cardsUnder ? [...c.cardsUnder] : undefined,
                                        meta: c.meta ? {
                                            ...c.meta,
                                            // Deep-clone cardsUnder so boost UI updates correctly
                                            cardsUnder: c.meta.cardsUnder ? [...c.meta.cardsUnder] : undefined,
                                            usedAbilities: c.meta.usedAbilities ? { ...c.meta.usedAbilities } : undefined,
                                        } : {}
                                    })) : []
                                };
                            }
                        });
                    }
                    setEngineState(clonedState);
                }
            );

            // CONNECT UI TRIGGER
            triggerUIUpdate = () => {
                humanController.updateState({ ...stateManager.state });
            };

            // Set up logging callback (RE-ADDED)
            humanController.setLogCallback((category, message, details) => {
                addLogEntry({ category: category as any, message, details });
            });

            // Set up choice callback to show selection modals (RE-ADDED)
            humanController.setChoiceCallback((choice) => {
                console.log('[GamePage] Choice request from engine:', choice);
                setCurrentChoice(choice);
            });

            //Create bot controller
            const botController = new HeuristicBot(turnManager);



            // Add players to game
            const player1Id = stateManager.addPlayer('player1', 'You');
            console.log('[GamePage] Player1 ID:', player1Id);
            const player2Id = stateManager.addPlayer('player2', 'Bot');

            const player1 = stateManager.getPlayer(player1Id);
            const player2 = stateManager.getPlayer(player2Id);

            // Load decks (browser-compatible without fs module)
            const cardMap = new Map<string, any>();
            (allCards.cards as any[]).forEach(card => {
                const existing = cardMap.get(card.fullName.toLowerCase());
                // First Match Strategy: Only set if not already present.
                // This avoids overwritting standard cards with later promo/enchanted variants that might be broken or duplicates.
                if (!existing) {
                    cardMap.set(card.fullName.toLowerCase(), card);
                }
            });


            const loadDeck = (cardNames: any[], deckName: string) => {
                return cardNames.map((item, index) => {
                    const name = typeof item === 'string' ? item : (item.fullName || item.name);
                    const normalizedName = name.trim().toLowerCase().replace(/\s+/g, ' ');
                    const card = cardMap.get(normalizedName);

                    if (!card) {
                        console.error(`[DeckLoad] Card not found: "${name}" (normalized: "${normalizedName}")`);
                        // Fallback: Try looking for partial match or subtitle variation?
                        // For now just log aggressively
                        return null;
                    }
                    const copiedCard = JSON.parse(JSON.stringify(card)); // Deep copy

                    // Map 'color' to 'ink' if missing, as CardInstance expects 'ink'
                    if (!copiedCard.ink && copiedCard.color) {
                        copiedCard.ink = copiedCard.color;
                    }
                    if (!copiedCard.ink) {
                        console.warn(`[DeckLoad] Card "${name}" missing ink/color property!`, copiedCard);
                    }

                    // Parse abilities into parsedEffects
                    // CRITICAL: Include ALL ability types, not just triggered and static!
                    try {
                        const parsedAbilities = parseToAbilityDefinition(copiedCard);
                        // Store the raw parsed abilities directly - don't filter them!
                        // getBoostCost and other helpers expect the full ability format
                        copiedCard.parsedEffects = parsedAbilities;
                    } catch (parseError) {
                        console.warn(`[DeckLoad] Failed to parse abilities for ${name}:`, parseError);
                        copiedCard.parsedEffects = [];
                    }

                    if (name.includes("The Queen - Commanding Presence")) {
                        console.log('[DEBUG QUEEN] Parsed Effects:', JSON.stringify(copiedCard.parsedEffects, null, 2));
                    }

                    // Debug first few cards
                    if (index < 3) {
                        console.log(`[${deckName}] Card ${index}: ${copiedCard.fullName}`, {
                            cost: copiedCard.cost,
                            number: copiedCard.number,
                            setCode: copiedCard.setCode,
                            ink: copiedCard.ink,
                            parsedEffectsCount: copiedCard.parsedEffects?.length || 0
                        });
                    }
                    return copiedCard;
                }).filter(c => c !== null);
            };

            const deck1Cards = loadDeck(deck1Names || deck1Data.cards, 'Deck1');
            const deck2Cards = loadDeck(deck2Names || deck2Data.cards, 'Deck2');

            // Add cards to player decks with instance IDs
            deck1Cards.forEach((card, index) => {
                const instance = player1.addCardToZone(card, 'Deck' as any);
                if (index < 3) {
                    console.log(`[Player1 Added] Card ${index}:`, {
                        fullName: instance.fullName,
                        cost: instance.cost,
                        number: instance.number,
                        setCode: instance.setCode,
                        instanceId: instance.instanceId
                    });
                }
            });
            deck2Cards.forEach(card => player2.addCardToZone(card, 'Deck' as any));

            // Shuffle decks
            player1.deck.sort(() => Math.random() - 0.5);
            player2.deck.sort(() => Math.random() - 0.5);

            // Register choice handlers
            // Register choice handlers
            // Human player: Use ASYNC handler to wait for UI interaction
            // Human player: Use ASYNC handler to wait for UI interaction
            turnManager.registerChoiceHandler(player1Id, async (request) => {
                console.log('[GamePage] HUMAN CHOICE HANDLER CALLED for', request.playerId, request.type);
                return await humanController.respondToChoiceRequestAsync(request);
            });

            // Bot player: Use standard synchronous handler
            turnManager.registerChoiceHandler(player2Id, (request) =>
                botController.respondToChoiceRequest(request)
            );

            // Initialize bot controllers
            humanController.onGameStart(player1Id, stateManager.state);
            botController.onGameStart(player2Id, stateManager.state);

            // Draw starting hands
            turnManager.drawStartingHand(player1);
            turnManager.drawStartingHand(player2);

            // Store engine
            setGameEngine({ turnManager, stateManager, humanController, botController });

            // Expose for testing
            if (isTestMode || isDebugMode) {
                (window as any).gameEngine = { turnManager, stateManager, humanController, botController };
                (window as any).lorcanaDebug = (window as any).lorcanaDebug || {}; // Ensure debug object exists
            }

            // Trigger UI update to show initial hand
            setEngineState(stateManager.clone().state); // Spread to ensure new reference

            // Pause for Mulligan
            console.log('[GamePage] Hand drawn. Pausing for Mulligan.');
            setMulliganOpen(true);

            // Note: startGame is NOT called yet. It will be called after Mulligan.

        } catch (error) {
            console.error('[GamePage] Failed to initialize game:', error);
            addLogEntry({
                category: LogCategory.SYSTEM,
                message: `Failed to start game: ${error}`,
                details: {}
            });
        }
    };

    const handleMulligan = (selectedIds: string[]) => {
        if (!gameEngine) return;
        const { turnManager, stateManager, botController } = gameEngine;

        console.log('[GamePage] Processing Mulligan...', selectedIds);

        // 1. Player Mulligan
        const player1 = stateManager.getPlayer('player1');
        turnManager.mulligan(player1, selectedIds);

        // 2. Bot Mulligan
        const player2 = stateManager.getPlayer('player2');
        const botMulliganIds = botController.decideMulligan(player2.hand);
        turnManager.mulligan(player2, botMulliganIds);

        // 3. Start Game
        turnManager.startGame('player1');

        // 4. Apply forced starting hand if specified (for testing)
        // These cards are ADDED to the hand (moved from deck), keeping other cards for inking
        if (forcedStartingHand.length > 0) {
            console.log('[TestMode] Adding forced cards to starting hand:', forcedStartingHand);

            // Find and move specified cards from deck to hand (add to existing hand)
            forcedStartingHand.forEach(cardName => {
                const normalizedName = cardName.toLowerCase().trim();
                // First check if already in hand
                const inHand = player1.hand.some(c =>
                    c.fullName?.toLowerCase() === normalizedName ||
                    c.name?.toLowerCase() === normalizedName
                );
                if (inHand) {
                    console.log(`[TestMode] Card already in hand: ${cardName}`);
                    return;
                }

                // Find in deck
                const idx = player1.deck.findIndex(c =>
                    c.fullName?.toLowerCase() === normalizedName ||
                    c.name?.toLowerCase() === normalizedName
                );
                if (idx !== -1) {
                    const card = player1.deck.splice(idx, 1)[0];
                    card.zone = 'Hand' as any;
                    player1.hand.push(card);
                    console.log(`[TestMode] Added to hand from deck: ${card.fullName}`);
                } else {
                    console.warn(`[StartingHand] Card not found in deck: "${cardName}"`);
                }
            });

            console.log(`[TestMode] Final hand (${player1.hand.length} cards): ${player1.hand.map(c => c.fullName).join(', ')}`);
        }

        // 5. Update UI
        setEngineState(stateManager.clone().state);
        setMulliganOpen(false);
        setGameInitialized(true);

        console.log('[GamePage] Game engine initialized and started!');
        addLogEntry({
            category: LogCategory.SYSTEM,
            message: 'Game started! You vs Bot',
            details: { player1: player1.name, player2: player2.name }
        });
    };

    // Extract engine state for UI
    const yourPlayer = engineState && gameEngine ? engineState.players[gameEngine.humanController.id] : null;
    const opponentId = engineState && gameEngine ?
        Object.keys(engineState.players).find(id => id !== gameEngine.humanController.id) : null;
    const opponent = opponentId && engineState ? engineState.players[opponentId] : null;

    // Helper to check for generic play restrictions (like Pete - Games Referee)
    const checkCardRestrictions = (card: CardInstance): { restricted: boolean; reason?: string } => {
        if (!gameEngine || !engineState || !yourPlayer) return { restricted: false };

        const activeRestrictions = [
            ...(engineState.activeEffects || []),
            ...(yourPlayer.restrictions || [])
        ];

        const cantPlayActions = activeRestrictions.some(e => {
            if (e.restrictionType !== 'cant_play_actions') return false;
            // Check filtering for global effects
            if (e.targetPlayerIds && e.targetPlayerIds.includes(yourPlayer.id)) return true;
            // Check opponent targeting (global effect)
            if (e.target === 'opponent' && e.sourcePlayerId && e.sourcePlayerId !== yourPlayer.id) return true;
            // Direct restriction on player (from player.restrictions)
            if (!e.target && !e.targetPlayerIds && !e.sourcePlayerId) return true;

            // If it's a restriction attached to the player instance, it applies
            // Note: In React state, object ref equality might fail, so we check ID if available or containment
            if (yourPlayer.restrictions && yourPlayer.restrictions.some(r => r.id === e.id)) return true;

            return e.target === 'all';
        });

        if (cantPlayActions && card.type === 'Action') { // 'Action' matches CardType.Action
            return { restricted: true, reason: "Actions blocked by opponent" };
        }

        return { restricted: false };
    };

    // Auto-initialize game in test/debug mode
    useEffect(() => {
        if ((isTestMode || isDebugMode) && !gameInitializedRef.current) {
            console.log('[GamePage] Auto-initializing game with default decks (Test/Debug Mode)...');
            initializeGame(); // Uses default decks from deck1.json/deck2.json
        }
    }, [isTestMode, isDebugMode]);

    // Auto-mulligan in test/debug mode (keep all cards)
    useEffect(() => {
        if ((autoMulligan || isDebugMode) && mulliganOpen && gameEngine) {
            console.log('[GamePage] Auto-mulligan: keeping all cards (Test/Debug Mode)');
            handleMulligan([]); // Keep all cards
        }
    }, [autoMulligan, isDebugMode, mulliganOpen, gameEngine]);

    // Monitor hand size for draw animation
    useEffect(() => {
        if (!yourPlayer) return;


        // Detect draw (hand size increase)
        if (yourPlayer.hand.length > lastHandSize.current && lastHandSize.current > 0) {
            // Trigger animation
            if (deckRef.current && handRef.current) {
                // Get rects
                const deckRect = deckRef.current.getBoundingClientRect();
                const handRect = handRef.current.getBoundingClientRect();

                // Adjust hand target to center/right
                const handTarget = {
                    ...handRect,
                    left: handRect.left + (handRect.width / 2) - 30, // Rough center/offset
                    width: 100, // Card width equiv
                } as DOMRect;

                setDrawAnim({
                    active: true,
                    from: deckRect,
                    to: handTarget
                });
            }
        }

        // Update ref
        lastHandSize.current = yourPlayer.hand.length;
    }, [yourPlayer?.hand.length]);

    // Map engine Phase to UI TurnPhase
    // Note: Engine's Beginning phase encompasses Ready, Set, and Draw sub-phases
    const phaseToTurnPhase: Record<Phase, TurnPhase> = {
        [Phase.Beginning]: TurnPhase.SET, // Beginning phase shown as "Set" in UI
        [Phase.Main]: TurnPhase.MAIN,
        [Phase.End]: TurnPhase.END
    };

    const uiPhase = engineState ? phaseToTurnPhase[engineState.phase as Phase] : TurnPhase.MAIN;
    const isYourTurn = engineState && gameEngine ? engineState.turnPlayerId === gameEngine.humanController.id : true;

    // Handle restart match
    const handleRestart = () => {
        console.log('[GamePage] Restarting match...');

        // 1. Reset React State
        setGameEngine(null);
        setEngineState(null);
        setGameInitialized(false);
        setLogEntries([]);
        setVictoryDismissed(false);
        setMulliganOpen(false);
        setAvailableInk(0);
        setCurrentTurn(1);

        // 2. Reset Refs
        gameInitializedRef.current = false;
        botIsActingRef.current = false;
        lastHandSize.current = 0;

        // 3. Re-open Deck Import (or auto-init if test mode)
        if (isTestMode) {
            console.log('[GamePage] Test mode restart - auto-init will trigger via useEffect');
            // The existing useEffect([isTestMode]) will see gameInitializedRef.current is false and re-run!
        } else {
            setDeckImportModalOpen(true);
        }
    };

    // DEBUG: Log hand state on every render
    if (yourPlayer?.hand) {
        console.log('[UI DEBUG] yourPlayer.hand:', yourPlayer.hand.map(c => ({
            fullName: c.fullName,
            setCode: c.setCode,
            number: c.number,
            instanceId: c.instanceId
        })));
    }

    // Bot Automation Effect
    useEffect(() => {
        // Guards: Need game engine and state, and it must be bot's turn
        if (!gameEngine || !engineState) return;
        if (isYourTurn) {
            // Reset bot acting flag when it's our turn again
            botIsActingRef.current = false;
            return;
        }

        // Only act during Main phase
        if (engineState.phase !== Phase.Main) return;

        // Prevent duplicate bot action scheduling
        if (botIsActingRef.current) return;
        botIsActingRef.current = true;

        const performBotTurn = async () => {
            await playBotTurn(gameEngine.turnManager, gameEngine.botController, async action => {
                setEngineState(gameEngine.stateManager.clone().state);

                // The engine logs every other action (browserLogger.action)
                if (action.type === ActionType.PassTurn) {
                    addLogEntry({ category: LogCategory.TURN, message: 'Bot ended their turn', details: {} });
                } else {
                    // Small delay between actions for visual clarity
                    await new Promise(resolve => setTimeout(resolve, 800));
                }
            });
            botIsActingRef.current = false;
            setEngineState(gameEngine.stateManager.clone().state);
        };

        // Start bot turn after a short delay for visual feedback
        const timer = setTimeout(performBotTurn, 1000);

        return () => clearTimeout(timer);
    }, [gameEngine, engineState?.turnPlayerId, isYourTurn]); // Trigger on turn change

    // Test log functions
    const testCardPlayed = () => {
        addLogEntry({
            category: LogCategory.CARD,
            message: 'You played Stitch - Rock Star',
            details: {
                card: mockCard,
                player: 'You',
                amount: 6
            },
            debugInfo: { action: 'PLAY_CARD', cost: 6 }
        });
    };

    const testAbilityTriggered = () => {
        addLogEntry({
            category: LogCategory.ABILITY,
            message: 'Stitch - Rock Star triggered ADORING FANS',
            details: {
                card: mockCard,
                ability: 'ADORING FANS'
            }
        });
    };

    const testCombat = () => {
        addLogEntry({
            category: LogCategory.COMBAT,
            message: 'Stitch challenged Maleficent',
            details: {
                player: 'You'
            }
        });
        setTimeout(() => {
            addLogEntry({
                category: LogCategory.COMBAT,
                message: 'Stitch dealt 3 damage to Maleficent',
                details: { amount: 3 }
            });
        }, 500);
    };

    const testLoreGain = () => {
        addLogEntry({
            category: LogCategory.LORE,
            message: 'Mickey Mouse quested for 3 lore',
            details: {
                amount: 3
            }
        });
    };

    const testTurnEvent = () => {
        addLogEntry({
            category: LogCategory.TURN,
            message: 'Turn 3 started',
            details: {}
        });
    };

    // Set when the player tried to end the turn too early; the reason itself comes from the engine
    const [endTurnRefused, setEndTurnRefused] = useState(false);

    const handleEndTurn = () => {
        if (!gameEngine || !isYourTurn) return;
        const { turnManager, humanController, stateManager } = gameEngine;

        const problem = turnManager.passProblem(humanController.id);
        setEndTurnRefused(!!problem);
        if (problem) {
            addLogEntry({ category: LogCategory.TURN, message: problem, details: {} });
            return;
        }

        // Add log entry for user feedback
        addLogEntry({
            category: LogCategory.TURN,
            message: 'You ended your turn',
            details: { turn: engineState?.turnCount }
        });

        turnManager.passTurn(humanController.id);

        // Force state update with new object reference to trigger re-render
        setEngineState({ ...stateManager.state });
    };

    // Handler for choice responses
    const handleChoiceResponse = (response: ChoiceResponse) => {
        console.log('Choice response:', response);

        // If we have selected cards and current choice has source ability info, check for stat mods
        if (response.selectedIds && response.selectedIds.length > 0 && currentChoice?.source) {
            const abilityName = currentChoice.source.abilityName || '';

            // Check if the ability modifies stats by looking at the prompt or ability name
            const isStatModify =
                abilityName.toLowerCase().includes('gets +') ||
                abilityName.toLowerCase().includes('gets -') ||
                currentChoice.prompt?.toLowerCase().includes('gets +') ||
                // Context-aware checks to avoid matching card names like "Strength of a Raging Fire"
                (currentChoice.prompt?.toLowerCase().includes('strength') && (currentChoice.prompt?.toLowerCase().includes('gets') || currentChoice.prompt?.toLowerCase().includes('sets'))) ||
                (currentChoice.prompt?.toLowerCase().includes('willpower') && (currentChoice.prompt?.toLowerCase().includes('gets') || currentChoice.prompt?.toLowerCase().includes('sets'))) ||
                (currentChoice.prompt?.toLowerCase().includes('lore') && (currentChoice.prompt?.toLowerCase().includes('gets') || currentChoice.prompt?.toLowerCase().includes('sets')));

            if (isStatModify) {
                // Find the target card position for animation
                const targetId = response.selectedIds[0];
                const targetCard = yourPlayer?.play.find(c => c.instanceId === targetId) ||
                    opponent?.play.find(c => c.instanceId === targetId);

                if (targetCard) {
                    // Find the card element in the DOM to get its position
                    const cardElement = document.querySelector(`[data-card-id="${targetId}"]`);
                    if (cardElement) {
                        const rect = cardElement.getBoundingClientRect();
                        const centerX = rect.left + rect.width / 2;
                        const centerY = rect.top + rect.height / 2;

                        // Determine stat type and amount from prompt/ability
                        let statType: 'strength' | 'willpower' | 'lore' = 'strength';
                        let amount = 1;

                        const prompt = (currentChoice.prompt || abilityName).toLowerCase();
                        if (prompt.includes('willpower') || prompt.includes('⛉')) {
                            statType = 'willpower';
                        } else if (prompt.includes('lore') || prompt.includes('◊')) {
                            statType = 'lore';
                        }

                        // Extract amount from patterns like "+1" or "+2"
                        const amountMatch = prompt.match(/[+-](\d+)/);
                        if (amountMatch) {
                            amount = parseInt(amountMatch[1]);
                            if (prompt.includes('-' + amountMatch[1])) {
                                amount = -amount;
                            }
                        }

                        setStatAnimation({
                            show: true,
                            amount,
                            statType,
                            position: { x: centerX, y: centerY }
                        });
                    }
                }
            }
        }

        setCurrentChoice(null);

        // Notify the HumanController so it can resolve any pending promises
        if (gameEngine?.humanController) {
            gameEngine.humanController.submitChoice(response);
        }
    };

    // Test function: Modal Choice
    const testModalChoice = () => {
        setCurrentChoice({
            id: 'choice-modal-1',
            type: ChoiceType.MODAL_CHOICE,
            playerId: 'player1',
            prompt: 'Choose one:',
            options: [
                { id: 'opt-1', display: 'Draw 2 cards', valid: true },
                { id: 'opt-2', display: 'Each opponent discards a card', valid: true },
                { id: 'opt-3', display: 'Deal 3 damage to chosen character', valid: false, invalidReason: 'No valid targets' }
            ],
            source: {
                card: mockCard,
                abilityName: 'A Whole New World',
                player: mockPlayer
            },
            optional: false,
            timestamp: Date.now()
        });
    };

    const mockPlayer = { id: 'player1', name: 'Player 1' } as any;
    
    // Test function: Option Selection
    const testCardSelection = () => {
        setCurrentChoice({
            id: 'choice-target-1',
            type: ChoiceType.TARGET_CHARACTER,
            playerId: 'player1',
            prompt: 'Choose a character to challenge',
            options: [
                { id: mockHand[0].instanceId, display: mockHand[0].fullName, card: mockHand[0], valid: true },
                { id: mockHand[1].instanceId, display: mockHand[1].fullName, card: mockHand[1], valid: true },
                { id: mockHand[2].instanceId, display: mockHand[2].fullName, card: mockHand[2], valid: false, invalidReason: 'Has Evasive' },
                { id: mockHand[3].instanceId, display: mockHand[3].fullName, card: mockHand[3], valid: true }
            ],
            source: {
                card: mockCard,
                abilityName: 'Challenge',
                player: mockPlayer
            },
            optional: false,
            timestamp: Date.now()
        });
    };



    // Memoized props for PlayArea to prevent re-renders
    const opponentCharacters = opponent?.play.filter(c => c.type === 'Character') || [];

    const yourCharacters = yourPlayer?.play.filter(c => c.type === 'Character') || [];

    const handlePlayAreaCardClick = useCallback((card: CardInstance, position: { x: number; y: number }) => {
        setPlayAreaMenuCard(card);
        setPlayAreaMenuCardPosition(position);
    }, []);

    /** An opponent's card opens the menu only when it has an ability for you to use (Hercules - Manipulated Hero). */
    const handleOpponentCardClick = useCallback((card: CardInstance, position = { x: 0, y: 0 }) => {
        if (card.parsedEffects?.some((ability: any) => ability.usableBy === 'opponents')) handlePlayAreaCardClick(card, position);
    }, [handlePlayAreaCardClick]);
    const menuCardIsOpponents = !!opponent?.play.some(c => c.instanceId === playAreaMenuCard?.instanceId);

    const opponentLocations = opponent?.play.filter(c => c.type === 'Location') || [];

    const opponentItems = opponent?.play.filter(c => c.type === 'Item') || [];

    return (
        <div className="h-screen flex flex-col bg-gradient-to-br from-slate-900 via-blue-900 to-slate-900">
            {/* Header */}
            <GameHeader
                debugActions={{
                    onTestCardPlayed: testCardPlayed,
                    onTestAbility: testAbilityTriggered,
                    onTestCombat: testCombat,
                    onTestLore: testLoreGain,
                    onTestTurn: testTurnEvent,
                    onTestModal: testModalChoice,
                    onTestTargeting: testCardSelection,
                    onToggleOpponentHand: () => setOpponentHandRevealed(!opponentHandRevealed),
                    onShowAnimations: () => setShowAnimationDemo(true)
                }}
                opponentHandRevealed={opponentHandRevealed}
            />

            {/* Turn Flow */}
            <div className="px-4 pt-2">
                <TurnFlow
                    currentTurn={engineState?.turnCount || 1}
                    currentPhase={uiPhase}
                    activePlayer={isYourTurn ? 'player' : 'opponent'}
                    availableInk={yourPlayer?.inkwell.filter(c => c.ready).length || 0}
                    onEndTurn={handleEndTurn}
                    endTurnProblem={endTurnRefused && gameEngine
                        ? gameEngine.turnManager.passProblem(gameEngine.humanController.id)
                        : undefined}
                >
                    <PlayerHand
                        cards={opponent?.hand || []}
                        isOpponent={true}
                        revealed={opponentHandRevealed}
                    />
                </TurnFlow>
            </div>

            {/* Main Game Board */}
            <div className="flex-1 flex overflow-hidden">
                {/* Left Sidebar - Opponent Stats & Ink */}
                <GameSidebar
                    playerName={opponent?.name || 'Bot'}
                    lore={opponent?.lore || 0}
                    loreGoal={opponent?.loreGoal || 20}
                    deckSize={opponent?.deck.length || 0}
                    handSize={opponent?.hand.length || 0}
                    isActive={!isYourTurn}
                    inkwellCards={opponent?.inkwell || []}
                    inkLabel="Opponent Ink"
                    discardCards={opponent?.discard || []}
                    discardLabel="Opponent Discard"
                    onDiscardClick={() => setOpponentDiscardModalOpen(true)}
                    testId="opponent-lore"
                    discardTestId="opponent-discard"
                />

                {/* Center - Game Zones & Play Areas */}
                <div className="flex-1 flex flex-col overflow-hidden relative">


                    {/* Middle Section - Play Areas & Zones - 2-Row Layout */}
                    <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-2 pb-32">
                        {/* Opponent Row: Characters + Items/Locations */}
                        <div className="flex gap-2">
                            {/* Opponent Characters + Locations */}
                            <div className="flex-1 min-w-0 flex flex-col gap-2">
                                <LocationsZone
                                    locations={opponent?.play.filter(c => c.type === 'Location') || []}
                                    characters={opponentCharacters}
                                    currentTurn={engineState?.turnCount}
                                    label="🏰 Opp. Locations"
                                    onCardClick={handleOpponentCardClick}
                                />
                                <PlayArea
                                    cards={opponentCharacters.filter(c => !c.locationId)}
                                    label="⚔️ Opponent Characters"
                                    onCardClick={handleOpponentCardClick}
                                    currentTurn={engineState?.turnCount}
                                />
                            </div>
                            {/* Opponent Items (fixed width) */}
                            <div className="w-52 flex flex-col gap-1 self-start">
                                {(opponent?.play.filter(c => c.type === 'Item').length || 0) > 0 && (
                                    <GameZone
                                        cards={opponent?.play.filter(c => c.type === 'Item') || []}
                                        label="🎯 Opp. Items"
                                        onCardClick={card => handleOpponentCardClick(card)}
                                    />
                                )}
                            </div>
                        </div>

                        {/* Divider */}
                        <div className="border-t border-gray-600 border-dashed opacity-50"></div>

                        {/* Player Row: Characters + Items/Locations */}
                        <div className="flex gap-2">
                            {/* Player Locations + Characters */}
                            <div className="flex-1 min-w-0 flex flex-col gap-2">
                                <PlayArea
                                    cards={yourCharacters.filter(c => !c.locationId)}
                                    label="⚔️ Your Characters"
                                    currentTurn={engineState?.turnCount}
                                    onCardClick={handlePlayAreaCardClick}
                                />
                                <LocationsZone
                                    locations={yourPlayer?.play.filter(c => c.type === 'Location') || []}
                                    characters={yourCharacters}
                                    currentTurn={engineState?.turnCount}
                                    onCardClick={handlePlayAreaCardClick}
                                    label="🏰 Your Locations"
                                />
                            </div>
                            {/* Player Items (fixed width) */}
                            <div className="w-52 flex flex-col gap-1">
                                {(yourPlayer?.play.filter(c => c.type === 'Item').length || 0) > 0 && (
                                    <GameZone
                                        cards={yourPlayer?.play.filter(c => c.type === 'Item') || []}
                                        label="🎯 Your Items"
                                        onCardClick={(card) => handlePlayAreaCardClick(card, { x: 0, y: 0 })}
                                    />
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Player Hand - Floating Overlay */}
                    <div className="absolute bottom-0 left-0 right-0 pointer-events-none z-50">
                        <div className="pointer-events-auto">
                            <PlayerHand
                                cards={yourPlayer?.hand || []}
                                handRef={handRef as any}
                                onCardClick={(card) => setActionMenuCard(card)}
                                canPlayCard={canPlayCard}
                                onPlayCard={handlePlayCard}
                            />
                        </div>
                    </div>
                </div>

                {/* Right Sidebar - Player Stats & Ink */}
                <div className="w-64 p-4 bg-black bg-opacity-20 flex flex-col gap-4 overflow-y-auto">
                    <GameStatePanel
                        playerName={yourPlayer?.name || 'You'}
                        lore={yourPlayer?.lore || 0}
                        loreGoal={yourPlayer?.loreGoal || 20}
                        deckSize={yourPlayer?.deck.length || 0}
                        handSize={yourPlayer?.hand.length || 0}
                        isActive={isYourTurn}
                        hasPriority={isYourTurn}
                        testId="player-lore"
                    />
                    <InkPile cards={yourPlayer?.inkwell || []} label="Your Ink" />
                    {/* Active Effects Panel */}
                    {engineState?.activeEffects && engineState.activeEffects.length > 0 && (
                        <ActiveEffectsPanel activeEffects={engineState.activeEffects} />
                    )}
                    <DiscardPile
                        cards={yourPlayer?.discard || []}
                        label="Your Discard"
                        onClick={() => setPlayerDiscardModalOpen(true)}
                        testId="player-discard"
                    />

                    {/* Selected Card Info */}
                    {selectedCard && (
                        <div className="mt-4 p-3 bg-gray-800 rounded">
                            <div className="text-sm text-gray-300 mb-2">Selected:</div>
                            <div className="text-white font-bold">{selectedCard.name}</div>
                        </div>
                    )}
                </div>
            </div>

            {/* Game Log */}
            <GameLog
                entries={logEntries}
                onClear={() => setLogEntries([])}
                isOpen={logOpen}
                onToggle={() => setLogOpen(!logOpen)}
            />

            {/* Mulligan Modal */}
            <MulliganModal
                isOpen={mulliganOpen}
                hand={yourPlayer?.hand || []}
                onConfirm={handleMulligan}
            />

            {/* Card Action Menu */}
            {actionMenuCard && yourPlayer && (
                <CardActionMenu
                    card={actionMenuCard}
                    hasInkedThisTurn={yourPlayer.inkedThisTurn || actionMenuCard.zone === ZoneType.Discard}
                    availableInk={yourPlayer.inkwell?.filter(c => c.ready).length || 0}
                    isYourTurn={isYourTurn}
                    modifiedCost={!gameEngine ? actionMenuCard.cost
                        : alternativeCost(gameEngine.turnManager, yourPlayer, actionMenuCard) ? 0
                            : gameEngine.turnManager.abilitySystem.getModifiedCost(actionMenuCard, yourPlayer)}
                    originalCost={(actionMenuCard as any).baseCost}
                    shift={gameEngine ? shiftOptions(gameEngine.turnManager, yourPlayer, actionMenuCard) : null}
                    eligibleSingers={
                        // Songs can be sung by characters with cost >= song cost
                        (actionMenuCard.subtypes || []).some((s: string) => s.toLowerCase() === 'song')
                            ? yourPlayer.play.filter(c => {
                                if (c.type !== 'Character') return false;
                                if (!c.ready) return false;
                                // Characters can't sing the turn they are played (unless they have Haste? No, singing uses Exert so drying applies)
                                if (c.turnPlayed === engineState?.turnCount) return false;

                                // Check for Sing Together
                                const hasSingTogether = 
                                    actionMenuCard.keywordAbilities?.some((k: string) => k === 'Sing Together') ||
                                    actionMenuCard.parsedEffects?.some((e: any) =>
                                        e.keyword === 'Sing Together' ||
                                        e.keyword === 'sing_together' ||
                                        e.action === 'sing_together' ||
                                        (e.fullText && e.fullText.includes('Sing Together'))
                                    );

                                if (hasSingTogether) {
                                    // For Sing Together, ANY ready/non-drying character can participate
                                    // Total value is checked by engine or UI during selection (engine check is robust)
                                    return true;
                                }

                                // Standard Singing: Individual cost/value check
                                // Calculate singing value (max of cost or Singer ability)
                                let singingValue = c.cost;
                                if (c.parsedEffects) {
                                    const singerEffect = c.parsedEffects.find((e: any) =>
                                        e.keyword === 'singer' ||
                                        (e.type === 'static' && e.keyword === 'singer')
                                    );
                                    if (singerEffect) {
                                        const val = (singerEffect as any).value || (singerEffect as any).amount || parseInt((singerEffect as any).keywordValue);
                                        if (val) singingValue = Math.max(singingValue, val);
                                    }
                                }

                                return singingValue >= actionMenuCard.cost;
                            })
                            : []
                    }
                    onInk={handleInkCardAction}
                    onPlay={handlePlayCardAction}
                    isBlocked={(() => {
                        const restriction = checkCardRestrictions(actionMenuCard);
                        return restriction.restricted ? { reason: restriction.reason || "Restricted" } : null;
                    })()}

                    onShift={async (targetId) => {
                        if (gameEngine && actionMenuCard) {
                            const cardToShift = actionMenuCard;
                            setActionMenuCard(null); // Dismiss first

                            try {
                                const player = gameEngine.stateManager.getPlayer(gameEngine.humanController.id);
                                await gameEngine.turnManager.playCard(
                                    player,
                                    cardToShift.instanceId,
                                    undefined, // singerId
                                    targetId   // shiftTargetId
                                );
                                addLogEntry({
                                    category: LogCategory.CARD,
                                    message: `${cardToShift.fullName || cardToShift.name} shifted!`,
                                    details: {}
                                });
                                setEngineState(gameEngine.stateManager.clone().state);
                            } catch (error) {
                                console.error('Shift failed:', error);
                            }
                        } else {
                            setActionMenuCard(null);
                        }
                    }}
                    onSing={async (singerIdOrIds) => {
                        if (gameEngine && actionMenuCard) {
                            const songCard = actionMenuCard;
                            setActionMenuCard(null); // Dismiss first

                            try {
                                const player = gameEngine.stateManager.getPlayer(gameEngine.humanController.id);

                                // Handle single or multiple singers
                                let singerId: string | undefined;
                                let singerIds: string[] | undefined;

                                if (Array.isArray(singerIdOrIds)) {
                                    singerIds = singerIdOrIds;
                                    // We don't set singerId for multiple (engine expects either)
                                } else {
                                    singerId = singerIdOrIds;
                                }

                                console.log('[SING DEBUG] Song:', songCard.name, 'Singer(s):', singerId || singerIds);

                                await gameEngine.turnManager.playCard(
                                    player,
                                    songCard.instanceId,
                                    singerId, // singerId (for single)
                                    undefined, // shiftTargetId
                                    undefined, // targetId
                                    undefined, // payload
                                    singerIds  // singerIds (for multiple)
                                );

                                const singerNames = Array.isArray(singerIdOrIds)
                                    ? `${singerIdOrIds.length} characters`
                                    : (yourPlayer.play.find(c => c.instanceId === singerIdOrIds)?.name || 'Character');

                                addLogEntry({
                                    category: LogCategory.CARD,
                                    message: `🎵 ${singerNames} sang ${songCard.fullName || songCard.name}!`,
                                    details: {}
                                });
                                setEngineState(gameEngine.stateManager.clone().state);
                            } catch (error) {
                                console.error('Sing failed:', error);
                            }
                        } else {
                            setActionMenuCard(null);
                        }
                    }}
                    onCancel={() => setActionMenuCard(null)}
                />
            )}

            {/* Play Area Action Menu (Quest/Challenge) */}
            {playAreaMenuCard && yourPlayer && opponent && (
                <PlayAreaActionMenu
                    card={playAreaMenuCard}
                    isYourTurn={isYourTurn}
                    isDrying={
                        playAreaMenuCard.type === 'Character' &&
                        engineState?.turnCount !== undefined &&
                        playAreaMenuCard.turnPlayed === engineState.turnCount
                    }
                    allLocations={yourPlayer.play.filter(c => c.type === 'Location')}
                    questProblem={menuCardIsOpponents ? 'not your character' : gameEngine?.turnManager?.questProblem(playAreaMenuCard)}
                    challengeTargets={menuCardIsOpponents ? [] : opponent.play.filter(c =>
                        (c.type === 'Character' || c.type === 'Location') &&
                        (gameEngine?.turnManager?.canChallenge(playAreaMenuCard, c) ?? true)
                    )}
                    moveTargets={menuCardIsOpponents ? [] : yourPlayer.play
                        .filter(c => c.type === 'Location')
                        .map(location => ({
                            card: location,
                            cost: gameEngine?.turnManager?.abilitySystem
                                ? gameEngine.turnManager.abilitySystem.getModifiedMoveCost(playAreaMenuCard, location)
                                : (location.moveCost || 0)
                        }))}
                    onMove={async (locationId) => {
                        if (gameEngine) {
                            const mover = playAreaMenuCard;
                            const location = yourPlayer.play.find(c => c.instanceId === locationId);
                            setPlayAreaMenuCard(null); // Dismiss first

                            try {
                                await gameEngine.turnManager.resolveAction({
                                    type: ActionType.Move,
                                    playerId: gameEngine.humanController.id,
                                    cardId: mover.instanceId,
                                    destinationId: locationId
                                });
                                setEngineState(gameEngine.stateManager.clone().state);
                            } catch (error) {
                                console.error('Move failed:', error);
                            }
                        }
                    }}
                    onQuest={async () => {
                        if (gameEngine && playAreaMenuCard.ready) {
                            const quester = playAreaMenuCard;
                            setPlayAreaMenuCard(null); // Dismiss first

                            try {
                                const loreAmount = quester.lore || 0;

                                await gameEngine.turnManager.resolveAction({
                                    type: ActionType.Quest,
                                    playerId: gameEngine.humanController.id,
                                    cardId: quester.instanceId
                                });

                                // Trigger lore animation at card position
                                setLoreAnimation(prev => ({
                                    show: true,
                                    amount: loreAmount,
                                    position: playAreaMenuCardPosition,
                                    key: prev.key + 1  // Increment key to force remount
                                }));

                                addLogEntry({
                                    category: LogCategory.LORE,
                                    message: `${quester.fullName || quester.name} quested for ${loreAmount} lore`,
                                    details: {}
                                });
                                setEngineState(gameEngine.stateManager.clone().state);
                            } catch (error) {
                                console.error('Quest failed:', error);
                            }
                        } else {
                            setPlayAreaMenuCard(null);
                        }
                    }}
                    onChallenge={(targetId) => {
                        if (gameEngine && playAreaMenuCard.ready) {
                            const challenger = playAreaMenuCard;
                            setPlayAreaMenuCard(null); // Dismiss first

                            try {
                                // Get target card for animation
                                const targetCard = opponent?.play.find(c => c.instanceId === targetId);

                                // Get DOM positions for both cards
                                const attackerElement = document.querySelector(`[data-card-id="${challenger.instanceId}"]`);
                                const defenderElement = document.querySelector(`[data-card-id="${targetId}"]`);

                                if (attackerElement && defenderElement && targetCard) {
                                    const attackerRect = attackerElement.getBoundingClientRect();
                                    const defenderRect = defenderElement.getBoundingClientRect();

                                    // Calculate damage (simplified - actual damage comes from engine)
                                    const attackerDmg = challenger.strength || 0;
                                    const defenderDmg = targetCard.strength || 0;

                                    // Trigger animation BEFORE resolving action
                                    setChallengeAnimation({
                                        show: true,
                                        attackerPos: {
                                            x: attackerRect.left + attackerRect.width / 2,
                                            y: attackerRect.top + attackerRect.height / 2
                                        },
                                        defenderPos: {
                                            x: defenderRect.left + defenderRect.width / 2,
                                            y: defenderRect.top + defenderRect.height / 2
                                        },
                                        attackerDamage: attackerDmg,
                                        defenderDamage: defenderDmg
                                    });

                                    // Delay action resolution to let challenge animation play fully (1800ms),
                                    // then sync state so PlayArea can detect removed cards and trigger banish animation
                                    setTimeout(async () => {
                                        await gameEngine.turnManager.resolveAction({
                                            type: ActionType.Challenge,
                                            playerId: gameEngine.humanController.id,
                                            cardId: challenger.instanceId,
                                            targetId
                                        });
                                        addLogEntry({
                                            category: LogCategory.COMBAT,
                                            message: `${challenger.fullName || challenger.name} challenged ${targetCard.fullName || targetCard.name}!`,
                                            details: {}
                                        });
                                        setEngineState(gameEngine.stateManager.clone().state);
                                    }, 1900); // Wait for challenge animation (1800ms) + buffer
                                } else {
                                    // Fallback if positions can't be found
                                    gameEngine.turnManager.resolveAction({
                                        type: ActionType.Challenge,
                                        playerId: gameEngine.humanController.id,
                                        cardId: challenger.instanceId,
                                        targetId
                                    });
                                    addLogEntry({
                                        category: LogCategory.COMBAT,
                                        message: `${challenger.fullName || challenger.name} challenged!`,
                                        details: {}
                                    });
                                    setEngineState(gameEngine.stateManager.clone().state);
                                }
                            } catch (error) {
                                console.error('Challenge failed:', error);
                            }
                        } else {
                            setPlayAreaMenuCard(null);
                        }
                    }}
                    availableInk={yourPlayer.inkwell?.filter(c => c.ready).length || 0}
                    abilityProblem={abilityIndex => {
                        // Ask about the engine's own cards: the ones here are copies from the last render
                        const player = gameEngine?.stateManager.getPlayer(gameEngine.humanController.id);
                        const card = gameEngine && Object.values(gameEngine.stateManager.state.players)
                            .flatMap(p => p.play).find(c => c.instanceId === playAreaMenuCard.instanceId);
                        return gameEngine && player && card ? abilityProblem(gameEngine.turnManager, player, card, abilityIndex) : null;
                    }}
                    onBoost={async () => {
                        if (gameEngine && playAreaMenuCard) {
                            const booster = playAreaMenuCard;
                            setPlayAreaMenuCard(null); // Dismiss first

                            try {
                                const player = gameEngine.stateManager.getPlayer(gameEngine.humanController.id);

                                // Find the boost ability index in parsedEffects
                                const boostAbilityIndex = booster.parsedEffects?.findIndex((e: any) =>
                                    e.effects?.some((eff: any) => eff.type === 'boost')
                                ) ?? -1;

                                if (boostAbilityIndex >= 0) {
                                    const success = await gameEngine.turnManager.useAbility(
                                        player,
                                        booster.instanceId,
                                        boostAbilityIndex
                                    );

                                    if (success) {
                                        addLogEntry({
                                            category: LogCategory.ABILITY,
                                            message: `📚 ${booster.fullName || booster.name} used Boost!`,
                                            details: {}
                                        });
                                    }
                                    setEngineState(gameEngine.stateManager.clone().state);
                                } else {
                                    console.error('Could not find Boost ability');
                                }
                            } catch (error) {
                                console.error('Boost failed:', error);
                            }
                        } else {
                            setPlayAreaMenuCard(null);
                        }
                    }}
                    onUseAbility={handleUseAbility}
                    onCancel={() => setPlayAreaMenuCard(null)}
                />
            )}

            {/* Discard Pile Modals */}
            <DiscardPileModal
                cards={yourPlayer?.discard || []}
                label="Your Discard Pile"
                isOpen={playerDiscardModalOpen}
                onClose={() => setPlayerDiscardModalOpen(false)}
                canPlay={card => isYourTurn && !!gameEngine?.turnManager.abilitySystem.playFromDiscard(card)}
                onPlay={card => { setPlayerDiscardModalOpen(false); setActionMenuCard(card); }}
            />
            <DiscardPileModal
                cards={opponent?.discard || []}
                label="Opponent's Discard Pile"
                isOpen={opponentDiscardModalOpen}
                onClose={() => setOpponentDiscardModalOpen(false)}
            />

            {/* Deck Import Modal */}

            <DeckImportModal
                isOpen={deckImportModalOpen}
                onClose={() => {
                    // If closing without import, maybe load defaults?
                    if (!gameInitialized) {
                        initializeGame(); // Load defaults
                        setDeckImportModalOpen(false);
                    }
                }}
                onImport={(d1, d2) => initializeGame(d1, d2)}
            />

            {/* Player Choice Handler */}
            <PlayerChoiceHandler
                choice={currentChoice}
                onResponse={(response) => {
                    console.log('[GamePage] onResponse triggered', response);
                    if (gameEngine) {
                        gameEngine.humanController.submitChoice(response);
                    } else {
                        console.error('[GamePage] gameEngine is null in onResponse!');
                    }
                }}
            />

            {/* Lore Gain Animation */}
            {loreAnimation.show && (
                <LoreGainEffect
                    key={loreAnimation.key}
                    position={loreAnimation.position}
                    amount={loreAnimation.amount}
                    onComplete={() => setLoreAnimation(prev => ({ show: false, amount: 0, position: { x: 0, y: 0 }, key: prev.key }))}
                />
            )}

            {/* Draw Animation */}
            <DrawAnimation
                isActive={drawAnim.active}
                fromRect={drawAnim.from}
                toRect={drawAnim.to}
                onComplete={() => setDrawAnim({ ...drawAnim, active: false })}
            />

            {/* Stat Change Animation */}
            {statAnimation.show && (
                <StatChangeEffect
                    position={statAnimation.position}
                    statType={statAnimation.statType}
                    amount={statAnimation.amount}
                    onComplete={() => setStatAnimation({ show: false, amount: 0, statType: 'strength', position: { x: 0, y: 0 } })}
                />
            )}

            {/* Challenge Animation */}
            {challengeAnimation.show && (
                <ChallengeEffect
                    attackerPosition={challengeAnimation.attackerPos}
                    defenderPosition={challengeAnimation.defenderPos}
                    attackerDamage={challengeAnimation.attackerDamage}
                    defenderDamage={challengeAnimation.defenderDamage}
                    onComplete={() => setChallengeAnimation({ show: false, attackerPos: { x: 0, y: 0 }, defenderPos: { x: 0, y: 0 }, attackerDamage: 0, defenderDamage: 0 })}
                />
            )}

            {/* Ink Animation */}
            {inkAnimation.show && (
                <InkEffect
                    position={inkAnimation.position}
                    cardName={inkAnimation.cardName}
                    playerName={inkAnimation.playerName}
                    onComplete={() => setInkAnimation(prev => ({ ...prev, show: false }))}
                />
            )}


            {/* Animation Demo Modal */}
            {showAnimationDemo && (
                <AnimationDemo onClose={() => setShowAnimationDemo(false)} />
            )}

            {/* Victory Overlay */}
            {engineState?.winnerId && !victoryDismissed && (
                <VictoryOverlay
                    winnerId={engineState.winnerId}
                    currentPlayerId="player1"
                    onDismiss={() => {
                        setVictoryDismissed(true);
                        console.log('Victory overlay dismissed');
                    }}
                    onRestart={handleRestart}
                />
            )}

            {/* Debug Panel - only visible when ?debug=true */}
            {isDebugMode && gameEngine && engineState && (
                <DebugPanel
                    gameEngine={gameEngine}
                    engineState={engineState}
                    onStateChange={(newState) => {
                        console.log('[GamePage] Debug state update');
                        gameEngine.humanController.updateState(newState);
                    }}
                />
            )}
        </div>
    )
}


// Wrapper component with Suspense for useSearchParams
export default function GamePage() {
    return (
        <Suspense fallback={<div className="min-h-screen bg-slate-900 flex items-center justify-center text-white">Loading...</div>}>
            <GamePageInner />
        </Suspense>
    )
}
