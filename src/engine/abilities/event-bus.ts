/**
 * Event Bus
 * 
 * Central event system for the game engine.
 * Abilities register as listeners for specific events,
 * and the bus notifies them when events occur.
 */

import { GameEvent, EventContext, AbilityListener } from './events';
import { AbilityDefinition, TriggeredAbility } from './types';
import { matchesFilter } from './card-filter';
import { evaluateLegacyCondition, LegacyContext } from '../conditions/legacy';

export class EventBus {
    private listeners: Map<GameEvent, Set<AbilityListener>> = new Map();

    constructor() {
        // Initialize listener sets for all events
        Object.values(GameEvent).forEach(event => {
            this.listeners.set(event, new Set());
        });
    }

    /**
     * Register an ability to listen for events
     */
    register(ability: AbilityDefinition, card: any): void {
        if (ability.type !== 'triggered') {
            return; // Only triggered abilities listen to events
        }

        const triggeredAbility = ability as TriggeredAbility;

        const listener: AbilityListener = {
            ability,
            card,

            shouldTrigger(context: EventContext): boolean {
                // Check if event matches
                if (context.event !== triggeredAbility.event) {
                    return false;
                }

                // Check trigger filter
                if (triggeredAbility.triggerFilter) {
                    const filter = triggeredAbility.triggerFilter;

                    // Check target filter (e.g., "this character is challenged")
                    if (filter.target === 'self') {
                        if (context.card !== this.card) {
                            return false;
                        }
                    }

                    // Check self filter (e.g., "whenever this character quests")
                    // This checks if the SOURCE card of the event is this ability's card
                    if (filter.self === true) {
                        // The sourceCard could be context.sourceCard or context.card depending on event type
                        const eventSourceCard = context.sourceCard || context.card;
                        if (eventSourceCard !== this.card) {
                            return false;
                        }
                    }

                    // Check notSelf filter (e.g., "whenever another character...")
                    if (filter.notSelf === true) {
                        const eventSourceCard = context.sourceCard || context.card;
                        if (eventSourceCard === this.card) {
                            return false;
                        }
                    }

                    // ===== CRITICAL FIX: Check mine/opponent filters =====
                    // "Whenever YOU play" = filter.mine: true
                    // "Whenever an opponent plays" = filter.opponent: true
                    if (filter.mine !== undefined || filter.opponent !== undefined || filter.opposing !== undefined) {
                        // context.player = the player who triggered this event (played the card, etc.)
                        // this.card.ownerId = the player who owns the card with this ability
                        if (context.player && this.card.ownerId) {
                            const isSamePlayer = context.player.id === this.card.ownerId;

                            // filter.mine means "only trigger for my actions"
                            if (filter.mine && !isSamePlayer) {
                                return false;
                            }

                            // filter.opponent means "only trigger for opponent's actions"
                            if ((filter.opponent || filter.opposing) && isSamePlayer) {
                                return false;
                            }
                        }
                    }

                    // "Whenever THEY draw a card" (Diablo) / "whenever YOU …": whose event it is.
                    if (filter.player && context.player) {
                        const isMine = context.player.id === this.card.ownerId;
                        if (filter.player === 'opponent' && isMine) return false;
                        if (filter.player === 'self' && !isMine) return false;
                    }

                    // "Whenever an opponent draws a card DURING THEIR TURN" (Ink Amplifier).
                    if (filter.active_turn && context.player
                        && context.gameState?.state?.turnPlayerId !== context.player.id) {
                        return false;
                    }

                    // Card predicates use the same canonical matcher as effect targeting.
                    // Event-specific keys stay here; duplicating card matching in the bus
                    // made trigger filters drift from every other engine path.
                    // Zone-transition keys ("…returned to your hand FROM PLAY"): the parser puts
                    // fromZone/toZone on the filter, and the event carries where the card came
                    // from and went to. These distinguish a bounce (from play) from a discard
                    // return — without them, Merlin would fire on discard returns and Fix-It
                    // Felix on play bounces. Compared explicitly here; not card properties, so
                    // they must be kept OUT of the card matcher below.
                    if (filter.fromZone && context.fromZone !== filter.fromZone) {
                        return false;
                    }
                    if (filter.toZone && context.toZone !== filter.toZone) {
                        return false;
                    }

                    // Move-to-location keys (Sugar Rush Speedway: "move a character HERE from a
                    // location"). `destination: 'self'` = the ability's card IS the destination
                    // location; `sourceType: 'location'` = the character came from another
                    // location (not from play). Compared against the event's destinationLocation/
                    // sourceType; not card properties, so kept OUT of the card matcher.
                    if (filter.destination === 'self') {
                        // The destination is a location (A3 moves) or a host card (A4 put-under).
                        const dest = context.destinationLocation ?? context.destinationCard;
                        if (!dest || dest.instanceId !== this.card.instanceId) {
                            return false;
                        }
                    }
                    if (filter.sourceType && context.sourceType !== filter.sourceType) {
                        return false;
                    }
                    // "…under one of your CHARACTERS or LOCATIONS" (Webby's Diary): gate on the
                    // host's type. Compared against the destination host, not context.card.
                    if (filter.destinationType) {
                        const host = context.destinationCard ?? context.card;
                        const wanted = Array.isArray(filter.destinationType)
                            ? filter.destinationType
                            : [filter.destinationType];
                        if (!host || !wanted.includes(host.type)) {
                            return false;
                        }
                    }

                    const {
                        target: _target,
                        self: _self,
                        notSelf: _notSelf,
                        mine: _mine,
                        opponent: _opponent,
                        opposing: _opposing,
                        source: _source,
                        targetOwner: _targetOwner,
                        condition: _condition,
                        player: _player,
                        active_turn: _activeTurn,
                        fromZone: _fromZone,
                        toZone: _toZone,
                        destination: _destination,
                        sourceType: _sourceType,
                        destinationType: _destinationType,
                        ...cardFilter
                    } = filter;
                    if (Object.keys(cardFilter).length > 0 && !matchesFilter(
                        context.card,
                        cardFilter,
                        { player: { id: this.card.ownerId }, card: this.card }
                    )) {
                        return false;
                    }

                    if (filter.maxCostPaid !== undefined) {
                        const costPaid = context.costPaid ?? context.card?.cost;
                        if (typeof costPaid !== 'number' || costPaid > filter.maxCostPaid) return false;
                    }

                    // "...quests WHILE AT A LOCATION", "...WHILE THIS CHARACTER IS EXERTED".
                    // Accepts both the bare string and the object form the parser emits.
                    if (filter.condition
                        && !evaluateLegacyCondition(filter.condition, conditionContext(context, this.card))) {
                        return false;
                    }

                    // ===== NEW: Check target owner (e.g., "whenever one of your characters is banished") =====
                    if (filter.targetOwner) {
                        // For card events (played, banished), context.card IS the target
                        // For interaction events, context.targetCard might be used
                        const targetCard = context.targetCard || context.card;

                        if (targetCard && this.card.ownerId) {
                            const isMyCard = targetCard.ownerId === this.card.ownerId;

                            if (filter.targetOwner === 'self' && !isMyCard) {
                                return false;
                            }
                            if (filter.targetOwner === 'opponent' && isMyCard) {
                                return false;
                            }
                        }
                    }

                    // Check isShiftOnSelf filter (e.g. Meilin Lee, Ming Lee)
                    if (filter.isShiftOnSelf) {
                        if (!context.wasShifted || context.card !== this.card) {
                            return false;
                        }
                    }
                }

                // "At the start/end of YOUR turn": these events fire for both players' turns, and many
                // parsed abilities don't carry a during_your_turn condition.
                if ((triggeredAbility.event === GameEvent.TURN_START || triggeredAbility.event === GameEvent.TURN_END)
                    && /\bat the (?:start|end) of your turn\b/i.test(triggeredAbility.rawText || '')
                    && context.player && context.player.id !== this.card.ownerId) {
                    return false;
                }

                // ===== AUTOMATIC SELF-FILTER FOR COMMON PATTERNS =====
                // Many patterns are missing explicit triggerFilter but their rawText
                // clearly indicates they should only trigger for this specific card.
                // This catches those cases automatically.
                if (!triggeredAbility.triggerFilter || !triggeredAbility.triggerFilter.target) {
                    const rawText = (triggeredAbility.rawText || '').toLowerCase();
                    const eventSourceCard = context.sourceCard || context.card;

                    // "When you play this character" - only trigger when THIS card is played
                    // (The ability's name may come first: "STAY CLOSE When you play this character".)
                    if (triggeredAbility.event === GameEvent.CARD_PLAYED &&
                        rawText.match(/\bwhen\s+you\s+play\s+this\s+(character|card|item|action|location)/)) {
                        if (eventSourceCard !== this.card) {
                            return false;
                        }
                    }

                    // A trigger the parser misread as "a card is played" ("When this character is
                    // challenged and banished", "Whenever this character quests"). Firing on every
                    // card played is worse than not firing, and can loop forever.
                    if (triggeredAbility.event === GameEvent.CARD_PLAYED &&
                        rawText.match(/^(when|whenever|while|during|once|⟳)/) &&
                        !rawText.replace(/\([^)]*\)/g, '').match(/\bplay(s|ed)?\b/)) {
                        return false;
                    }

                    // "Whenever this character sings a song" belongs only to the singer,
                    // not every card with a singing trigger already on the board.
                    if (triggeredAbility.event === GameEvent.CARD_SINGS_SONG &&
                        rawText.match(/whenever this character sings a song/)) {
                        if (eventSourceCard !== this.card) {
                            return false;
                        }
                    }

                    // "Whenever this character quests" - only trigger when THIS card quests
                    if (triggeredAbility.event === GameEvent.CARD_QUESTED &&
                        rawText.match(/whenever (this character|he|she|they) quests?/)) {
                        if (eventSourceCard !== this.card) {
                            return false;
                        }
                    }

                    // "When this character is banished" - only trigger when THIS card is banished
                    if (triggeredAbility.event === GameEvent.CARD_BANISHED &&
                        rawText.match(/when this (character|card|item) is banished/)) {
                        if (eventSourceCard !== this.card) {
                            return false;
                        }
                    }

                    // "When this character is challenged" - only trigger when THIS card is challenged
                    if (triggeredAbility.event === GameEvent.CARD_CHALLENGED &&
                        rawText.match(/when this (character|card) is challenged/)) {
                        if (eventSourceCard !== this.card) {
                            return false;
                        }
                    }

                    // "When this character leaves play" - only trigger when THIS card leaves
                    if (triggeredAbility.event === GameEvent.CARD_LEAVES_PLAY &&
                        rawText.match(/when (this character|he|she|they|it) leaves play/)) {
                        if (eventSourceCard !== this.card) {
                            return false;
                        }
                    }

                    // "When this character moves to a location" - only the character that moved
                    // (Peter Pan, Cubby). NOTE: a location's "when you move a character HERE"
                    // (Sugar Rush) does not match this and is gated by destination:'self' above.
                    if (triggeredAbility.event === GameEvent.CARD_MOVED_TO_LOCATION &&
                        rawText.match(/(whenever|when) (this character|he|she|they) moves? to a location/)) {
                        if (eventSourceCard !== this.card) {
                            return false;
                        }
                    }

                    // "Whenever you put a card under THIS character" (Simba, Mulan) - only the
                    // host. The event's subject (card/sourceCard) is the host card.
                    if (triggeredAbility.event === GameEvent.CARD_PUT_UNDER &&
                        rawText.match(/put a card under this character/)) {
                        if (eventSourceCard !== this.card) {
                            return false;
                        }
                    }

                    // CARD_ENTERS_PLAY is inherently a "when THIS character enters play" self
                    // trigger (Lord Macintosh, Lord Dingwall). It fires as each permanent enters,
                    // so only the entering card's own listener may respond.
                    if (triggeredAbility.event === GameEvent.CARD_ENTERS_PLAY) {
                        if (eventSourceCard !== this.card) {
                            return false;
                        }
                    }

                    // "When this character deals damage" - only trigger when THIS card deals damage
                    if (triggeredAbility.event === GameEvent.CARD_DEALS_DAMAGE &&
                        rawText.match(/whenever (this character|he|she|they) deals damage/)) {
                        // sourceCard is the dealer
                        if (eventSourceCard !== this.card) {
                            return false;
                        }
                    }

                    // "When this character is dealt damage" - only trigger when THIS card takes damage
                    if ((triggeredAbility.event === GameEvent.CARD_DAMAGED || triggeredAbility.event === GameEvent.CHARACTER_DAMAGED) &&
                        rawText.match(/whenever (this character|he|she|they) is dealt damage/)) {
                        if (eventSourceCard !== this.card) {
                            return false;
                        }
                    }
                }

                // Check conditions
                return this.meetsConditions(context);
            },

            meetsConditions(context: EventContext): boolean {
                // If no conditions, always trigger
                if (!triggeredAbility.eventConditions || triggeredAbility.eventConditions.length === 0) {
                    return true;
                }

                // Check all conditions
                const ctx = conditionContext(context, this.card);
                return triggeredAbility.eventConditions.every(condition => evaluateLegacyCondition(condition, ctx));
            }
        };

        if (!this.listeners.has(triggeredAbility.event)) {
            this.listeners.set(triggeredAbility.event, new Set());
        }
        this.listeners.get(triggeredAbility.event)!.add(listener);
    }

    /**
     * Unregister all abilities for a card (when it leaves play)
     */
    unregister(card: any): void {
        this.listeners.forEach(listeners => {
            const toRemove = Array.from(listeners).filter(l => l.card === card);
            toRemove.forEach(l => listeners.delete(l));
        });
    }

    /**
     * Emit an event - triggers all listening abilities
     * Returns abilities that should be added to the stack
     */
    emit(event: GameEvent, context: Partial<EventContext>): AbilityListener[] {
        const listeners = this.listeners.get(event) || new Set();
        console.log(`[DEBUG-EVENTBUS] emit(${event}): ${listeners.size} listeners for this event`);

        const fullContext: EventContext = {
            event,
            timestamp: Date.now(),
            ...context
        };

        const triggered: AbilityListener[] = [];

        for (const listener of listeners) {
            const should = listener.shouldTrigger(fullContext);
            console.log(`[DEBUG-EVENTBUS] Listener card=${listener.card?.name}, ability=${listener.ability?.rawText?.substring(0, 30)}..., shouldTrigger=${should}`);
            if (should) {
                triggered.push(listener);
            }
        }
        console.log(`[DEBUG-EVENTBUS] Returning ${triggered.length} triggered abilities`);
        return triggered;
    }

    /**
     * Get all registered listeners (for debugging)
     */
    getListeners(event?: GameEvent): AbilityListener[] {
        if (event) {
            return Array.from(this.listeners.get(event) || []);
        }

        const all: AbilityListener[] = [];
        this.listeners.forEach(listeners => {
            all.push(...Array.from(listeners));
        });
        return all;
    }
}

/** The game as the ability's controller sees it when this event happens. */
function conditionContext(context: EventContext, card: any): LegacyContext {
    const player = context.gameState?.state?.players?.[card.ownerId] ?? { id: card.ownerId };
    return { turnManager: { game: context.gameState }, player, card, eventContext: context, triggerEvent: context.event };
}
