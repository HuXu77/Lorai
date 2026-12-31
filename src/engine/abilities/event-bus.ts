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
import { evaluateLegacyCondition, LegacyContext, legacyConditionsHold } from '../conditions/legacy';
import { isSingTogether } from '../turn-manager/card-play-helpers';
import { gateOpen, singersOf, turnEntries } from '../conditions';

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

                // Sent again once a card's player chose that it enters exerted, for those who wait for that
                if ((context as any).choseExerted && !triggeredAbility.triggerFilter?.exerted) return false;

                if (!triggeredAbility.anywhere && !isListening(this.card, context, triggeredAbility.rawText)) return false;

                // "Whenever … challenges another CHARACTER": a location can be challenged too.
                if (context.event === GameEvent.CARD_CHALLENGES && (context as any).target?.type === 'Location'
                    && /\bchallenges? an?(?:other)? [^.,]*character/i.test(triggeredAbility.rawText ?? '')) return false;

                // "Whenever a card is put into YOUR inkwell": every such card says so.
                if (context.event === GameEvent.CARD_INKED && context.player && context.player.id !== this.card.ownerId) return false;

                // Check trigger filter
                if (triggeredAbility.triggerFilter) {
                    const filter = triggeredAbility.triggerFilter;

                    // Check target filter (e.g., "this character is challenged")
                    if (filter.target === 'self') {
                        if (context.card !== this.card) {
                            return false;
                        }
                    }

                    // "Whenever this character challenges", asked of the event before the damage
                    if (filter.target === 'challenger' && (context as any).challenger !== this.card) return false;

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

                    // "Whenever YOU remove damage": whose effect it was, where the event says.
                    if (filter.by === 'self' && context.byPlayerId && context.byPlayerId !== this.card.ownerId) return false;

                    // "Whenever one of your actions deals damage to …"
                    if (filter.dealtBy && !dealtBy(filter.dealtBy, context, this.card)) return false;

                    if (!sourceMatches(filter.source, context, this.card)) return false;
                    if (!targetMatches(filter, context, this.card)) return false;

                    // "Whenever you put 1 or more cards into your discard from your deck", "when this card is put …"
                    if (filter.milled === 'self' && !context.milled?.includes(this.card)) return false;
                    if (filter.milled === 'mine' && context.owner?.id !== this.card.ownerId) return false;

                    if (filter.exerted && (context.card?.ready ?? true)) return false;

                    // "When you play a Floodborn character on this card" (Hiro Hamada - Future Champion)
                    if (filter.playedOn === 'self' && !context.shiftedOnto?.includes(this.card)) return false;

                    // "Whenever you play a second action in a turn"
                    if (filter.nthThisTurn && turnEntries({ game: context.gameState }, context.event, context)
                        .filter(e => e.playerId === context.player?.id && matchesFilter(e.card, { cardType: filter.cardType })).length !== filter.nthThisTurn) return false;

                    if (filter.oncePerSong) {
                        const [first] = singersOf({ game: context.gameState }, context.songCard);
                        if (first && first !== context.card?.instanceId) return false;
                    }

                    if (filter.singTogether && !isSingTogether(context.songCard)) return false;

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

                    const cardFilter = Object.fromEntries(Object.entries<any>(filter)
                        .filter(([key]) => !EVENT_FILTER_KEYS.has(key)));
                    // "Your other Emerald characters": some patterns call the ink a subtype.
                    const ink = filter.color ?? (INKS.has(cardFilter.subtype) ? cardFilter.subtype : undefined);
                    if (ink) {
                        if (!String(context.card?.color ?? '').split('-').includes(ink)) return false;
                        if (cardFilter.subtype === ink) delete cardFilter.subtype;
                    }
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

                    // "… is chosen for an action or an item's ability" (Tod - Knows All the Tricks)
                    if (filter.chosenFor && !filter.chosenFor.includes(context.sourceCard?.type)) return false;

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

                    // "When you shift a character on top of this character" (Meilin Lee, Ming Lee)
                    if (filter.isShiftOnSelf && !context.shiftedOnto?.includes(this.card)) return false;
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
                        !rawText.replace(/\([^)]*\)/g, '').match(/\b(play(s|ed)?|shift)\b/)) {
                        return false;
                    }

                    // "Whenever this character …", "When he …": the event's card has to be this one.
                    if (SELF_TRIGGER.test(rawText) && !NOT_ABOUT_A_CARD.has(triggeredAbility.event)
                        && eventSourceCard !== this.card) {
                        return false;
                    }

                    // "Whenever you put a card under THIS character" (Simba, Mulan): the event's card
                    // is the host. "Whenever you ready this character" (Pinocchio).
                    if ((triggeredAbility.event === GameEvent.CARD_PUT_UNDER || triggeredAbility.event === GameEvent.CARD_READIED)
                        && /(?:put a card under|you ready) this character/.test(rawText)
                        && eventSourceCard !== this.card) {
                        return false;
                    }

                    // CARD_ENTERS_PLAY without a filter is "when THIS character enters play" (Lord
                    // Macintosh, Lord Dingwall). It fires as each permanent enters.
                    if (triggeredAbility.event === GameEvent.CARD_ENTERS_PLAY && !triggeredAbility.triggerFilter
                        && eventSourceCard !== this.card) {
                        return false;
                    }
                }

                // One event covers a character banished in a challenge from either side of it. Only the
                // active player's characters challenge, so on its owner's turn it was the challenger.
                if (triggeredAbility.event === GameEvent.CHARACTER_CHALLENGED_AND_BANISHED) {
                    const wasChallenger = context.card?.ownerId === context.gameState?.state?.turnPlayerId;
                    const wording = (triggeredAbility.rawText || '').match(/\bis challenged and banished|\bchallenges and is banished/i)?.[0];
                    if (wording && wasChallenger !== /^challenges/i.test(wording)) return false;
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
     * Unregister all abilities for a card (when it leaves play), except "whenever … this turn" that it has
     * already set up (`anywhere`): that goes on without it.
     */
    unregister(card: any): void {
        this.listeners.forEach(listeners => {
            const toRemove = Array.from(listeners).filter(l => l.card === card && !(l.ability as any).anywhere);
            toRemove.forEach(l => listeners.delete(l));
        });
    }

    /** Hand the abilities that an effect gave to one card (`grant_triggered_ability`) to another. */
    moveGranted(from: any, to: any): void {
        this.listeners.forEach(listeners => listeners.forEach(listener => {
            if (listener.card === from && (listener.ability as any).granted) listener.card = to;
        }));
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
            const should = listener.shouldTrigger(fullContext) && this.mayTriggerAgain(listener, fullContext);
            console.log(`[DEBUG-EVENTBUS] Listener card=${listener.card?.name}, ability=${listener.ability?.rawText?.substring(0, 30)}..., shouldTrigger=${should}`);
            if (should) {
                triggered.push(listener);
            }
        }
        console.log(`[DEBUG-EVENTBUS] Returning ${triggered.length} triggered abilities`);
        return triggered;
    }

    /** The turn, and the song if there was one, in which each "Once" or "Twice during your turn" ability last triggered. */
    private lastTriggered = new WeakMap<AbilityListener, { turn: number; times: number; song?: any }>();

    /**
     * "Once during your turn, whenever …": the first time counts, whether or not an optional effect is
     * then declined. A time its "if …" clause was not met does not.
     */
    private mayTriggerAgain(listener: AbilityListener, context: EventContext): boolean {
        const turn = context.gameState?.state?.turnCount;
        const limit = listener.ability.timesPerTurn ?? (listener.ability.oncePerTurn ? 1 : undefined);
        if (!limit || turn === undefined) return true;
        const ctx = conditionContext(context, listener.card);
        if (!gateOpen(listener.ability.gate, ctx) || !legacyConditionsHold(listener.ability, ctx)) return false;

        const last = this.lastTriggered.get(listener);
        const times = last?.turn === turn ? last!.times : 0;
        if (last && times >= limit) {
            // Alma Madrigal - Accepting Grandmother readies everyone who sang the one song, and the
            // event comes once for each of them.
            return !!last.song && last.song === context.songCard && /one or more of your/i.test(listener.ability.rawText);
        }
        this.lastTriggered.set(listener, { turn, times: times + 1, song: context.songCard });
        return true;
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

/** What a trigger filter says about the event. Everything else in one describes the event's card, for `matchesFilter`. */
export const EVENT_FILTER_KEYS: ReadonlySet<string> = new Set([
    'target', 'self', 'notSelf', 'mine', 'opponent', 'opposing', 'source', 'targetOwner', 'condition', 'player',
    'active_turn', 'fromZone', 'toZone', 'destination', 'sourceType', 'destinationType', 'or', 'by', 'exerted',
    'oncePerSong', 'targetDamaged', 'color', 'maxCostPaid', 'isShiftOnSelf', 'playedOn', 'nthThisTurn', 'chosenFor',
    'dealtBy', 'milled', 'singTogether',
]);

/** Is what dealt the damage one of this card's player's own cards of that type? */
function dealtBy(cardType: string, context: EventContext, card: any): boolean {
    const owner = context.gameState?.state?.players?.[card.ownerId];
    const cards = owner ? [owner.resolving ?? [], owner.discard, owner.play, owner.hand, owner.deck, owner.inkwell].flat() : [];
    const source = cards.find((c: any) => c.instanceId === (context as any).sourceId);
    return !!source && matchesFilter(source, { cardType });
}

const INKS = new Set(['Amber', 'Amethyst', 'Emerald', 'Ruby', 'Sapphire', 'Steel']);

/** Triggers about the ability's own card, wherever they stand in the text. */
const SELF_TRIGGER = /\bwhen(?:ever)? (?:this (?:character|item|location|card)|he|she|they|it) (?!or\b)/;

/** Events whose card is not the one the trigger names. */
const NOT_ABOUT_A_CARD = new Set<string>([GameEvent.CARD_PLAYED, GameEvent.CARD_DRAWN, GameEvent.CARD_DISCARDED, GameEvent.CARDS_MILLED]);

/**
 * Abilities work only while their card is in play, except for what happens to the card itself: "When
 * this character is banished" is noticed once it is already in the discard. An ability that names
 * another place, "if this card is in your discard" (Lilo - Escape Artist), checks that itself.
 */
function isListening(card: any, context: EventContext, rawText = ''): boolean {
    if (/\bthis card is in your\b/i.test(rawText)) return true;
    const inPlay = !card.zone || String(card.zone).toLowerCase() === 'play';
    return inPlay || (context.sourceCard ?? context.card) === card || context.card === card || !!context.milled?.includes(card);
}

/** The damage a character had when the challenge began. The event for it comes after the damage is dealt. */
function damageBefore(card: any, context: EventContext): number {
    if (context.event !== GameEvent.CARD_CHALLENGES) return card?.damage ?? 0;
    const start = turnEntries({ game: context.gameState }, GameEvent.CARD_CHALLENGED).pop();
    return [start?.card, start?.challenger].find(c => c?.instanceId === card?.instanceId)?.damage ?? card?.damage ?? 0;
}

function describes(filter: any, card: any, context: EventContext, listener: any): boolean {
    const { damaged, source, ...rest } = filter;
    if (source === true) return card === listener;
    if (damaged !== undefined && (damageBefore(card, context) > 0) !== damaged) return false;
    return matchesFilter(card, rest, { player: { id: listener.ownerId }, card: listener });
}

/** "Whenever THIS CHARACTER challenges", "whenever ONE OF YOUR CHARACTERS banishes …". */
function sourceMatches(source: any, context: EventContext, listener: any): boolean {
    if (!source || source === 'any') return true;
    if (source === 'self') return context.card === listener;
    if (typeof source === 'object') return describes(source, context.card, context, listener);
    return !/^your_/.test(source) || context.card?.ownerId === listener.ownerId; // 'your_characters', …
}

/** "… challenges A DAMAGED CHARACTER", "whenever AN OPPOSING CHARACTER takes damage". */
function targetMatches(filter: any, context: EventContext, listener: any): boolean {
    const target = context.target ?? context.targetCard ?? context.card;
    if (filter.targetDamaged && !describes({ damaged: true }, target, context, listener)) return false;
    if (Array.isArray(filter.or) && !filter.or.some((f: any) => describes(f, context.card, context, listener))) return false;
    return typeof filter.target !== 'object' || describes(filter.target, target, context, listener);
}

/** The game as the ability's controller sees it when this event happens. */
function conditionContext(context: EventContext, card: any): LegacyContext {
    const player = context.gameState?.state?.players?.[card.ownerId] ?? { id: card.ownerId };
    return { turnManager: { game: context.gameState }, player, card, eventContext: context, triggerEvent: context.event };
}
