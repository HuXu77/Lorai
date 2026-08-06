/**
 * Event Bus
 * 
 * Central event system for the game engine.
 * Abilities register as listeners for specific events,
 * and the bus notifies them when events occur.
 */

import { GameEvent, EventContext, AbilityListener } from './events';
import { AbilityDefinition, TriggeredAbility } from './types';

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
                    if (filter.mine !== undefined || filter.opponent !== undefined) {
                        // context.player = the player who triggered this event (played the card, etc.)
                        // this.card.ownerId = the player who owns the card with this ability
                        if (context.player && this.card.ownerId) {
                            const isSamePlayer = context.player.id === this.card.ownerId;

                            // filter.mine means "only trigger for my actions"
                            if (filter.mine && !isSamePlayer) {
                                return false;
                            }

                            // filter.opponent means "only trigger for opponent's actions"
                            if (filter.opponent && isSamePlayer) {
                                return false;
                            }
                        }
                    }

                    // Check card type
                    if (filter.type) {
                        const card = context.card;
                        if (!card) return false;
                        // Handle case-insensitive comparison
                        if (card.type.toLowerCase() !== filter.type.toLowerCase()) return false;
                    }

                    // Check cost bounds (e.g. "whenever you play a character with cost 2 or
                    // less"). Without this the trigger fired for ANY character regardless of
                    // cost — the parser emits maxCost/minCost but nothing enforced them.
                    if (filter.maxCost !== undefined || filter.minCost !== undefined) {
                        const card = context.card;
                        if (!card) return false;
                        const cost = (card as any).cost;
                        if (typeof cost !== 'number') return false;
                        if (filter.maxCost !== undefined && cost > filter.maxCost) return false;
                        if (filter.minCost !== undefined && cost < filter.minCost) return false;
                    }

                    // Check for keyword (e.g., "with Bodyguard")
                    if (filter.keyword) {
                        const card = context.card;
                        if (!card) return false;

                        // Check keywords/abilities
                        const hasKeyword = card.abilities?.some((a: any) =>
                            (a.type === 'keyword' || a.keyword) &&
                            (a.keyword || a.name || '').toLowerCase() === filter.keyword.toLowerCase()
                        );

                        // Also check simple string array of keywords if available
                        const simpleKeywords = (card as any).keywords || [];
                        const hasSimpleKeyword = simpleKeywords.some((k: string) => k.toLowerCase() === filter.keyword.toLowerCase());

                        if (!hasKeyword && !hasSimpleKeyword) return false;

                        // Bodyguard is sometimes a keyword ability, sometimes just a keyword string
                        // For parsed cards, it should be in abilities.
                    }

                    // ===== Name / subtype / condition =====
                    //
                    // These were NOT checked, which matters as soon as an event actually
                    // fires: "Whenever a character of yours named HeiHei quests" would have
                    // triggered on EVERY friendly quest. Unfiltered triggering is worse than
                    // no triggering — it is silently wrong rather than silently absent.

                    // "...a character of yours named HeiHei..."
                    if (filter.name) {
                        const card = context.card;
                        if (!card) return false;
                        const cardName = String(card.name || '').toLowerCase();
                        const cardFullName = String(card.fullName || '').toLowerCase();
                        const wanted = String(filter.name).toLowerCase();
                        // Match the base name; fullName is "Name - Version".
                        if (cardName !== wanted && !cardFullName.startsWith(`${wanted} -`)) {
                            return false;
                        }
                    }

                    // "...one of your Pirate characters..."
                    if (filter.subtype) {
                        const card = context.card;
                        if (!card) return false;
                        const subtypes = (card.subtypes || []).map((s: string) => s.toLowerCase());
                        if (!subtypes.includes(String(filter.subtype).toLowerCase())) return false;
                    }

                    // "...quests WHILE AT A LOCATION."
                    // Accepts both the bare string and the object form the parser emits.
                    if (filter.condition) {
                        const conditionType = typeof filter.condition === 'string'
                            ? filter.condition
                            : filter.condition?.type;

                        if (conditionType === 'at_location') {
                            const card = context.card;
                            if (!card?.locationId) return false;
                        } else if (conditionType) {
                            // Unknown condition: do NOT silently ignore it and let the
                            // trigger fire unfiltered — that is how an ability starts doing
                            // the wrong thing rather than nothing.
                            console.warn(
                                `[EventBus] Unknown triggerFilter.condition '${conditionType}' on ` +
                                `"${this.card?.fullName || this.card?.name}" — refusing to trigger ` +
                                `rather than trigger unfiltered.`
                            );
                            return false;
                        }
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
                }

                // ===== AUTOMATIC SELF-FILTER FOR COMMON PATTERNS =====
                // Many patterns are missing explicit triggerFilter but their rawText
                // clearly indicates they should only trigger for this specific card.
                // This catches those cases automatically.
                if (!triggeredAbility.triggerFilter || !triggeredAbility.triggerFilter.target) {
                    const rawText = (triggeredAbility.rawText || '').toLowerCase();
                    const eventSourceCard = context.sourceCard || context.card;

                    // "When you play this character" - only trigger when THIS card is played
                    if (triggeredAbility.event === GameEvent.CARD_PLAYED &&
                        rawText.match(/^when you play this (character|card|item|action)/)) {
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
                return triggeredAbility.eventConditions.every(condition => {
                    return evaluateCondition(condition, context, this.card);
                });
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

/**
 * Helper: Evaluate a condition
 */
function evaluateCondition(condition: any, context: EventContext, card: any): boolean {
    switch (condition.type) {
        case 'is_self':
            return context.card === card;
        case 'in_challenge':
            return context.inChallenge === true;
        case 'opponent_turn':
        case 'opponents_turn':
            // Check if it is the opponent's turn
            // We need access to GameState to check turnPlayerId
            // valid context usually has gameState?
            if (context.gameState) {
                return context.gameState.state.turnPlayerId !== card.ownerId;
            }
            return false;
        case 'during_your_turn':
            if (context.gameState) {
                return context.gameState.state.turnPlayerId === card.ownerId;
            }
            return false;
        default:
            console.error(`[EventBus] Unknown condition type: ${condition.type} ${JSON.stringify(condition)}`);
            return false; // Fail safe for unknown conditions
    }
}
