import { isUnharmedNow } from './abilities/static-restrictions';
import { moveEffect, shiftedUnder } from './cards-under';
import { expireCostReductions } from './cost-reductions';
import { GameStateManager, PlayerState, drawCard, putCardsOnBottom } from './state';
import { CardInstance, ZoneType, ContinuousEffect, ActionType, GameAction, ChoiceRequest } from './models';
import { GameEvent } from './abilities';
import { AbilitySystemManager } from './abilities/ability-system';
import type { ILogger } from './logger';
import { executeReadyPhase, executeSetPhase, executeDrawPhase, drawCards as drawCardsHelper } from './phases';
import { executeRecalculateEffects, executeResolveEffect } from './effects';
import type { PlayOptions } from './game-actions/play-card-action';
import { executeInkCard, executeQuest, executePlayCard, executeUseAbility, executeSingSong, executeMove, getSingingValue as getSingingValueHelper } from './game-actions';
import { returnTemporaryShifts } from './game-actions/temporary-shift';
import { questProblem } from './game-actions/quest-action';
import { passProblem } from './game-actions/must-act';
import { getValidActions as getValidActionsHelper } from './ai/valid-actions';
import { recordDamage } from './conditions/turn-log';
import { executeChallenge, challengeProblem, checkBanishment as checkBanishmentHelper, banishCard as banishCardHelper, banishLethallyDamaged, whileResolving, triggerBanishEffects as triggerBanishEffectsHelper } from './combat';

// Conditional import for Node.js environment only
let GameLogger: any, LogLevel: any, LogColor: any;
try {
    if (typeof window === 'undefined') {
        const logger = require('./logger');
        GameLogger = logger.GameLogger;
        LogLevel = logger.LogLevel;
        LogColor = logger.LogColor;
    } else {
        throw new Error('Browser environment');
    }
} catch (e) {
    // Browser/JSDOM/Test fallback - implements ILogger interface
    LogLevel = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3, ACTION: 4, EFFECT: 5 };
    LogColor = {};
    GameLogger = class implements ILogger {
        log(level: any, message: string, data?: unknown) { console.log(message, data); }
        debug(message: string, data?: unknown) { console.debug(message, data); }
        info(message: string, data?: unknown) { console.info(message, data); }
        warn(message: string, data?: unknown) { console.warn(message, data); }
        error(message: string, data?: unknown) { console.error(message, data); }
        action(player: string, action: string, details?: string) { console.log('[ACTION]', `${player} ${action}${details ? ': ' + details : ''}`); }
        effect(source: string, effect: string, target?: string) { console.log('[EFFECT]', `${source} -> ${effect}${target ? ' on ' + target : ''}`); }
    };
}


// Re-export ActionType for test compatibility
export { ActionType } from './models';

export enum Phase {
    Beginning = 'Beginning', // Ready, Set, Draw
    Main = 'Main',
    End = 'End'
}

/**
 * TurnManager - Core Game Flow Controller
 * 
 * Manages the game loop, turn sequence, and validates/executes all player actions.
 * Acts as the bridge between player input and game state mutations.
 * 
 * **Responsibilities**:
 * - Turn management (Ready → Set → Draw → Main phases)
 * - Action validation and execution (play, quest, challenge, etc.)
 * - Effect resolution and game rules enforcement
 * - Integration with AbilitySystemManager for triggered abilities
 * 
 * **Key Methods**:
 * - `startGame()` - Initialize game
 * - `startTurn()` - Begin player turn
 * - `resolveAction()` - Execute player actions
 * - `playCard()`, `quest()`, `challenge()` - Core game mechanics
 * - `useAbility()` - Activate card abilities
 * - `passTurn()` - End turn and advance to next player
 */
export class TurnManager {
    game: GameStateManager;
    logger: ILogger;

    // NEW: Integrated ability system (replaces old eventBus, abilityBag, executor)
    abilitySystem: AbilitySystemManager;

    // PHASE 2: Unified player controller registry
    // Maps playerId → PlayerController (bot or human)
    // Executor requests choices through this, doesn't need to know if bot/human
    private playerControllers: Map<string, import('./models').PlayerController> = new Map();

    // Choice handling (legacy - uses ChoiceRequest/ChoiceResponse now)
    private choiceHandlers: Map<string, (choice: ChoiceRequest) => Promise<import('./models').ChoiceResponse>> = new Map();

    constructor(game: GameStateManager, logger?: ILogger) {
        this.game = game;
        this.logger = logger || new GameLogger();
        this.abilitySystem = new AbilitySystemManager(this);
    }

    private logGameState(activePlayerId: string) {
        this.logger.info('=== GAME STATE DUMP ===');
        Object.values(this.game.state.players).forEach(player => {
            const isTurnPlayer = player.id === activePlayerId;
            this.logger.info(`Player: ${player.name} [${player.id}] ${isTurnPlayer ? '(TURN PLAYER)' : ''} `);
            this.logger.info(`  Lore: ${player.lore}/20`);
            this.logger.info(`  Inkwell: ${player.inkwell.length} cards`);
            const handStr = player.hand.map((c, index) => {
                const cardStr = `${c.name} (ID:${c.instanceId})`;
                // Highlight the last card (newest)
                if (index === player.hand.length - 1) {
                    return `${LogColor.FgCyan}${cardStr}${LogColor.Reset}`;
                }
                return cardStr;
            }).join(', ');
            this.logger.info(`  Hand (${player.hand.length}): ${handStr}`);
            this.logger.info(`  Play (${player.play.length}):`);
            player.play.forEach(c => {
                this.logger.info(`    - ${c.name} (ID:${c.instanceId}) [${c.ready ? 'READY' : 'EXERTED'}] Strength:${c.strength} Willpower:${c.willpower} Damage:${c.damage}`);
            });
            if (player.discard.length > 0) {
                const topDiscard = player.discard[player.discard.length - 1];
                this.logger.info(`  Discard Top: ${topDiscard.name}`);
            } else {
                this.logger.info(`  Discard: Empty`);
            }
        });
        this.logger.info('=======================');
    }

    setLogger(logger: ILogger) {
        this.logger = logger;
    }

    // =========================================================================
    // CALLBACK-BASED CHOICE SYSTEM (Simplified)
    // =========================================================================

    /**
     * Register a choice handler callback for a player.
     * Engine doesn't know if it's a bot or human - just calls this callback.
     *  
     * @param playerId - The player ID
     * @param handler - Callback function that handles choice requests
     */
    /**
     * Register a choice handler callback for a player.
     * Engine doesn't know if it's a bot or human - just calls this callback.
     *  
     * @param playerId - The player ID
     * @param handler - Callback function that handles choice requests
     */
    registerChoiceHandler(playerId: string, handler: (request: import('./models').ChoiceRequest) => import('./models').ChoiceResponse | Promise<import('./models').ChoiceResponse>) {
        this.playerControllers.set(playerId, handler as any);
        this.logger.debug(`[TurnManager] Registered choice handler for ${playerId}`);
    }

    /**
     * Request a choice from a player by calling their registered callback.
     * Engine doesn't care if it's bot or human - just invokes the callback.
     * 
     * @param request - The choice request
     * @returns Player's response
     * @throws Error if no handler registered for player
     */
    async requestChoice(request: import('./models').ChoiceRequest): Promise<import('./models').ChoiceResponse> {
        const handler = this.playerControllers.get(request.playerId) as any;

        if (!handler) {
            throw new Error(`[TurnManager] No choice handler registered for player ${request.playerId}`);
        }

        this.logger.debug(`[TurnManager] Routing choice request: ${request.prompt}`);
        const response = await handler(request);
        
        // Emit CARD_CHOSEN event if a card was selected
        for (const selectedId of response.selectedIds) {
            const option = request.options.find(o => o.id === selectedId);
            if (option?.card) {
                await this.abilitySystem.emitEvent(GameEvent.CARD_CHOSEN, {
                    player: this.game.getPlayer(request.playerId),
                    card: option.card,
                    sourceCard: request.source?.card,
                });
            }
        }
        
        return response;
    }

    // =========================================================================

    /**
     * Draw initial 7 cards for a player
     */
    drawStartingHand(player: PlayerState) {
        this.logger.info(`[Setup] ${player.name} drawing starting hand (7 cards)...`);
        for (let i = 0; i < 7; i++) {
            if (player.deck.length > 0) {
                drawCard(player);
            }
        }
    }

    /**
     * Perform mulligan (alter hand)
     * @param player The player performing the mulligan
     * @param cardInstanceIds IDs of cards to put on bottom of deck
     */
    mulligan(player: PlayerState, cardInstanceIds: string[]) {
        if (cardInstanceIds.length === 0) {
            this.logger.info(`[Setup] ${player.name} kept their hand.`);
            return;
        }

        this.logger.info(`[Setup] ${player.name} is mulliganing ${cardInstanceIds.length} cards.`);

        // 1. Put selected cards on bottom of deck. Collect (don't reassign hand) — putCardsOnBottom
        // detaches each from hand and sets card.zone.
        const cardsToMulligan: CardInstance[] = player.hand.filter(card => cardInstanceIds.includes(card.instanceId));

        // Put them on bottom of deck (order doesn't strictly matter as we shuffle after,
        // but rules say put on bottom then draw then shuffle)
        cardsToMulligan.forEach(card => putCardsOnBottom(player, card));

        // 2. Draw back up to 7
        const cardsToDraw = 7 - player.hand.length;
        for (let i = 0; i < cardsToDraw; i++) {
            if (player.deck.length > 0) {
                drawCard(player);
            }
        }

        // 3. Shuffle deck
        this.shuffleDeck(player);

        this.logger.info(`[Setup] ${player.name} completed mulligan. Hand size: ${player.hand.length}`);
    }

    private shuffleDeck(player: PlayerState) {
        player.deck.sort(() => Math.random() - 0.5);
        this.logger.debug(`[Setup] ${player.name} shuffled their deck.`);
    }

    /**
     * Emit a choice request and wait for response
     */
    async emitChoiceRequest(choice: import('./models').ChoiceRequest): Promise<import('./models').ChoiceResponse> {
        const handler = this.choiceHandlers.get(choice.playerId);
        if (!handler) {
            // Fallback: random selection for testing
            this.logger.warn(`[ChoiceSystem] No handler for player ${choice.playerId}, using random selection`);
            return this.makeRandomChoice(choice);
        }

        this.logger.debug(`[ChoiceSystem] Requesting choice from player ${choice.playerId}: ${choice.prompt}`);
        const response = await handler(choice);
        
        // Emit CARD_CHOSEN event if a card was selected
        for (const selectedId of response.selectedIds) {
            const option = choice.options.find(o => o.id === selectedId);
            if (option?.card) {
                await this.abilitySystem.emitEvent(GameEvent.CARD_CHOSEN, {
                    player: this.game.getPlayer(choice.playerId),
                    card: option.card,
                    sourceCard: choice.source?.card,
                });
            }
        }
        
        return response;
    }

    /**
     * Make a random choice (fallback when no handler registered)
     */
    private makeRandomChoice(choice: ChoiceRequest): import('./models').ChoiceResponse {
        const count = Math.min(choice.max || 1, choice.options.length);
        const selected = choice.options
            .sort(() => Math.random() - 0.5)
            .slice(0, count)
            .map((opt: any) => opt.id);

        this.logger.debug(`[ChoiceSystem] Random choice made: ${selected.join(', ')}`);

        return {
            requestId: choice.id,
            playerId: choice.playerId,
            selectedIds: selected,
            timestamp: Date.now()
        };
    }

    /**
     * Player chooses which queued ability to resolve (The Bag - Rule 8.7.4)
     * For now, defaults to random choice. Can be enhanced with UI later.
     */
    private async chooseQueuedAbility(player: any, abilities: any[]): Promise<any> {
        // For testing/AI: choose randomly
        // In a real game: present UI to player
        const randomIndex = Math.floor(Math.random() * abilities.length);
        const chosen = abilities[randomIndex];

        this.logger.debug(`[AbilityQueue] ${player.name} choosing ability: ${chosen.card.name}`);
        return chosen;
    }

    /**
     * Initialize and start a new game
     * 
     * Registers all cards currently in play with the ability system and begins
     * the first turn for the starting player.
     * 
     * @param startingPlayerId - ID of the player who goes first
     */
    async startGame(startingPlayerId: string): Promise<void> {
        this.game.state.turnPlayerId = startingPlayerId;
        this.game.state.turnCount = 1;
        this.logger.info(`Game Started. Starting Player: ${startingPlayerId}`);

        // Register all cards already in play with the ability system
        Object.values(this.game.state.players).forEach(player => {
            player.play.forEach(card => {
                if (this.abilitySystem) {
                    this.abilitySystem.registerCard(card);
                }
            });
        });

        await this.startTurn(startingPlayerId);
    }

    /**
     * Begin a new turn for the specified player
     * 
     * Executes the turn sequence: Ready Phase → Set Phase → Draw Phase → Main Phase.
     * Resets turn-specific flags, clears turn history, and expires temporary effects.
     * Every step waits for what it triggers, the players' choices included, before the next begins.
     * 
     * @param playerId - ID of the player whose turn is starting
     */
    async startTurn(playerId: string): Promise<void> {
        this.game.state.turnPlayerId = playerId;
        this.game.state.phase = Phase.Beginning;
        this.logger.info(`Turn ${this.game.state.turnCount}: Player ${playerId}`);
        this.logGameState(playerId);

        const player = this.game.getPlayer(playerId);

        // Initialize turn history for tracking zone changes
        if (!this.game.state.turnHistory) {
            this.game.state.turnHistory = {
                zoneChanges: [],
                cardsPlacedUnder: []
            };
        } else {
            this.game.state.turnHistory.zoneChanges = [];
            this.game.state.turnHistory.cardsPlacedUnder = [];
        }

        // Reset turn flags
        player.inkedThisTurn = false;
        player.additionalInks = 0;
        player.additionalInksUsed = 0;

        await this.settle();

        for (const step of [executeReadyPhase, executeSetPhase, executeDrawPhase]) {
            await step(this, player);
            await this.settle();
        }

        this.game.state.phase = Phase.Main;
    }

    /** Between two steps of a turn: wait for everything still resolving, and banish what is left with lethal damage. */
    private async settle(): Promise<void> {
        await this.abilitySystem.settled();
        await banishLethallyDamaged(this);
        await this.abilitySystem.settled();
    }

    /**
     * Draw specific number of cards for a player
     * Generic helper for effects (like "Draw 2 cards")
     */
    public async drawCards(playerId: string, amount: number) {
        await drawCardsHelper(this, playerId, amount);
    }

    /**
     * Execute a player action during their Main Phase
     * 
     * Routes the action to the appropriate handler based on action type.
     * Validates that the action is taken during the Main Phase and by the active player.
     * Recalculates game effects after successful actions.
     * 
     * @param action - The game action to execute
     * @returns True if the action was successfully executed, false otherwise
     */
    /**
     * Helper to safely add an active effect and immediately recalculate state.
     * Use this instead of modifying activeEffects directly to prevent sync bugs.
     */
    public addActiveEffect(effect: ContinuousEffect) {
        // "When you shift a character on top of her, this character gains …": the one on top has it
        const inPlay = Object.values(this.game.state.players).flatMap(p => p.play);
        for (const top of inPlay) moveEffect(effect, shiftedUnder(top), top);
        // Needed to know when it ends; most handlers leave them out
        effect.sourcePlayerId ??= Object.values(this.game.state.players).find(p =>
            [p.play, p.play.flatMap(shiftedUnder), p.discard, p.hand, p.inkwell, p.deck, p.resolving ?? []].some(zone => zone.some(c => c.instanceId === effect.sourceCardId)))?.id;
        effect.addedOnTurn ??= this.game.state.turnCount;
        this.game.state.activeEffects.push(effect);
        this.recalculateEffects();
    }

    /** "During their next turn": it ends with the next turn of whoever it affects, not with this one. */
    private endsWithTurnOf(effect: ContinuousEffect, player: PlayerState): boolean {
        if ((effect.duration as string) !== 'next_turn' || effect.addedOnTurn === this.game.state.turnCount) return false;
        const ids = [effect.targetCardIds, (effect as any).targetCardId, effect.targetPlayerIds].flat().filter(Boolean);
        return ids.includes(player.id) || player.play.some(c => ids.includes(c.instanceId))
            // It has left play
            || (!effect.targetPlayerIds && !Object.values(this.game.state.players).some(p => p.play.some(c => ids.includes(c.instanceId))));
    }

    private isActing = false;

    /**
     * Take a player's action, and wait until everything it set off is over. While a player is still
     * answering a choice, nobody can take another one; they can only concede.
     */
    public async resolveAction(action: GameAction): Promise<boolean> {
        if (action.type === ActionType.Concede) return this.takeAction(action);
        if (this.isActing) {
            this.logger.debug('Another action is still being resolved');
            return false;
        }
        this.isActing = true;
        try {
            const result = await whileResolving(this, () => this.takeAction(action));
            await this.abilitySystem.settled();
            // Who has the lore may win because Donald Duck - Flustered Sorcerer has left play
            const { winnerId, players, turnPlayerId } = this.game.state;
            if (!winnerId) {
                Object.values(players).sort((a, b) => Number(b.id === turnPlayerId) - Number(a.id === turnPlayerId))
                    .some(player => this.checkWinCondition(player as PlayerState));
            }
            return result;
        } finally {
            this.isActing = false;
        }
    }

    private async takeAction(action: GameAction): Promise<boolean> {
        console.log(`[DEBUG-SERVER] resolveAction called: ${action.type} from ${action.playerId}`);
        if (this.game.state.phase !== Phase.Main) {
            this.logger.debug('Actions can only be taken during Main Phase');
            return false;
        }

        if (action.playerId !== this.game.state.turnPlayerId) {
            this.logger.debug('Not your turn!');
            return false;
        }

        const player = this.game.getPlayer(action.playerId);

        let result = false;
        switch (action.type) {
            case ActionType.PlayCard:
                // Ensure targetId is in payload if provided in action
                if (action.targetId && (!action.payload || !action.payload.targetId)) {
                    action.payload = action.payload || {};
                    action.payload.targetId = action.targetId;
                }
                // Ensure modalChoice is in payload if provided in action
                if (action.modalChoice !== undefined) {
                    action.payload = action.payload || {};
                    action.payload.modalChoice = action.modalChoice;
                }

                result = await this.playCard(player, action.cardId!, action.singerId, action.shiftTargetId, action.targetId, action.payload, action.singerIds);
                break;

            case ActionType.InkCard:
                result = this.inkCard(player, action.cardId!);
                break;

            case ActionType.Quest:
                result = await this.quest(player, action.cardId!, action.payload);
                break;

            case ActionType.Challenge:
                result = await this.challenge(player, action.cardId!, action.targetId!, action.payload);
                break;

            case ActionType.UseAbility:
                // Ensure targetId is in payload if provided in action
                if (action.targetId && (!action.payload || !action.payload.targetId)) {
                    action.payload = action.payload || {};
                    action.payload.targetId = action.targetId;
                }
                result = await this.useAbility(player, action.cardId!, action.abilityIndex!, action.payload);
                break;

            case ActionType.SingSong:
                result = action.singerIds?.length
                    ? await this.playCard(player, action.cardId!, undefined, undefined, undefined, action.payload, action.singerIds)
                    : await this.singSong(player, action.cardId!, action.singerId!, action.payload);
                break;

            case ActionType.Move:
                result = await executeMove(this, player, action.cardId!, action.destinationId!);
                break;

            case ActionType.Concede:
                result = this.concede(player);
                break;

            case ActionType.PassTurn:
                result = await this.passTurn(player.id, action.payload);
                break;
            default:
                this.logger.debug('Action not implemented yet:', action.type);
                return false;
        }

        if (result) {
            this.recalculateEffects();
        }
        return result;
    }

    /**
     * Move a card from hand to inkwell
     * 
     * Players may ink one card per turn to increase their available resources.
     * The card must be inkable (have the inkwell symbol) or be a non-character card.
     * 
     * @param player - The player inking the card
     * @param cardId - Instance ID of the card to ink
     * @returns True if successfully inked, false if already inked this turn or card not found
     */
    public inkCard(player: PlayerState, cardId: string): boolean {
        return executeInkCard(this, player, cardId);
    }

    /**
     * Play a card from hand onto the field
     * 
     * Handles characters, items, actions, and locations. Validates costs (ink, exert, singers),
     * processes shift mechanics, handles targeted abilities on play, and registers the card
     * with the ability system.
     * 
     * @param player - The player playing the card
     * @param cardId - Instance ID of the card to play
     * @param singerId - Optional: ID of character singing this card (for songs)
     * @param shiftTargetId - Optional: ID of character to shift onto
     * @param targetId - Optional: ID of target for on-play abilities
     * @param payload - Optional: Additional data (modal choices, discards, etc.)
     * @param singerIds - Optional: Array of singer IDs for multi-singer songs
     * @param options - Optional: how an effect plays it
     * @returns True if card was successfully played, false otherwise
     */
    public async playCard(player: PlayerState, cardId: string, singerId?: string, shiftTargetId?: string, targetId?: string, payload?: any, singerIds?: string[], options?: PlayOptions): Promise<boolean> {
        return whileResolving(this, () => executePlayCard(this, player, cardId, singerId, shiftTargetId, targetId, payload, singerIds, options));
    }

    public async quest(player: PlayerState, cardId: string, payload?: any): Promise<boolean> {
        return whileResolving(this, () => executeQuest(this, player, cardId, payload));
    }

    /**
     * Checks if a player has met the victory condition (>= 20 Lore)
     */
    public checkWinCondition(player: PlayerState): boolean {
        if (player.lore >= player.loreGoal) {
            this.logger.info(`[${player.name}] WINS THE GAME!`);
            this.game.state.winnerId = player.id;
            return true;
        }
        return false;
    }

    /**
     * Challenge an opponent's character in combat
     * 
     * Validates challenge rules: attacker must be ready and dry (unless Rush), target must be exerted
     * (unless attacker can challenge ready), handles Bodyguard and Evasive keywords. Deals simultaneous
     * damage and applies Challenger bonus.
     * 
     * @param player - The player initiating the challenge
     * @param attackerId - Instance ID of the attacking character
     * @param targetId - Instance ID of the target character
     * @param payload - Optional: Additional data for challenge effects
     * @returns True if challenge was successful, false if invalid
     */
    public async challenge(player: PlayerState, attackerId: string, targetId: string, payload?: any): Promise<boolean> {
        return whileResolving(this, () => executeChallenge(this, player, attackerId, targetId, payload));
    }

    public async checkBanishment(player: PlayerState, card: CardInstance, banisher?: CardInstance) {
        await checkBanishmentHelper(this, player, card, banisher);
    }

    private async banishCard(player: PlayerState, card: CardInstance, banisher?: CardInstance) {
        await banishCardHelper(this, player, card, banisher);
    }

    private async triggerBanishEffects(card: CardInstance, banisher?: CardInstance) {
        await triggerBanishEffectsHelper(this, card, banisher);
    }

    /**
     * Activate a card's ability during the player's turn
     * 
     * Validates ability type (activated or start-of-turn), checks if already used this turn (infinite loop
     * protection), validates and pays costs (exert, ink, discard, banish), then executes the ability effect.
     * 
     * **IMPORTANT**: This method includes critical infinite loop protection added to fix the Elsa bug.
     * It checks both `effect.trigger` AND `effect.type` for 'activated' since abilities can be represented
     * either way depending on the parser.
     * 
     * @param player - The player using the ability
     * @param cardId - Instance ID of the card with the ability
     * @param abilityIndex - Index of the ability in the card's parsedEffects array
     * @param payload - Optional: Additional data (discard choices, targets, etc.)
     * @returns True if ability was successfully activated, false if invalid or costs couldn't be paid
     */
    public async useAbility(player: PlayerState, cardId: string, abilityIndex: number, payload?: any): Promise<boolean> {
        return whileResolving(this, () => executeUseAbility(this, player, cardId, abilityIndex, payload));
    }

    public concede(player: PlayerState): boolean {
        this.logger.info(player.name, `Conceded the game`);
        const opponentId = Object.keys(this.game.state.players).find(id => id !== player.id);
        if (opponentId) {
            const opponent = this.game.getPlayer(opponentId);
            this.logger.info(opponent.name, `WINS THE GAME!`);
            this.game.state.winnerId = opponentId;
        }
        return true;
    }

    /**
     * Sing a song using a character
     */
    public async singSong(player: PlayerState, songId: string, singerId: string, payload?: any): Promise<boolean> {
        return whileResolving(this, () => executeSingSong(this, player, songId, singerId, payload));
    }

    /** Can this character challenge that card right now? The same check the challenge itself makes. */
    public canChallenge(attacker: CardInstance, target: CardInstance): boolean {
        return !challengeProblem(this, attacker, target);
    }

    /** Why this character can't quest right now, or undefined if it can. */
    public questProblem(card: CardInstance): string | undefined {
        return questProblem(this, card);
    }

    /** Why this player can't end their turn yet ("must challenge if able"), or undefined if they can. */
    public passProblem(playerId: string): string | undefined {
        return passProblem(this, playerId);
    }

    /**
     * Get the effective singing value of a character (Cost or Singer value).
     * Handles both 'keyword' type effects (parsed by keyword parser) and 'static' type effects
     * (parsed by ability parser for specific abilities like "Singer 6").
     * @param character The character instance to check.
     * @returns The singing value (max of cost or Singer value).
     */
    public getSingingValue(character: CardInstance): number {
        // "Chosen character counts as having +3 cost to sing songs this turn"
        const extra = (this.game.state.activeEffects as any[])
            .filter(e => e.modificationType === 'modify_sing_cost' && e.targetCardIds?.includes(character.instanceId))
            .reduce((sum, e) => sum + (e.params?.amount ?? 0), 0);
        return Math.max(getSingingValueHelper(character), this.abilitySystem.getGrantedSinger(character))
            + extra + this.abilitySystem.getSingingBonus(character);
    }

    public trackZoneChange(card: CardInstance, fromZone: ZoneType, toZone: ZoneType) {
        if (!this.game.state.turnHistory) {
            this.game.state.turnHistory = { zoneChanges: [] };
        }

        this.game.state.turnHistory.zoneChanges.push({
            cardId: card.instanceId,
            fromZone,
            toZone,
            playerId: card.ownerId,
            turnNumber: this.game.state.turnCount
        });

        this.logger.debug(`[Zone Change Tracked] ${card.name}: ${fromZone} → ${toZone}`);
    }



    private hasSubtypeInPlay(player: PlayerState, subtype: string): boolean {
        return player.play.some(card =>
            card.subtypes && card.subtypes.includes(subtype)
        );
    }

    /**
     * Validate if a target can be chosen by the source player (checks Ward)
     */
    private validateTarget(target: CardInstance, sourcePlayerId: string): boolean {
        // Ward: Opponents can't choose this character except to challenge
        // Note: We only check Ward if the target is an opponent's character
        if (target.meta?.hasWard && target.ownerId !== sourcePlayerId) {
            this.logger.debug(`[Ward] Cannot target ${target.name} because it has Ward.`);
            return false;
        }
        return true;
    }

    /**
     * Execute an ability effect on the game state
     * 
     * Central dispatcher for all game effects. Routes to the new AST-based executor when available,
     * otherwise handles legacy effect format. Supports AoE effects, conditional effects, and complex
     * multi-step abilities.
     * 
     * **Implementation Note**: This is a large ~2700 line method that handles many effect types.
     * Consider refactoring into smaller, specialized handlers in future iterations.
     * 
     * @param player - The player executing the effect (usually the card owner)
     * @param effect - The effect to execute (EffectAST or legacy format)
     * @param sourceCard - Optional: The card that is the source of this effect
     * @param targetCard - Optional: The target card for targeted effects
     * @param payload - Optional: Additional context (modal choices, selected cards, etc.)
     */
    public async resolveEffect(player: PlayerState, effect: any, sourceCard?: CardInstance, targetCard?: CardInstance, payload?: any) {
        return executeResolveEffect(this, player, effect, sourceCard, targetCard, payload);
    }
    /**
     * Deal damage to one card, after Resist and prevention. It does not banish: effects use
     * `dealDamage` (combat/deal-damage.ts), which does.
     * @returns the damage actually dealt.
     */
    public applyDamage(player: PlayerState, card: CardInstance, amount: number, sourceId?: string, ignoresResist = false): number {
        if (!(amount > 0) || this.abilitySystem.isRestricted('be_dealt_damage', card) || isUnharmedNow(this.game.state, card)) return 0;

        let finalAmount = amount;

        // Check Resist - use getModifiedResist to include dynamically granted Resist (e.g., from "I'm Still Here")
        const resistAmount = ignoresResist ? 0 : this.abilitySystem.getModifiedResist(card, player);
        this.logger.debug(`[TurnManager] applyDamage: resistAmount=${resistAmount}`);
        if (resistAmount > 0) {
            finalAmount = Math.max(0, finalAmount - resistAmount);
            this.logger.effect(player.name, 'Resist', `Reduces damage by ${resistAmount}`, {
                type: 'resist',
                card: card,
                originalAmount: amount,
                reducedAmount: finalAmount,
                resistAmount: resistAmount
            });
        }

        // Check Damage Shields
        if (card.damageShields && card.damageShields.length > 0) {
            // Process shields
            // Currently only Rapunzel's "prevent all damage" exists
            const shieldIndex = card.damageShields.findIndex(s => s.amount === 'all');
            if (shieldIndex !== -1) {
                const shield = card.damageShields[shieldIndex];
                this.logger.info(player.name, `Damage prevented by shield on ${card.name}`);
                finalAmount = 0;

                // Consume shield if usage is 'next_time'
                if (shield.usage === 'next_time') {
                    card.damageShields.splice(shieldIndex, 1);
                }
            }
        }

        if (finalAmount > 0 && this.abilitySystem.preventsFirstDamage(card)) {
            this.logger.effect(player.name, 'Prevented', `${card.name} takes no damage`);
            finalAmount = 0;
        }

        const instead = finalAmount > 0 && this.abilitySystem.takesDamageOf(card);
        if (instead) { // damage counters are put on it, which is not dealing damage; lethal ones count when the action is over
            instead.damage += finalAmount;
            recordDamage(this, instead, finalAmount);
            this.logger.effect(player.name, 'Damage', `${instead.name} took ${finalAmount} damage for ${card.name}`);
            return 0;
        }

        if (finalAmount > 0) {
            card.damage += finalAmount;
            this.logger.effect(player.name, 'Damage', `${card.name} took ${finalAmount} damage`, {
                type: 'damage_application',
                card: card,
                amount: finalAmount,
                sourceId: sourceId
            });

            // Emit CARD_DAMAGED event
            this.abilitySystem.emitEvent(GameEvent.CARD_DAMAGED, {
                event: GameEvent.CARD_DAMAGED,
                card: card,
                player: player,
                amount: finalAmount,
                sourceId: sourceId,
                timestamp: Date.now()
            });

            // Emit CHARACTER_DAMAGED if it's a character
            if (card.type === 'Character') {
                this.abilitySystem.emitEvent(GameEvent.CHARACTER_DAMAGED, {
                    event: GameEvent.CHARACTER_DAMAGED,
                    card: card,
                    player: player,
                    amount: finalAmount,
                    sourceId: sourceId,
                    timestamp: Date.now()
                });
            }
        }
        return finalAmount;
    }

    /**
     * Recalculate all active continuous effects on cards
     * 
     * Resets all cards to their base stats, then reapplies static abilities and continuous effects.
     * Called after any action that might change the board state. Runs in two passes:
     * - Pass 1: Reset all stats and keywords to base values
     * - Pass 2: Apply all active effects and static abilities
     * 
     * **Performance Note**: This method iterates over all cards in play multiple times.
     * For large board states, consider caching or incremental updates.
     */
    public recalculateEffects() {
        executeRecalculateEffects(this);
    }

    /**
     * End the current player's turn and begin the next player's turn
     * 
     * Triggers end-of-turn effects, cleans up temporary effects and abilities,
     * increments turn counter, and starts the next player's turn sequence.
     * 
     * @param playerId - ID of the player passing their turn
     * @param payload - Optional: Additional data for end-of-turn effects
     * @returns True if turn was successfully passed, false if it can't end yet (passProblem says why)
     */
    public async passTurn(playerId: string, payload?: any): Promise<boolean> {
        const player = this.game.getPlayer(playerId);
        if (!player || this.game.state.phase !== Phase.Main || playerId !== this.game.state.turnPlayerId) return false;
        const problem = this.passProblem(playerId);
        if (problem) {
            this.logger.warn(`[${player.name}] ${problem}`);
            return false;
        }

        this.game.state.phase = Phase.End; // From here on no action is accepted
        await this.abilitySystem.emitEvent(GameEvent.TURN_END, {
            event: GameEvent.TURN_END,
            player: player,
            timestamp: Date.now()
        });
        await this.settle();
        await returnTemporaryShifts(this, player);
        await this.settle();
        expireCostReductions(player);

        this.logger.info('System', 'Turn ended');

        // Cleanup end of turn effects
        this.game.state.activeEffects = this.game.state.activeEffects.filter(e =>
            !this.endsWithTurnOf(e, player) &&
            e.duration !== 'until_end_of_turn' &&
            (e.duration as string) !== 'turn' &&
            (e.duration as string) !== 'this_turn'
        );
        await this.settle();

        // Reset revealed hands
        Object.values(this.game.state.players).forEach(p => {
            p.handRevealed = false;
            p.hand.forEach(c => {
                if (c.revealed) c.revealed = false;
            });
        });

        // Cleanup turn-based abilities (remove temporary ability listeners)
        if (this.abilitySystem) {
            this.abilitySystem.cleanupTurnBasedAbilities();
        }

        // Switch turn
        const playerIds = Object.keys(this.game.state.players);
        const currentIndex = playerIds.indexOf(this.game.state.turnPlayerId);
        const nextIndex = (currentIndex + 1) % playerIds.length;
        const nextPlayerId = playerIds[nextIndex];

        this.game.state.turnCount++;
        await this.startTurn(nextPlayerId);
        return true;
    }
    /**
     * Get all valid actions available to a player
     * 
     * Generates the list of legal actions the player can take based on current game state.
     * Used by AI bots to determine available moves. Validates costs, restrictions, and game rules.
     * 
     * @param playerId - ID of the player to get actions for
     * @returns Array of valid GameActions
     */
    getValidActions(playerId: string): GameAction[] {
        return getValidActionsHelper(this, playerId);
    }

    /**
     * @deprecated Use abilitySystem.resolveQueuedAbilities() instead
     * Resolve The Bag (triggered abilities)
     * Follows Lorcana rules: active player chooses resolution order
     * 
     * This method is kept for backward compatibility but is no longer used.
     * The new AbilitySystemManager handles all triggered ability resolution.
     */
    private async resolveBag(activePlayer: PlayerState) {
        // This method is deprecated and no longer called
        // All ability resolution now happens through AbilitySystemManager
        this.logger.warn('[DEPRECATED] resolveBag called - use abilitySystem.resolveQueuedAbilities instead');
    }
}
