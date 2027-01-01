/**
 * Ability System Manager
 * 
 * Connects the new parser to the executor and event bus.
 * Registers abilities when cards enter play, executes them when triggered.
 */

import { cardsUnder } from '../cards-under';
import { gateOpen, onCardMoved, recordTurnEvent } from '../conditions';
import { allowsChallengingReady, forbiddenActions, isForbiddenByActiveEffect, isInForce, pricedActions, RequiredAction, RestrictedAction, restrictsChallenger } from './static-restrictions';
import { isPerAmount, perAmount } from '../conditions/for-each';
import { evaluateLegacyCondition, knowsLegacyCondition, legacyConditionsHold } from '../conditions/legacy';
import { whileResolving } from '../combat/lethal-damage';
import { costReductionCovers } from '../cost-reductions';
import { payableInk } from '../game-actions/pay-ink';
import { EventBus } from './event-bus';
import { matchesFilter } from './card-filter';
import { EffectExecutor, GameContext } from './executor';
import { ActionType, Card, CardInstance, ContinuousEffect, GameAction, ZoneType } from '../models';
import { parseToAbilityDefinition } from '../ability-parser';
import { AbilityBag } from './bag';
import { AbilityListener, GameEvent, EventContext } from './events';
import { AbilityDefinition, TriggeredAbility, QueuedAbility, StaticAbility } from './types';
import { EffectAST } from './effect-ast';
import { getCurrentStrength, getCurrentWillpower, getCurrentLore, ActiveEffect } from '../stat-calculator';


/** Build a FilterContext from the card an ability is resolving from. */
function ctxOf(sourceCard: any) {
    return sourceCard ? { player: { id: sourceCard.ownerId }, card: sourceCard } : undefined;
}

export class AbilitySystemManager {
    private eventBus: EventBus;
    public executor: EffectExecutor;  // Public for legacy TurnManager access
    private turnManager: any; // TurnManager reference

    // Track which cards have registered abilities
    private registeredCards: Set<any> = new Set();

    // Ability queue for turn-order resolution (The Bag)
    private abilityQueue: Map<any, QueuedAbility[]> = new Map();
    private useQueue: boolean = false;  // Feature flag: false = immediate execution, true = queue for later

    // Static abilities for continuous effect evaluation
    private staticAbilities: Map<any, StaticAbility[]> = new Map(); // card -> static abilities
    private staticAbilityModifiers: Map<string, any> = new Map(); // Cached modifiers for performance

    constructor(turnManager: any) {
        this.turnManager = turnManager;
        this.eventBus = new EventBus();
        this.executor = new EffectExecutor(turnManager);
        onCardMoved(turnManager.game?.state, (player, card, from) => this.cardMoved(player, card, from));

        // Subscribe to execute triggered abilities
        this.setupExecutionHandler();
    }

    /**
     * Register all abilities for a card
     */
    registerCard(card: any): void {
        // Avoid double-registration
        if (this.registeredCards.has(card)) {
            return;
        }

        // Parse abilities from card (or use existing)
        let abilities: AbilityDefinition[];
        if (card.parsedEffects && card.parsedEffects.length > 0) {
            abilities = card.parsedEffects;
        } else {
            abilities = parseToAbilityDefinition(card);
        }

        // CRITICAL FIX: Store parsed abilities on card instance
        // This is required for keyword detection (e.g., hasAbilityKeyword checks parsedEffects)
        // and for UI to display activated abilities like Boost
        if (!card.parsedEffects || card.parsedEffects.length === 0) {
            card.parsedEffects = abilities as any[];
        }

        // Separate static abilities for continuous evaluation
        const staticAbilities: StaticAbility[] = [];

        // Register each ability by type
        this.turnManager.logger.debug(`[AbilitySystem] registerCard ${card.name}: ${abilities.length} abilities`);
        abilities.forEach((ability, idx) => {
            this.turnManager.logger.debug(`[AbilitySystem] Ability ${idx}: type=${ability.type}, keyword=${(ability as any).keyword}`);
            if (ability.type === 'triggered') {
                this.eventBus.register(ability, card);
            } else if ((ability.type as string) === 'replacement') {
                // "Whenever … would …, … instead" changes an event before it happens: asked for like a static ability
                staticAbilities.push(ability as StaticAbility);
            } else if (ability.type === 'static') {
                // Static abilities are tracked separately for continuous evaluation
                staticAbilities.push(ability as StaticAbility);

                // Apply persistent meta properties from keywords (legacy static format)
                const staticAbility = ability as any;
                if (staticAbility.keyword === 'resist' && staticAbility.value) {
                    if (!card.meta) card.meta = {};
                    card.meta.resist = staticAbility.value;
                    this.turnManager.logger.debug(`[AbilitySystem] Applied Resist ${staticAbility.value} to ${card.name} (static)`);
                } else if (staticAbility.keyword === 'singer' && staticAbility.value) {
                    if (!card.meta) card.meta = {};
                    card.meta.singer = staticAbility.value;
                    this.turnManager.logger.debug(`[AbilitySystem] Applied Singer ${staticAbility.value} to ${card.name} (static)`);
                }

                // Check for nested effects (e.g. grant_keyword in static ability)
                if ((ability as any).effects) {
                    (ability as any).effects.forEach((eff: any) => {
                        if (eff.type === 'grant_keyword' && eff.keyword) {
                            const kw = eff.keyword.toLowerCase();
                            if (kw === 'resist' && eff.amount) {
                                if (!card.meta) card.meta = {};
                                card.meta.resist = eff.amount;
                                this.turnManager.logger.debug(`[AbilitySystem] Applied Resist ${eff.amount} to ${card.name} (nested static)`);
                            } else if (kw === 'singer' && eff.amount) {
                                if (!card.meta) card.meta = {};
                                card.meta.singer = eff.amount;
                            }
                        }
                    });
                }
            } else if (ability.type === 'keyword') {
                // Handle keywords with values (Resist, Singer)
                const kwAbility = ability as any;
                if (kwAbility.keyword && kwAbility.value) {
                    // Normalize keyword
                    const kw = kwAbility.keyword.toLowerCase();
                    if (kw === 'resist') {
                        if (!card.meta) card.meta = {};
                        card.meta.resist = kwAbility.value;
                        this.turnManager.logger.debug(`[AbilitySystem] Applied Resist ${kwAbility.value} to ${card.name} (keyword)`);
                    } else if (kw === 'singer') {
                        if (!card.meta) card.meta = {};
                        card.meta.singer = kwAbility.value;
                    }
                }
            }
            // Activated abilities don't need registration, handled on use
        });

        // Store static abilities if any exist
        if (staticAbilities.length > 0) {
            this.staticAbilities.set(card, staticAbilities);
            this.turnManager.logger.debug(`[AbilitySystem] Registered ${staticAbilities.length} static ability(ies) for ${card.name}`);
        }

        this.registeredCards.add(card);

        this.turnManager.logger.debug(`[AbilitySystem] Registered ${abilities.length} abilities for ${card.fullName || card.name}`);
    }

    /**
     * Register a single ability for a card
     */
    registerAbility(card: any, ability: AbilityDefinition): void {
        if (ability.type === 'triggered' && (ability as TriggeredAbility).event) {
            const triggeredAbility = ability as TriggeredAbility;

            this.eventBus.register(ability, card);
            this.registeredCards.add(card); // Ensure card is marked as having registered abilities

            this.turnManager.logger.debug(`[AbilitySystem] Registered ${ability.type} ability for ${card.name}: ${(ability as TriggeredAbility).event}`);
        }
    }

    /** Triggers that an effect gave to `from` belong to `to` now, the character shifted onto it. */
    moveGrantedAbilities(from: any, to: any): void {
        this.eventBus.moveGranted(from, to);
    }

    /**
     * Unregister a card's abilities (when it leaves play)
     */
    unregisterCard(card: any): void {
        if (!this.registeredCards.has(card)) {
            return;
        }

        // Remove from event bus
        const abilities = parseToAbilityDefinition(card);
        abilities.forEach(ability => {
            if (ability.type === 'triggered') {
                // EventBus.unregister only  takes the card, not individual abilities
                // It removes all listeners for that card
            }
        });
        // Unregister all abilities for this card at once
        this.eventBus.unregister(card);

        // Remove static abilities
        if (this.staticAbilities.has(card)) {
            this.staticAbilities.delete(card);
            this.turnManager.logger.debug(`[AbilitySystem] Unregistered static abilities for ${card.name}`);
        }

        this.registeredCards.delete(card);

        this.turnManager.logger.debug(`[AbilitySystem] Unregistered abilities for ${card.fullName || card.name}`);
    }

    /** Is an ability's "if …" gate satisfied, from its controller's point of view? */
    isGateOpen(ability: AbilityDefinition, card: any, eventContext?: any, subject?: any): boolean {
        if (!ability.gate?.length) return true;
        const player = this.turnManager.game.getPlayer(card.ownerId);
        return gateOpen(ability.gate, { turnManager: this.turnManager, player, card, eventContext, subject });
    }

    /** Do a triggered ability's gate and legacy conditions hold right now? */
    private conditionsHold(ability: TriggeredAbility, card: any, eventContext: Partial<EventContext>): boolean {
        return this.isGateOpen(ability, card, eventContext) && legacyConditionsHold(ability, {
            turnManager: this.turnManager,
            player: this.turnManager.game.getPlayer(card.ownerId),
            card,
            eventContext,
            triggerEvent: ability.event,
        });
    }

    /**
     * "Whenever this character quests, if you have 2 or more other Toy characters in play, draw":
     * some effects carry their own condition, which the executor ignores. `conditional…` effects
     * are left alone because the executor does evaluate those.
     */
    private effectConditionHolds(effect: any, player: any, card: any): boolean {
        const condition = effect.condition;
        if (!condition || /^conditional/.test(effect.type) || !knowsLegacyCondition(condition, false)) return true;
        return this.legacyCondition(condition, player, card);
    }

    /** Evaluate a condition its own evaluator has no case for, from the player's point of view. */
    private legacyCondition(condition: any, player: any, card: any): boolean {
        return evaluateLegacyCondition(condition, { turnManager: this.turnManager, player, card });
    }

    /**
     * Does a static ability, or one effect of it, apply right now? Every condition it carries (gate,
     * legacy condition on the ability, legacy condition on the effect) is checked here and nowhere
     * else. `subject` is the card or player being asked about, for conditions such as "while here".
     */
    private staticApplies(ability: any, effect: any, sourceCard: any, subject?: any): boolean {
        if (!this.isGateOpen(ability, sourceCard, undefined, subject)) return false;
        const conditions = [ability.condition, effect?.condition].filter(Boolean);
        if (conditions.length === 0) return true;
        const player = this.turnManager.game.state.players[sourceCard.ownerId];
        return conditions.every(condition => evaluateLegacyCondition(condition, {
            turnManager: this.turnManager, player, card: sourceCard, subject,
        }));
    }

    /** Continuous effects of the wanted kind that apply right now, from every card in play. */
    private *activeStaticEffects(wanted: (effect: any) => boolean, subject?: any): IterableIterator<[any, any]> {
        const sources: [any, any[]][] = [...this.staticAbilities.entries()].filter(([card]) => card.zone === ZoneType.Play);
        // A card still in hand isn't registered, but "You can't play this character unless…" is about it.
        if (Array.isArray(subject?.parsedEffects) && !this.staticAbilities.has(subject)) {
            sources.push([subject, subject.parsedEffects.filter((a: any) => !a.type || a.type === 'static')]);
        }
        for (const [card, abilities] of sources) {
            for (const ability of abilities) {
                if (this.hasLostAbility(card, ability)) continue;
                for (const effect of ability.effects ?? []) {
                    if (wanted(effect) && this.staticApplies(ability, effect, card, subject)) yield [card, effect];
                }
            }
        }
    }

    /** How many more cards "During your turn, you may ink an additional card" lets this player ink. */
    additionalInks(player: any): number {
        return [...this.activeStaticEffects(e => e.type === 'additional_ink')].filter(([source]) => source.ownerId === player.id).length;
    }

    /** "Damage counters can't be removed." (Vision Slab) */
    damageStays(): boolean {
        return [...this.activeStaticEffects(e => e.type === 'damage_stays')].length > 0;
    }

    /** The card that gets this character's damage counters instead of it (Beast - Selfless Protector). */
    takesDamageOf(card: any): any | undefined {
        return card.type !== 'Character' ? undefined : [...this.activeStaticEffects(e => e.type === 'takes_damage_of_others')]
            .find(([source]) => source.ownerId === card.ownerId && source.instanceId !== card.instanceId)?.[0];
    }

    /** "Skip your turn's Draw step." (Arthur - Determined Squire) */
    skipsDrawStep(player: any): boolean {
        return [...this.activeStaticEffects(e => e.type === 'skip_draw_step')].some(([source]) => source.ownerId === player.id);
    }

    /** Can this card go from the hand into the inkwell? It has ◉, or counts as having it (Hidden Inkcaster, Madam Mim). */
    isInkable(card: any): boolean {
        return !!card.inkwell
            || [...this.activeStaticEffects(e => e.type === 'grant_inkwell')].some(([source]) => source.ownerId === card.ownerId);
    }

    /** The cards this player could put into their inkwell: those in hand, and "you can ink cards from your discard" (Moana). */
    inkableCards(player: any): any[] {
        const fromDiscard = [...this.activeStaticEffects(e => e.type === 'ink_from_discard')].some(([source]) => source.ownerId === player.id);
        return [...player.hand, ...(fromDiscard ? player.discard : [])].filter(card => this.isInkable(card));
    }

    /** "Opponents must choose this character for actions and abilities if able." Which of these `player` must choose. */
    mustChoose(player: any, cards: any[]): any[] {
        const sources = [...this.activeStaticEffects(e => e.type === 'must_be_chosen')].map(([source]) => source.instanceId);
        return cards.filter(card => card.ownerId !== player.id && sources.includes(card.instanceId));
    }

    /** The top card of this player's deck, if they play with it faceup (Roz - Always Watching, Merlin's Cottage). */
    faceupTopCard(player: any): any | undefined {
        const faceup = [...this.activeStaticEffects(e => e.type === 'reveal_top_deck_always')]
            .some(([source, { target }]) => target.type === 'all_players' || source.ownerId !== player.id);
        return faceup ? player.deck[player.deck.length - 1] : undefined;
    }

    /** "All opposing characters gain the Villain classification." Called by recalculateEffects, before anything asks for a classification. */
    grantClassifications(): void {
        const cards = (Object.values(this.turnManager.game.state.players) as any[]).flatMap(player => player.play);
        for (const [source, { classification, target }] of [...this.activeStaticEffects(e => e.type === 'grant_classification')]) {
            for (const card of cards) {
                if (card.subtypes?.includes(classification) || !this.staticEffectTargets(card, target, source)) continue;
                card.baseSubtypes ??= card.subtypes ?? [];
                card.subtypes = [...(card.subtypes ?? []), classification];
            }
        }
    }

    /**
     * Give every card in play the abilities others grant it now ("Your characters with Reckless gain
     * “⟳ — Gain 1 lore.”"), and take away those no longer granted. They come after its own, so that the
     * index an ability is used by stays the same. Called by recalculateEffects, once keywords are known.
     */
    grantActivatedAbilities(): void {
        const { players, activeEffects } = this.turnManager.game.state;
        const statics = [...this.activeStaticEffects(e => e.type === 'grant_activated_ability')];
        const isGranted = (ability: any) => ability.grantedBy !== undefined;
        for (const player of Object.values(players) as any[]) {
            for (const card of player.play) {
                const granted = [
                    ...statics.filter(([source, effect]) => this.staticEffectTargets(card, effect.target, source))
                        .map(([source, effect]) => ({ ...effect.ability, grantedBy: source.instanceId })),
                    ...(activeEffects as any[]).filter(e => e.modificationType === 'grant_activated_ability' && e.targetCardIds.includes(card.instanceId))
                        .map(e => ({ ...e.params.ability, grantedBy: e.sourceCardId })),
                ];
                // A new array: copies of a card share the one they were parsed to
                if (granted.length > 0 || card.parsedEffects?.some(isGranted)) {
                    card.parsedEffects = [...(card.parsedEffects ?? []).filter((a: any) => !isGranted(a)), ...granted];
                }
            }
            for (const card of [...player.hand, ...player.discard, ...player.deck, ...player.inkwell]) {
                if (card.parsedEffects?.some(isGranted)) card.parsedEffects = card.parsedEffects.filter((a: any) => !isGranted(a));
            }
        }
    }

    /** "Your Gargoyle characters lose the Stone by Day ability." (Angela - Night Warrior) */
    private hasLostAbility(card: any, ability: any): boolean {
        const name = ability.abilityName?.toLowerCase();
        return !!name && [...this.staticAbilities].some(([source, abilities]) => source.zone === ZoneType.Play
            && abilities.some(a => a.effects?.some((e: any) => e.type === 'lose_ability'
                && e.abilityName?.toLowerCase() === name && this.staticEffectTargets(card, e.target, source))));
    }

    /**
     * Keywords this card has lost, in lower case: "loses Reckless this turn", "lose Evasive and can't
     * gain Evasive". Everything that asks whether a card has a keyword goes by it.
     */
    getLostKeywords(card: any): string[] {
        const lost = ((this.turnManager.game?.state?.activeEffects ?? []) as any[])
            .filter(e => e.modificationType === 'lose_keyword' && e.targetCardIds?.includes(card.instanceId))
            .map(e => e.params.keyword);
        for (const [source, effect] of this.activeStaticEffects(e => e.type === 'ability_loss')) {
            if (this.staticEffectTargets(card, effect.target, source)) lost.push(effect.ability);
        }
        return lost.map(keyword => keyword.toLowerCase());
    }

    /** Does this card have the keyword right now, printed or granted, and not lost? In any case of letters. */
    hasKeyword(card: any, keyword: string): boolean {
        const wanted = keyword.toLowerCase();
        if (this.getLostKeywords(card).includes(wanted)) return false;
        const keywords = this.getModifiedKeywords(card, this.turnManager.game.getPlayer(card.ownerId));
        return [...(card.keywords ?? []), ...keywords].some(k => k.toLowerCase() === wanted)
            // Written into an ability's effects, which getModifiedKeywords does not read
            || !!card.parsedEffects?.some((e: any) => e.type === 'static' && e.effects?.some((ef: any) => ef.type === wanted));
    }

    /**
     * Does a continuous effect forbid this right now? `subject` is the card that would do it (or have
     * it done to it), or the player for the player-level actions. `challenger` is who would be
     * challenging, for "can't be challenged by …"; without one only blanket restrictions count.
     */
    isRestricted(action: RestrictedAction, subject: any, challenger?: any): boolean {
        // "You can't play characters with the same name as characters you played this way this turn."
        if (action === 'play' && this.discardPermissions(subject).some(({ filter, playedNames }) =>
            this.cardMatchesFilter(subject, filter) && playedNames?.some((name: string) => this.cardMatchesFilter(subject, { name })))) return true;
        for (const [source, effect] of this.activeStaticEffects(e => forbiddenActions(e).includes(action), subject)) {
            if (this.restrictionCovers(action, effect, subject, source)
                && (action !== 'be_challenged' || restrictsChallenger(effect, challenger))) {
                this.turnManager.logger.debug(`[AbilitySystem] ${source.name} stops ${subject.name}: ${action}`);
                return true;
            }
        }
        // "Characters can't exert to sing songs until the start of your next turn." (Gantu)
        if (action === 'sing') return isForbiddenByActiveEffect(this.turnManager.game.state, action, subject);
        // "Chosen character of yours can't be challenged until the start of your next turn."
        return action === 'be_challenged' && ((this.turnManager.game?.state?.activeEffects ?? []) as any[]).some(e =>
            e.type === 'restriction' && e.restrictionType === 'cant_be_challenged' && e.targetCardIds?.includes(subject.instanceId));
    }

    /** The ink this character's player pays each time it does this: "can't quest or challenge unless you pay 1 ⬡". */
    priceOf(action: RequiredAction, card: any): number {
        return [...this.ownStaticEffects(card, e => pricedActions(e).includes(action))].reduce((sum, [, e]) => sum + e.unlessPay, 0);
    }

    /**
     * "During each opponent's turn, the first time this character would take damage, she takes no
     * damage instead." Asking counts as that first time.
     */
    preventsFirstDamage(card: any): boolean {
        const { turnCount, turnPlayerId } = this.turnManager.game.state;
        if (turnPlayerId === card.ownerId || card.meta?.damagePreventedOnTurn === turnCount) return false;
        if (this.ownStaticEffects(card, e => e.type === 'prevent_first_damage').next().done) return false;
        card.meta = { ...card.meta, damagePreventedOnTurn: turnCount };
        return true;
    }

    private restrictionCovers(action: RestrictedAction, effect: any, subject: any, source: any): boolean {
        const targetType = effect.target?.type ?? effect.target;
        const targetsOpponents = ['all_opponents', 'opponents'].includes(targetType);
        if (action === 'discard') return subject.id === source.ownerId;
        if (action === 'enter_inkwell_ready' || action === 'gain_lore' || action === 'lose_lore') {
            return (subject.id !== source.ownerId) === targetsOpponents;
        }
        if (action === 'play' && targetsOpponents) {
            return subject.ownerId !== source.ownerId && subject.type === 'Action'
                && this.cardMatchesFilter(subject, effect.filter, ctxOf(source));
        }
        return this.staticEffectTargets(subject, effect.target, source);
    }

    /** Effects of the wanted kind a card's own static abilities have right now, in whatever zone it is. */
    *ownStaticEffects(card: any, wanted: (effect: any) => boolean): IterableIterator<[any, any]> {
        for (const ability of card.parsedEffects ?? []) {
            if (ability.type !== 'static') continue;
            for (const effect of ability.effects ?? []) {
                if (wanted(effect) && this.staticApplies(ability, effect, card)) yield [ability, effect];
            }
        }
    }

    /**
     * "You may play characters from your discard. If you do, they enter play exerted.": the effect
     * that lets this card be played from the discard now, if there is one.
     */
    playFromDiscard(card: any): any | undefined {
        if (card.zone !== ZoneType.Discard) return undefined;
        for (const [source, effect] of this.activeStaticEffects(e => e.type === 'play_from_discard_permission')) {
            if (source.ownerId === card.ownerId && this.cardMatchesFilter(card, effect.filter, ctxOf(source))) return effect;
        }
        return this.discardPermissions(card).find(permission => this.cardMatchesFilter(card, permission.filter));
    }

    /** "For the rest of this turn, you may play characters from your discard" (Remember Me), for this card's player. */
    private discardPermissions(card: any): any[] {
        return ((this.turnManager.game?.state?.activeEffects ?? []) as any[])
            .filter(e => e.type === 'play_from_discard_permission' && e.sourcePlayerId === card.ownerId).map(e => e.params);
    }

    /** "This character enters play with 1 damage." "Opposing characters with Singer enter play with 1 damage." */
    damageOnEntry(card: any): number {
        const own = [...this.ownStaticEffects(card, e => e.type === 'enters_with_damage' && !e.target)].map(([, effect]) => effect.amount);
        const others = [...this.activeStaticEffects(e => e.type === 'enters_with_damage' && e.target, card)]
            .filter(([source, effect]) => this.staticEffectTargets(card, effect.target, source)).map(([, effect]) => effect.amount);
        return [...own, ...others].reduce((sum, amount) => sum + amount, 0);
    }

    /** "During challenges, your characters deal damage with their ⛉ instead of their ¤." */
    dealsDamageWithWillpower(card: any): boolean {
        return [...this.activeStaticEffects(e => e.type === 'deal_damage_with_willpower', card)]
            .some(([source, effect]) => this.staticEffectTargets(card, effect.target, source));
    }

    /** "While you have a song card in your discard, this character gains Singer 3": the N it has gained now, or 0. */
    getGrantedSinger(card: any): number {
        const grants = (e: any) => e.type === 'grant_keyword' && e.keyword === 'Singer' && e.amount;
        return Math.max(0, ...[...this.activeStaticEffects(grants, card)]
            .filter(([source, effect]) => this.staticEffectTargets(card, effect.target, source)).map(([, effect]) => effect.amount));
    }

    /** "Your characters named Stitch count as having +1 cost to sing songs." */
    getSingingBonus(card: any): number {
        return [...this.activeStaticEffects(e => e.type === 'modify_sing_cost', card)]
            .filter(([source, effect]) => this.staticEffectTargets(card, effect.target, source))
            .reduce((sum, [, effect]) => sum + effect.amount, 0);
    }

    /** "You may use this item's Shapeshift ability for free." */
    isAbilityFree(card: any, ability: any): boolean {
        return [...this.activeStaticEffects(e => e.type === 'ability_cost_reduction' && e.amount === 'free', card)]
            .some(([source, effect]) => source === card && effect.abilityName.toLowerCase() === ability.abilityName?.toLowerCase());
    }

    /** "This character can quest the turn he's played." */
    canQuestDrying(character: any): boolean {
        return [...this.activeStaticEffects(e => e.type === 'grant_ability' && e.ability === 'can_quest_drying', character)]
            .some(([source, { target }]) => this.staticEffectTargets(character, target, source));
    }

    /** May this character challenge that one even though it is ready? */
    canChallengeReady(attacker: any, target?: any): boolean {
        for (const [source, effect] of this.activeStaticEffects(e => allowsChallengingReady(e, target), attacker)) {
            if (this.staticEffectTargets(attacker, effect.target, source)) return true;
        }
        // "Chosen character can challenge ready characters this turn."
        return ((this.turnManager.game.state.activeEffects ?? []) as any[]).some(e =>
            e.type === 'ability_grant' && e.targetCardIds?.includes(attacker.instanceId)
            && allowsChallengingReady({ type: e.type, ability: e.ability }, target));
    }

    /** Challenger +N this character has been granted by continuous effects, its own included. */
    getGrantedChallenger(card: any): number {
        const grants = (e: any) => e.type === 'grant_keyword' && /^challenger/i.test(String(e.keyword));
        let total = 0;
        for (const [source, effect] of this.activeStaticEffects(grants, card)) {
            if (this.staticEffectTargets(card, effect.target, source)) {
                total += effect.amount ?? Number(/\d+/.exec(effect.keyword)?.[0] ?? 0);
            }
        }
        // "Gains Challenger +2 this turn"
        for (const e of (this.turnManager.game?.state?.activeEffects ?? []) as any[]) {
            if (e.modificationType === 'grant_keyword' && e.targetCardIds?.includes(card.instanceId)) {
                total += Number(/^challenger \+(\d+)/i.exec(e.params?.keyword)?.[1] ?? 0);
            }
        }
        return total;
    }

    /** Registered static abilities whose gate currently holds. */
    private *activeStaticAbilities(): IterableIterator<[any, StaticAbility[]]> {
        for (const [card, abilities] of this.staticAbilities.entries()) {
            const active = abilities.filter(a => this.isGateOpen(a, card));
            if (active.length > 0) yield [card, active];
        }
    }

    /**
     * Emit an event to trigger abilities
     * Supports two modes:
     * - Immediate (useQueue=false): Execute abilities right away
     * - Queued (useQueue=true): Add to queue for turn-order resolution
     */
    async emitEvent(event: GameEvent, context: any): Promise<void> {
        if (!context.gameState && this.turnManager?.game) {
            context.gameState = this.turnManager.game;
        }
        
        recordTurnEvent(this.turnManager, event, context);

        const triggered = this.eventBus.emit(event, context);

        // Chosen for an action that is still resolving: what that triggers waits until it is done
        const held = event === GameEvent.CARD_CHOSEN && this.chosenByAction.get(context.sourceCard);
        if (held) {
            held.push(...triggered.map(listener => ({ listener, context })));
            return;
        }

        if (triggered.length > 0) {
            // Log as EFFECT so it shows in Ability tab
            this.turnManager.logger.effect('AbilitySystem', `🎭 ${triggered.length} ability(ies) triggered by ${event}`, undefined, { triggeredCount: triggered.length, event });

            if (this.useQueue) {
                // QUEUED MODE: Add to queue for later resolution
                for (const listener of triggered) {
                    this.addToQueue(listener.ability, listener.card, context);
                }
            } else {
                // IMMEDIATE MODE: Execute right away (current behavior)
                const resolving = (async () => {
                    for (const listener of triggered) {
                        this.turnManager.logger.effect(listener.card.name, `triggered ability: "${listener.ability.abilityName || listener.ability.rawText || 'Ability'}"`);
                        await this.executeAbility(listener.ability, listener.card, context);
                    }
                })();
                this.resolving.add(resolving);
                await resolving.finally(() => this.resolving.delete(resolving));
            }
        }
    }

    private resolving = new Set<Promise<void>>();

    /** What was triggered by the choices of each action that is resolving. */
    private chosenByAction = new Map<any, { listener: AbilityListener; context: any }[]>();

    /** Wait for every ability still resolving, also those whose event nobody awaited. Never call it from within one. */
    async settled(): Promise<void> {
        while (this.resolving.size) await Promise.allSettled([...this.resolving]);
    }

    /**
     * Cards leave play and the discard, and enter an inkwell, along many paths, so these events come from
     * the one place they all move through.
     */
    private cardMoved(player: any, card: any, from: ZoneType): void {
        // "If this card is in your discard" (Stitch - Experiment 626) also counts if it never was in play.
        // So does "when you discard this card", and it never was in play.
        if (card.zone === ZoneType.Discard && card.parsedEffects?.some((ability: any) =>
            ability.condition?.type === 'in_discard' || ability.event === GameEvent.CARD_DISCARDED && from === ZoneType.Hand
            || ability.triggerFilter?.milled === 'self' && from === ZoneType.Deck)) this.registerCard(card);
        const context: any = { card, player, fromZone: from, toZone: card.zone, timestamp: Date.now() };
        // Moves are synchronous, so nobody can await these.
        const failed = (error: any) => this.turnManager.logger.error(`[AbilitySystem] Error after ${card.name} left ${from}`, error);
        if (from === ZoneType.Discard) this.emitEvent(GameEvent.CARD_LEFT_DISCARD, { ...context, event: GameEvent.CARD_LEFT_DISCARD }).catch(failed);
        if (from === ZoneType.Play) this.emitEvent(GameEvent.CARD_LEAVES_PLAY, { ...context, event: GameEvent.CARD_LEAVES_PLAY }).catch(failed);
        // Whether inked or put there by an effect: no card asks which of the two it was.
        if (card.zone === ZoneType.Inkwell && from !== ZoneType.Inkwell) {
            this.emitEvent(GameEvent.CARD_INKED, { ...context, sourceCard: card, event: GameEvent.CARD_INKED }).catch(failed);
        }
    }

    /**
     * Execute a triggered ability
     */
    private async executeAbility(
        ability: AbilityDefinition,
        card: any,
        eventContext: Partial<EventContext>
    ): Promise<void> {
        return whileResolving(this.turnManager, () => this.resolveAbility(ability, card, eventContext));
    }

    private async resolveAbility(
        ability: AbilityDefinition,
        card: any,
        eventContext: Partial<EventContext>
    ): Promise<void> {
        this.turnManager.logger.debug(`[AbilitySystem] Executing ability: ${ability.rawText}`);
        const triggeredAbility = ability as TriggeredAbility;

        if (!this.conditionsHold(triggeredAbility, card, eventContext)) {
            this.turnManager.logger.debug(`   [Condition] Not met for ${card.name}'s ability`);
            return;
        }

        // CRITICAL FIX: The player in gameContext should be the CARD OWNER (controller)
        // not eventContext.player (which is who triggered the event).
        // This ensures that optional prompts (like Bobby's "may draw") go to the card's owner.
        const cardOwner = this.turnManager.game.getPlayer(card.ownerId);

        // ===== OPTIONAL COST CHECK =====
        // If ability has a cost and is optional, skip if player can't pay
        // Example: "You may pay 2 ⬡ to..." - if only 1 ⬡, don't ask
        if (triggeredAbility.cost && triggeredAbility.optional) {
            const player = cardOwner || eventContext.player;

            if (triggeredAbility.cost.ink) {
                if (payableInk(player) < triggeredAbility.cost.ink) {
                    this.turnManager.logger.debug(`   [Cost] Skipping optional ability for ${card.name}: Insufficient ink (${payableInk(player)}/${triggeredAbility.cost.ink})`);
                    return;
                }
            }
            // Add other cost checks (exert, discard) here if needed
        }

        // Convert AbilityDefinition format to EffectAST format for executor
        const effects = this.convertToEffectAST(triggeredAbility.effects || []);

        // Build game context


        const gameContext: GameContext = {
            player: cardOwner || eventContext.player,  // Use card owner, fallback to event player
            card: card,
            gameState: this.turnManager.game,
            eventContext: eventContext as EventContext,
            abilityName: ability.abilityName,
            abilityText: ability.rawText,
            variables: {
                damage_dealt: (eventContext as any).amount || 0,
                damage_removed: eventContext.amountHealed || 0,
                // A card that left play keeps its list of the cards that were under it.
                cards_under: cardsUnder(eventContext.card).length
            }
        };

        // DEBUG: Log context for triggered abilities
        if (card.name.includes('Cursed Merfolk') || card.name.includes('Belle')) {
            this.turnManager.logger.info(`   [DEBUG] Event Context:`);
            this.turnManager.logger.info(`      Card Owner: ${eventContext.player?.name || 'Unknown'}`);
            this.turnManager.logger.info(`      Triggered Card: ${card.name}`);
            if (eventContext.challenger) {
                this.turnManager.logger.info(`      Challenger: ${eventContext.challenger.name} (Owner: ${this.turnManager.game.getPlayer(eventContext.challenger.ownerId).name})`);
            }
            if (eventContext.targetCard) {
                this.turnManager.logger.info(`      Target: ${eventContext.targetCard.name}`);
            }
        }

        // Execute each effect
        // If an optional effect is declined, stop executing remaining effects
        for (const effect of effects) {
            if (!this.effectConditionHolds(effect, gameContext.player, card)) continue;
            try {
                const shouldContinue = await this.executor.execute(effect, gameContext);

                // If execute returns false, it means an optional effect was declined
                // Stop executing remaining effects (implements "may X, then Y" logic)
                if (shouldContinue === false) {
                    this.turnManager.logger.effect(card.name, `declined optional effect`, undefined, { ability: ability.abilityName });
                    break;
                }
            } catch (error) {
                this.turnManager.logger.error(`[AbilitySystem] Error executing effect:`, error);
            }
        }
    }

    /**
     * Convert AbilityDefinition effect format to EffectAST format
     * Parser already outputs the correct format - no conversion needed!
     */
    private convertToEffectAST(effects: any[]): any[] {
        return effects.map(effect => ({ ...effect }));
    }

    /**
     * Setup handler to execute triggered abilities
     */
    private setupExecutionHandler(): void {
        // The event bus pattern handles this automatically
        // When emitEvent is called, it triggers and executes abilities
    }

    // ========================================================================
    // QUEUE MANAGEMENT (The Bag)
    // ========================================================================

    /**
     * Add a triggered ability to the queue
     */
    private addToQueue(ability: AbilityDefinition, card: any, context: EventContext): void {
        // Determine controller (player who controls the card)
        const controller = context.player;

        if (!this.abilityQueue.has(controller)) {
            this.abilityQueue.set(controller, []);
        }

        this.abilityQueue.get(controller)!.push({
            ability,
            card,
            context,
            controller,
            timestamp: Date.now()
        });

        this.turnManager.logger.debug(`[AbilitySystem] Queued ability for ${card.name} (controller: ${controller.name})`);
    }

    /**
     * Check if a player has queued abilities
     */
    hasQueuedAbilities(player: any): boolean {
        const abilities = this.abilityQueue.get(player);
        return abilities !== undefined && abilities.length > 0;
    }

    /**
     * Get all queued abilities for a player
     */
    getPlayerQueue(player: any): QueuedAbility[] {
        return this.abilityQueue.get(player) || [];
    }

    /**
     * Check if the queue is empty
     */
    isQueueEmpty(): boolean {
        for (const abilities of this.abilityQueue.values()) {
            if (abilities.length > 0) {
                return false;
            }
        }
        return true;
    }

    /**
     * Clear all queued abilities
     */
    clearQueue(): void {
        this.abilityQueue.clear();
    }

    /**
     * Enable queue mode (The Bag)
     */
    enableQueue(): void {
        this.useQueue = true;
    }

    /**
     * Disable queue mode (immediate execution)
     */
    disableQueue(): void {
        this.useQueue = false;
    }

    /**
     * Resolve all queued abilities following Lorcana turn-order rules
     * 
     * @param playerChoice - Callback for player to choose which ability to resolve
     */
    async resolveQueuedAbilities(
        playerChoice: (player: any, abilities: QueuedAbility[]) => Promise<QueuedAbility>
    ): Promise<void> {
        // Get turn order starting with active player
        const players = this.turnManager.game.getTurnOrder();

        for (const player of players) {
            // Each player resolves all their abilities (Rule 8.7.5 & 8.7.6)
            while (this.hasQueuedAbilities(player)) {
                const abilities = this.getPlayerQueue(player);

                // Player chooses which ability to resolve (Rule 8.7.4)
                const chosen = await playerChoice(player, abilities);

                // Remove from queue
                this.removeFromQueue(chosen);

                // Resolve the ability
                await this.resolveQueuedAbility(chosen);

                // Note: New triggers added during resolution will be
                // resolved by the current player before moving on (Rule 8.7.6)
            }
        }
    }

    /**
     * Remove a specific ability from the queue
     */
    private removeFromQueue(entry: QueuedAbility): void {
        const playerAbilities = this.abilityQueue.get(entry.controller);
        if (playerAbilities) {
            const index = playerAbilities.indexOf(entry);
            if (index > -1) {
                playerAbilities.splice(index, 1);
            }
        }
    }

    /**
     * Resolve a single queued ability
     */
    private async resolveQueuedAbility(entry: QueuedAbility): Promise<void> {
        console.log(`[AbilitySystem] executing ability for ${entry.card?.name} (event=${entry.context.event})`);
        this.turnManager.logger.debug(`[AbilitySystem] Resolving queued ability for ${entry.card.name}`);
        await this.executeAbility(entry.ability, entry.card, entry.context);
    }

    // ========================================================================
    // STATIC ABILITIES (Continuous Effects)
    // ========================================================================

    /**
     * Get all static abilities currently active in the game
     */
    getAllStaticAbilities(): Array<{ card: any; ability: StaticAbility }> {
        const result: Array<{ card: any; ability: StaticAbility }> = [];

        for (const [card, abilities] of this.staticAbilities.entries()) {
            for (const ability of abilities) {
                result.push({ card, ability });
            }
        }

        return result;
    }

    /**
     * Get static abilities from a specific card
     */
    getStaticAbilitiesForCard(card: any): StaticAbility[] {
        return this.staticAbilities.get(card) || [];
    }

    /**
     * Evaluate cost modifications from static abilities
     * Used when calculating actual cost to play a card. "You pay N less" also covers a Shift cost
     * (rule 4.3.2.3), which is then given as `shiftCost`.
     */
    getModifiedCost(card: any, player: any, shiftCost?: number): number {
        const shifting = shiftCost !== undefined;
        // PRIORITIZE baseCost if available (SSoT), fallback to cost (legacy/uninitialized)
        const baseCost = shiftCost ?? card.baseCost ?? (card.cost || 0);
        let modification = 0;

        // CRITICAL FIX: On-demand parsing for cards that haven't been parsed yet
        // This fixes bugs where newly drawn cards (like second Kristoff) have empty parsedEffects
        if ((!card.parsedEffects || card.parsedEffects.length === 0) &&
            (card.abilities?.length > 0 || card.fullTextSections?.length > 0)) {
            card.parsedEffects = parseToAbilityDefinition(card);
            this.turnManager.logger.debug(`[AbilitySystem] On-demand parse for ${card.name}: ${card.parsedEffects.length} effects`);
        }


        for (const [, { amount }] of this.activeStaticEffects(e => e.type === 'cost_increase' && e.cardTypes.includes(card.type))) modification += amount;

        // Check all static abilities for cost reduction effects
        for (const [sourceCard, abilities] of this.activeStaticAbilities()) {
            // Only apply abilities from cards the player controls
            if (sourceCard.ownerId !== player.id) continue;

            for (const ability of abilities) {
                // Iterate through effects to find cost modifications
                for (const effect of ability.effects) {
                    if (effect.type === 'cost_reduction' && this.discountCovers(effect, card, sourceCard)
                        && this.staticApplies(ability, effect, sourceCard)) {
                        const reduction = this.discountAmount(effect, sourceCard);
                        modification -= reduction;
                        this.turnManager.logger.debug(`[AbilitySystem] Cost reduction: -${reduction} from ${sourceCard.name}`);
                    }
                    // "You may play items named Microbots for free" (Yokai)
                    if (!shifting && effect.type === 'play_for_free' && (effect as any).filter && this.staticApplies(ability, effect, sourceCard)
                        && this.cardMatchesFilter(card, (effect as any).filter, ctxOf(sourceCard))) return 0;

                    // Handle modify_stats with cost field (legacy format)
                    if (effect.type === 'modify_stats' && (effect as any).cost !== undefined) {
                        if (!this.staticApplies(ability, effect, sourceCard)) continue;
                        if (this.cardMatchesFilter(card, (effect as any).filter, ctxOf(sourceCard))) {
                            const amount = (effect as any).cost || 1;
                            modification -= amount;
                            this.turnManager.logger.debug(`[AbilitySystem] Cost modification: -${amount} from ${sourceCard.name}`);
                        }
                    }
                }
            }
        }

        // Also check the card being played for self-referencing static abilities
        // (like Tramp's "If you have a character named Lady in play..." or "For each character you have in play...")

        if (card.parsedEffects) {
            for (const ability of card.parsedEffects) {
                if (ability.type !== 'static') continue;
                if (!this.staticApplies(ability, undefined, card)) continue;

                for (const effect of ability.effects || []) {
                    // "If C, you may play this card for free" (Club Door)
                    if (!shifting && effect.type === 'play_for_free' && !effect.filter && !effect.target && !effect.payWith
                        && this.staticApplies(ability, effect, card)) return 0;

                    // "If you have a character named Lady in play, you pay 1 ⬡ less to play this character." (Tramp)
                    if (effect.type === 'cost_reduction' && this.isOwnDiscount(effect) && this.staticApplies(ability, effect, card)) {
                        const reduction = this.discountAmount(effect, card);
                        modification -= reduction;
                        this.turnManager.logger.debug(`[AbilitySystem] Self cost reduction: -${reduction} for ${card.name} (condition met)`);
                    }

                    if (effect.type === 'cost_reduction_per_character' && effect.appliesTo === 'self') {
                        const reductionPerCard = effect.reductionPerCharacter || 1;
                        const count = player.play.filter((c: any) => this.cardMatchesFilter(c, effect.filter, ctxOf(card))).length;
                        const totalReduction = count * reductionPerCard;
                        modification -= totalReduction;
                        this.turnManager.logger.debug(`[AbilitySystem] Cost reduction per character: -${totalReduction} (${count} cards x ${reductionPerCard}) for ${card.name}`);
                    }

                    // Handle cost_reduction_per_card (e.g. Kristoff - Reindeer Keeper: "For each song card in your discard")
                    if (effect.type === 'cost_reduction_per_card' && effect.appliesTo === 'self' && (shifting || !effect.shiftOnly)) {
                        const reductionPerCard = effect.reductionPerCard || 1;
                        const location = effect.location || 'play'; // Default to play if not specified, though 'per_character' covers play usually
                        const zones: Record<string, any[]> = { discard: player.discard, hand: player.hand };
                        const count = (zones[location] ?? []).filter((c: any) => this.cardMatchesFilter(c, effect.filter, ctxOf(card))).length;
                        const totalReduction = count * reductionPerCard;
                        modification -= totalReduction;
                        this.turnManager.logger.debug(`[AbilitySystem] Cost reduction per card (${location}): -${totalReduction} (${count} cards x ${reductionPerCard}) for ${card.name}`);
                    }
                }
            }
        }

        // Apply Temporary/Global Cost Reductions (e.g. Lantern, "Your characters cost 1 less")
        if (player.costReductions && player.costReductions.length > 0) {
            const applicableReductions = player.costReductions.filter((r: any) => costReductionCovers(r, card, shifting));

            const totalReduction = applicableReductions.reduce((sum: number, r: any) => sum + r.amount, 0);
            modification -= totalReduction;

            if (totalReduction > 0) {
                this.turnManager.logger.debug(`[AbilitySystem] Global cost reduction: -${totalReduction} for ${card.name}`);
            }
        }

        return Math.max(0, baseCost + modification);
    }

    /**
     * Evaluate shift cost modifications from static abilities
     * Used when calculating actual cost to shift a card. `onto` is the character it would go on, where
     * that is known: Belle - Always Reading makes only the shift onto herself cheaper.
     */
    getModifiedShiftCost(card: any, player: any, baseShiftCost: number, onto?: any): number {
        let modification = 0;

        // Check all static abilities for shift cost reduction effects
        for (const [sourceCard, abilities] of this.activeStaticAbilities()) {
            // Only apply abilities from cards the player controls
            if (sourceCard.ownerId !== player.id) continue;

            for (const ability of abilities) {
                for (const effect of ability.effects) {
                    // Handle shift_cost_reduction effect type (cast to any for dynamic checking)
                    const effectAny = effect as any;
                    if (effectAny.type === 'shift_cost_reduction' && (!effectAny.onto || onto?.instanceId === sourceCard.instanceId)) {
                        if (!this.staticApplies(ability, effectAny, sourceCard)) {
                            continue;
                        }
                        if (this.cardMatchesFilter(card, effectAny.filter, ctxOf(sourceCard))) {
                            const amount = effectAny.amount || 1;
                            modification -= amount;
                            this.turnManager.logger.debug(`[AbilitySystem] Shift cost reduction: -${amount} from ${sourceCard.name}`);
                        }
                    }
                }
            }
        }

        // Check the card's own abilities for self-referencing shift cost reductions
        if (card.parsedEffects) {
            for (const ability of card.parsedEffects) {
                if (ability.type !== 'static') continue;
                if (!gateOpen(ability.gate, { turnManager: this.turnManager, player, card })) continue;

                for (const effect of ability.effects || []) {
                    if (effect.type === 'shift_cost_reduction' && !effect.onto) {
                        if (!this.staticApplies(ability, effect, card)) {
                            continue;
                        }
                        const amount = effect.amount || 1;
                        modification -= amount;
                        this.turnManager.logger.debug(`[AbilitySystem] Self shift cost reduction: -${amount} for ${card.name}`);
                    }
                }
            }
        }

        return this.getModifiedCost(card, player, baseShiftCost + modification);
    }

    /**
     * Calculate modified move cost for a character moving to a location
     */
    getModifiedMoveCost(character: any, location: any): number {
        const baseMoveCost = location.moveCost || 0;
        let modification = 0;

        const player = this.turnManager.game.getPlayer(character.ownerId);

        // 1. Check Active Effects (Global)
        // e.g. "Your characters move for free"
        if (this.turnManager.game.state.activeEffects) {
            this.turnManager.game.state.activeEffects.forEach((effect: any) => {
                if (effect.move_cost_reduction) {
                    // Check target filter
                    if (this.cardMatchesFilter(character, effect.target)) {
                        modification -= effect.move_cost_reduction;
                    }
                }
                // Handle new 'move_cost_modifier' type
                if (effect.type === 'move_cost_modifier' || effect.type === 'move_cost_reduction') {
                    // TODO: Robust target checking (is it modifying THIS character?)
                    // For now assuming simplistic global or character-specific match
                }
            });
        }

        // 2. Static abilities ON THE DESTINATION LOCATION — "your <filtered> characters may move
        //    here for free/less" (Sorcerer's Tower, Jolly Roger, Sherwood Forest, RLS Legacy).
        //    APP-612 batch 15: the `player_move_cost` marker carries a character filter that was
        //    previously IGNORED — Jolly Roger freed non-Pirates, etc. Honour the filter, the
        //    "your characters" ownership, the `conditional` wrapper (RLS), and the amount sign
        //    (these are always reductions; RLS encodes it as amount:-2, others as 'free').
        if (this.staticAbilities.has(location)) {
            const abilities = (this.staticAbilities.get(location) || []).filter(a => this.isGateOpen(a, location));
            abilities.forEach(ability => {
                if (ability.type !== 'static' || !ability.effects) return;
                (ability.effects as any[]).forEach(rawEffect => {
                    let effect = rawEffect;
                    // Unwrap conditional markers (RLS Legacy: "If you have a character here, …").
                    if (effect?.type === 'conditional') {
                        const locOwner = this.turnManager.game.getPlayer(location.ownerId);
                        if (effect.condition && !this.legacyCondition(effect.condition, locOwner, location)) return;
                        effect = effect.effect;
                    }
                    if (!effect || (effect.type !== 'move_cost_reduction' && effect.type !== 'move_cost_modifier')) return;

                    const tgt = effect.target;
                    if (tgt && typeof tgt === 'object' && tgt.type === 'player_move_cost') {
                        // "your characters" — the moving character must belong to the location's owner.
                        if (character.ownerId !== location.ownerId) return;
                        // and match the name/subtype filter, when present.
                        if (tgt.filter && !this.cardMatchesFilter(character, tgt.filter, ctxOf(location))) return;
                    }

                    const amount = effect.amount;
                    if (amount === 'free' || amount === 99) {
                        modification = -999; // free
                    } else if (typeof amount === 'number') {
                        // All move_cost_modifier markers are reductions; magnitude only (RLS: -2).
                        modification -= Math.abs(amount);
                    }
                });
            });
        }

        // 3. Static abilities on ANY card the moving player controls that reduce move-to-location
        //    cost. Covers the legacy "This character moves for 1 less" (move_cost_reduction/self)
        //    AND the APP-612 batch 15 `move_to_location` cost markers (Map of Treasure Planet —
        //    "your characters" — and Raksha — "this character"). Map is an Item, so it is NOT the
        //    moving character; iterate every controlled source, not just `character`.
        for (const [sourceCard, abilities] of this.activeStaticAbilities()) {
            if (sourceCard.ownerId !== character.ownerId) continue;
            for (const ability of abilities) {
                if (ability.type !== 'static' || !ability.effects) continue;
                for (const effect of ability.effects as any[]) {
                    // Legacy: "This character moves for N less."
                    if (effect.type === 'move_cost_reduction' && effect.target === 'self') {
                        if (sourceCard.instanceId === character.instanceId && typeof effect.amount === 'number') {
                            modification -= effect.amount;
                        }
                        continue;
                    }
                    // move_to_location cost marker: `cost_reduction` whose target names who it helps.
                    if (effect.type === 'cost_reduction' && effect.target?.type === 'move_to_location') {
                        const inner = effect.target.target;
                        const applies =
                            inner?.type === 'self'
                                ? sourceCard.instanceId === character.instanceId
                                // all_characters(+mine) / any: the reduction covers the owner's characters,
                                // and we already scoped to sourceCard.ownerId === character.ownerId.
                                : true;
                        if (!applies) continue;
                        if (!this.staticApplies(ability, effect, sourceCard)) continue;
                        const reduction = effect.reduction ?? effect.amount ?? 1;
                        modification -= reduction;
                    }
                }
            }
        }

        return Math.max(0, baseMoveCost + modification);
    }

    /**
     * Evaluate stat modifications from static abilities
     * Used when calculating current strength/willpower
     */
    getModifiedStat(card: any, stat: 'strength' | 'willpower' | 'lore'): number {
        // Use the centralized stat calculator which correctly handles base stats and active effects
        // This prevents double-counting of static abilities that are already registered as active effects
        let val = 0;

        switch (stat) {
            case 'strength':
                val = getCurrentStrength(card, this.turnManager.game.state);
                break;
            case 'willpower':
                val = getCurrentWillpower(card, this.turnManager.game.state);
                break;
            case 'lore':
                val = getCurrentLore(card, this.turnManager.game.state);
                break;
        }

        // Apply Static Abilities (Continuous Effects)
        // These are stored in this.staticAbilities and not always in activeEffects
        for (const [sourceCard, abilities] of this.activeStaticAbilities()) {
            // Check if source card is in play (or acts from other zones if specified)
            if (sourceCard.zone !== ZoneType.Play) continue;

            for (const ability of abilities) {
                for (const effect of ability.effects) {
                    // Check if effect modifies the requested stat
                    if (effect.type === 'modify_stats') {
                        const amount = this.getStatModificationAmount(effect, stat, sourceCard);
                        if (amount === 0) continue;


                        if (!this.staticApplies(ability, effect, sourceCard)) continue;

                        // Determine if this card is the target
                        const isTarget = this.staticEffectTargets(card, (effect as any).target, sourceCard);

                        // If target, apply amount
                        if (isTarget) {
                            val += amount;
                            this.turnManager.logger.debug(`[AbilitySystem] Static Stat Mod: ${amount >= 0 ? '+' : ''}${amount} ${stat} for ${card.name} from ${sourceCard.name}`);
                        }
                    }
                }
            }
        }

        // Check for specific triggered/conditional bonuses on the card itself (e.g. "When X, this gets +1 Lore")
        // This handles "during_your_turn_conditional" used in actions.ts:calculateConditionalLore
        // These are typically legacy or specific triggers not yet fully migrated to activeEffects
        if (stat === 'lore' && card.parsedEffects) {
            let conditionalModification = 0;
            card.parsedEffects.forEach((ability: any) => {
                if (ability.trigger === 'during_your_turn_conditional' &&
                    ability.action === 'conditional_lore_buff') {

                    // Check condition
                    const params = ability.params?.condition;
                    if (params?.type === 'cards_left_discard') {
                        const threshold = params.threshold || 1;

                        // Access turn history from game state
                        const turnHistory = this.turnManager.game.state.turnHistory;
                        const turnCount = this.turnManager.game.state.turnCount;

                        // Count cards that left discard this turn using ZoneType string literals
                        const cardsLeftDiscard = turnHistory?.zoneChanges?.filter(
                            (zc: any) => zc.fromZone === 'Discard' && zc.turnNumber === turnCount
                        ).length || 0;

                        if (cardsLeftDiscard >= threshold) {
                            const loreBonus = typeof ability.amount === 'number' ? ability.amount : 0;
                            conditionalModification += loreBonus;
                            this.turnManager.logger.debug(`[AbilitySystem] Conditional Lore: +${loreBonus} for ${card.name} (${cardsLeftDiscard} cards left discard).`);
                        }
                    }
                }
            });
            val += conditionalModification;
        }

        return Math.max(stat === 'strength' ? this.strengthFloor(card) : 0, val);
    }

    /** "Your characters' ¤ can't be reduced below their printed value." Otherwise 0. */
    strengthFloor(card: any): number {
        return [...this.activeStaticEffects(e => e.type === 'strength_floor')]
            .some(([source, effect]) => this.staticEffectTargets(card, effect.target, source)) ? card.baseStrength ?? 0 : 0;
    }

    /**
     * Get the effective keywords for a card, including those granted by static abilities
     * e.g. "During your turn, this character has Ward"
     */


    /**
     * Get the modified Resist value for a card
     * Aggregates Resist from base stats, static abilities, and active effects
     */
    getModifiedResist(card: any, player: any): number {
        let resist = 0;

        // 0. Check meta.resist (set by recalculateEffects or tests, fallback for manual setup)
        if (card.meta?.resist && typeof card.meta.resist === 'number') {
            resist += card.meta.resist;
        }

        // 1. Card's own native Resist (from parsedEffects - e.g., Troubadour "Resist +1")
        // Only check if meta.resist wasn't set (avoid double-counting when recalculate already ran)
        if (!card.meta?.resist && card.parsedEffects) {
            for (const effect of card.parsedEffects) {
                if (effect.type === 'static' && effect.keyword === 'resist' && effect.value) {
                    resist += effect.value;
                }
                // Also check for keyword_resist format
                if (effect.action === 'keyword_resist' && effect.amount) {
                    resist += effect.amount;
                }
            }
        }

        // 2. Card's keywords array (may include Resist from base card data)
        // Only check if meta.resist wasn't set
        if (!card.meta?.resist && card.keywords) {
            for (const kw of card.keywords) {
                if (typeof kw === 'string' && kw.toLowerCase().startsWith('resist')) {
                    const match = kw.match(/resist\s*\+?(\d+)/i);
                    if (match) {
                        resist += parseInt(match[1]);
                    }
                }
            }
        }

        // 3. Static Abilities (Continuous) - other cards granting Resist to this card
        for (const [sourceCard, abilities] of this.activeStaticAbilities()) {
            // Check if source card is in play
            if (sourceCard.zone !== ZoneType.Play) continue;

            for (const ability of abilities) {
                for (const effect of ability.effects) {
                    if (!this.staticApplies(ability, effect, sourceCard)) continue;

                    // Check if ability grants Resist
                    let amount = 0;
                    if (effect.type === 'grant_keyword' && effect.keyword?.toLowerCase() === 'resist') {
                        amount = this.staticAmount(effect.amount ?? 0, sourceCard);
                    } else if (effect.type === 'keyword' && effect.keyword?.toLowerCase() === 'resist') {
                        amount = effect.keywordValueNumber || 0;
                    }

                    if (amount > 0) {
                        // Check targeting
                        let isTarget = false;

                        // Determine target - check if 'target' exists on the effect type
                        const target = 'target' in effect ? effect.target : undefined;

                        // Uses the shared static-target matcher. This block used to handle
                        // only self/your_characters/all_characters and carried an "add other
                        // target types as needed" comment, so a Resist grant aimed at
                        // other_characters, opposing_characters or all_friendly_characters
                        // silently applied to NOBODY. (APP-617)
                        isTarget = this.staticEffectTargets(card, target, sourceCard);

                        if (isTarget) {
                            resist += amount;
                        }
                    }
                }
            }
        }

        // 3. Active Effects (Temporary/Turn-based)
        if (this.turnManager.game && this.turnManager.game.state.activeEffects) {
            for (const e of this.turnManager.game.state.activeEffects) {
                // Cast to ActiveEffect to access properties like keyword, value, targetCardId
                // The state defines it as ContinuousEffect, but runtime usage implies ActiveEffect structure
                const effect = e as unknown as ActiveEffect;

                // Check targeting
                const isTarget = effect.targetCardId === card.instanceId ||
                    (effect.targetCardId && effect.targetCardId.includes(card.instanceId)) || // handle targetCardIds? activeEffect def has targetCardId string. Code assumed array.
                    (effect.sourceCardId === card.instanceId && (effect as any).target === 'self');

                if (!isTarget) continue;

                // Check condition
                if (effect.condition && !this.evaluateEffectCondition({ type: effect.condition }, player, card)) {
                    continue;
                }

                // Check for 'grant_keyword' (Modern) OR 'modification' with 'grant_keyword' (Legacy/Actions)
                let kw = '';
                let val = 0;

                if (effect.type === 'grant_keyword' && effect.keyword) {
                    kw = effect.keyword.toLowerCase();
                    val = effect.value || 0;
                } else if ((effect as any).type === 'modification' && (effect as any).modificationType === 'grant_keyword') {
                    // Start of legacy support
                    const params = (effect as any).params;
                    if (params && params.keyword) {
                        kw = params.keyword.toLowerCase();
                        // Legacy often puts the value in the string "Resist +1"
                    }
                }

                if (kw && kw.startsWith('resist')) {
                    // Parse amount from string like "Resist +2" or just "Resist" (default 1?)
                    // Usually stored as "Resist +N"
                    if (kw.includes('+')) {
                        const match = kw.match(/\+(\d+)/);
                        if (match) {
                            resist += parseInt(match[1]);
                        }
                    } else if (kw === 'resist') {
                        // If just "Resist" without number, assume 1? Or look for effect.value?
                        // effect.value implies amount.
                        if (val > 0) {
                            resist += val;
                        } else {
                            // Fallback if no value found but keyword is just 'resist'
                            // This might be risky if it's "Resist +0" ?
                            // But usually Resist means at least 1.
                            // Let's assume if it matched "resist" exact string it might need a value.
                            // But the regex above handles "+N".
                        }
                    }
                }
            }
        }

        return resist;
    }

    /**
     * Get the effective keywords for a card, including those granted by static abilities AND active effects
     * e.g. "During your turn, this character has Ward"
     */
    getModifiedKeywords(card: any, player: any): string[] {
        // Start with base keywords (SSoT)
        // Use a Set to avoid duplicates
        const keywords = new Set<string>(card.baseKeywords || []);

        // Helper to add keywords from effects
        const processEffects = (abilities: any[], sourceCard: any) => {
            for (const ability of abilities) {
                if (!this.staticApplies(ability, undefined, sourceCard)) continue;

                // BACKWARDS COMPATIBILITY: Handle old test format with action: 'keyword_X'
                if (ability.action && ability.action.startsWith('keyword_')) {
                    if (sourceCard.instanceId === card.instanceId) {
                        const keywordName = ability.action.replace('keyword_', '');
                        // Capitalize first letter
                        const capitalizedKeyword = keywordName.charAt(0).toUpperCase() + keywordName.slice(1);
                        keywords.add(capitalizedKeyword);
                    }
                    continue; // Skip to next ability
                }

                // "When you play this character, chosen character gains Rush" is not a keyword this card has
                if (ability.type && ability.type !== 'static') continue;

                // BACKWARDS COMPATIBILITY: Handle ability-level keyword field
                if (ability.keyword && ability.type === 'static') {
                    if (sourceCard.instanceId === card.instanceId) {
                        // Capitalize first letter
                        const capitalizedKeyword = ability.keyword.charAt(0).toUpperCase() + ability.keyword.slice(1);
                        keywords.add(capitalizedKeyword);
                    }
                }

                // Skip if no effects array
                if (!ability.effects || !Array.isArray(ability.effects)) continue;

                for (const effect of ability.effects) {
                    if (!this.staticApplies(ability, effect, sourceCard)) continue;

                    // Handle 'grant_keyword' and simple 'keyword' type
                    if (effect.type === 'grant_keyword' || effect.type === 'keyword') {
                        // Check target/filter
                        let isTarget = false;

                        const target = 'target' in effect ? effect.target : undefined;

                        // Shared static-target matcher — see the note on the Resist path.
                        // Keyword grants had the same two-case approximation, so
                        // "your other X characters gain Evasive" granted it to nobody.
                        isTarget = this.staticEffectTargets(card, target, sourceCard);

                        if (isTarget) {
                            if ('keyword' in effect && effect.keyword) keywords.add(effect.keyword);
                            // this.turnManager.logger.debug(`[AbilitySystem] Granting keyword ${effect.keyword} to ${card.name} from ${sourceCard.name}`);
                        }
                    }
                }
            }
        };


        // 1. Check the card's own parsedEffects (for test cards and backwards compatibility)
        if (card.parsedEffects && Array.isArray(card.parsedEffects)) {
            processEffects(card.parsedEffects, card);
        }

        // 2. Check global static abilities (registered from other cards)
        for (const [sourceCard, abilities] of this.activeStaticAbilities()) {
            if (sourceCard.zone !== ZoneType.Play && sourceCard.zone !== ZoneType.Inkwell) continue; // Inkwell items might have static abilities? usually just Play
            // Only active cards
            if (sourceCard.zone !== ZoneType.Play) continue;

            processEffects(abilities, sourceCard);
        }

        // 3. Check Active Effects
        if (this.turnManager.game && this.turnManager.game.state.activeEffects) {
            for (const e of this.turnManager.game.state.activeEffects) {
                const effect = e as unknown as ActiveEffect;

                // Check targeting
                const isTarget = effect.targetCardId === card.instanceId ||
                    ((effect as any).targetCardIds && (effect as any).targetCardIds.includes(card.instanceId)) ||
                    (effect.sourceCardId === card.instanceId && (effect as any).target === 'self');

                if (!isTarget || !isInForce(this.turnManager.game.state, effect, card)) continue;

                // Check condition
                if (effect.condition && !this.evaluateEffectCondition({ type: effect.condition }, player, card)) {
                    continue;
                }

                if (effect.type === 'grant_keyword' && effect.keyword) {
                    keywords.add(effect.keyword);
                }
                // The form an effect that says "gains Evasive this turn" leaves (stat-family).
                if ((e as any).modificationType === 'grant_keyword' && (e as any).params?.keyword) {
                    keywords.add((e as any).params.keyword);
                }
            }
        }

        const lost = this.getLostKeywords(card);
        return Array.from(keywords).filter(k => !lost.includes(k.toLowerCase()));
    }

    /**
     * Evaluate a condition attached to a specific effect
     * This mirrors checkConditionForLore in actions.ts
     */
    private evaluateEffectCondition(condition: any, player: any, card: any): boolean {
        return !condition || this.legacyCondition(condition, player, card);
    }

    /** Is this discount for the card that says it: "you pay 1 ⬡ less to play this character"? */
    private isOwnDiscount({ filter, target }: any): boolean {
        return target?.type === 'self' || !!filter?.self || (!filter && !target);
    }

    /** Does a discount given by a card in play apply to playing this one? */
    private discountCovers(effect: any, card: any, source: any): boolean {
        const { filter, target } = effect;
        // Any target but 'play' is something else you pay less for: moving to a location, the next card
        if (this.isOwnDiscount(effect) || (target && target.type !== 'play')) return false;
        return this.cardMatchesFilter(card, target ? target.filter ?? { cardType: target.cardType } : filter, ctxOf(source));
    }

    private discountAmount(effect: any, source: any): number {
        return this.staticAmount(effect.amount ?? effect.reduction ?? 1, source);
    }

    /**
     * Check if a card matches a filter
     */
    /**
     * Does a continuous (static) effect's target spec include `card`?
     *
     * This used to be two lines inline: `self` matched the source, `all_characters` matched
     * EVERYTHING, and every other target type matched nothing. Both halves were wrong:
     *
     *  - Grand Duke ("Your OTHER Prince, Princess, King, and Queen characters get +1 ¤")
     *    parses to `all_characters` + `{mine: true, subtypes: [...], other: true}`. With the
     *    filter ignored it buffed the Grand Duke himself, unrelated non-royal characters,
     *    and the OPPONENT'S characters. Silently wrong in the player's favour.
     *  - `your_characters` / `other_characters` matched nothing, so ~50 cards' buffs and
     *    keyword grants silently applied to nobody.
     *
     * Ownership, "other", and subtype filters are all honoured here. An unrecognised target
     * type returns false and is reported — never silently treated as "everything".
     */
    staticEffectTargets(card: any, targetSpec: any, sourceCard: any): boolean {
        const type = typeof targetSpec === 'string' ? targetSpec : targetSpec?.type;
        // Ursula - Sea Witch Queen carries `other` on the target itself.
        const filter = { ...(targetSpec?.other && { other: true }), ...targetSpec?.filter };

        // No target, or an explicit self target, means the source card only.
        if (!type || type === 'self') {
            return card.instanceId === sourceCard.instanceId;
        }

        const sameOwner = card.ownerId === sourceCard.ownerId;

        let inScope: boolean;
        switch (type) {
            case 'all_characters':
                inScope = true;
                break;
            case 'all_friendly_characters':
            case 'your_characters':
            case 'my_characters':
            case 'other_characters':
                inScope = sameOwner;
                break;
            case 'all_opposing_characters':
            case 'each_opposing_character':
            case 'opposing_characters':
                inScope = !sameOwner;
                break;
            case 'all_opposing_items':
                return !sameOwner && card.type === 'Item';
            case 'all_items':
                return (sameOwner || !(targetSpec.mine || filter.mine)) && card.type === 'Item' && this.cardMatchesFilter(card, filter, ctxOf(sourceCard));
            case 'challenging_character':
                return card.instanceId === this.turnManager.game.state.challenge?.attackerId;
            case 'your_items':
            case 'your_locations':
            case 'other_locations':
                return sameOwner && card.type === (type === 'your_items' ? 'Item' : 'Location')
                    && (type !== 'other_locations' || card.instanceId !== sourceCard.instanceId)
                    && this.cardMatchesFilter(card, filter, ctxOf(sourceCard));
            default:
                this.turnManager.logger.error(
                    `[AbilitySystem] UNIMPLEMENTED static target type '${type}' on ` +
                    `"${sourceCard.fullName || sourceCard.name}" — this continuous effect ` +
                    `applies to nobody. This is a bug, not a rules outcome.`
                );
                return false;
        }

        if (!inScope) return false;
        if (card.type !== 'Character') return false;

        // "your OTHER characters" excludes the source card.
        if ((type === 'other_characters' || filter.other === true)
            && card.instanceId === sourceCard.instanceId) {
            return false;
        }

        // Ownership filters carried on the filter rather than the target type.
        if (filter.mine === true && !sameOwner) return false;
        if ((filter.opponent === true || filter.opposing === true) && sameOwner) return false;

        return this.cardMatchesFilter(card, filter, ctxOf(sourceCard));
    }

    /**
     * Card-filter predicate. Delegates to the single implementation in `card-filter.ts`.
     *
     * This used to be its own matcher understanding ONLY cardType/subtype/stat-bounds — it
     * did not know `mine`, `other`, `subtypes` or `name`, so those keys were silently
     * ignored on every static-ability path. That is APP-613 (Grand Duke buffing the
     * opponent's board). See docs/filter-unification.md.
     *
     * `context` is optional only because not every call site has a source card in scope.
     * Where a filter uses an ownership key and no context is supplied, the unified predicate
     * reports it and fails the match rather than silently passing.
     */
    private cardMatchesFilter(card: any, filter: any, context?: { player?: { id: string }, card?: any }): boolean {
        return matchesFilter(card, filter, context, this.turnManager?.logger);
    }

    /**
     * Check if an effect applies to a specific card
     */
    private effectAppliesToCard(effect: any, targetCard: any, sourceCard: any): boolean {
        // If no target specified, affects self
        if (!effect.target) {
            return targetCard.instanceId === sourceCard.instanceId;
        }

        // Check target type
        const target = effect.target;

        if (target.type === 'self') {
            return targetCard.instanceId === sourceCard.instanceId;
        }

        if (target.type === 'all_characters' || target.type === 'all_friendly_characters') {
            // Affects all characters (or all friendly characters)
            if (targetCard.type !== 'Character') return false;

            // Check if target is friendly (same owner)
            if (target.type === 'all_friendly_characters') {
                return targetCard.ownerId === sourceCard.ownerId;
            }

            return true;
        }

        // For other target types, assume it doesn't apply (needs more implementation)
        return false;
    }

    /** The amount of a continuous effect, which may be counted: "+1 ◊ for each item you have in play". */
    staticAmount(amount: any, sourceCard: any): number {
        if (typeof amount === 'number') return amount;
        const player = this.turnManager?.game?.state?.players?.[sourceCard?.ownerId];
        return isPerAmount(amount) && player ? perAmount(amount, { turnManager: this.turnManager, player, card: sourceCard }) : 0;
    }

    /**
     * Get stat modification amount from effect
     * @param effect The effect to evaluate
     * @param stat The stat being modified
     * @param sourceCard The card with the ability (for dynamic calculations)
     */
    private getStatModificationAmount(effect: any, stat: string, sourceCard?: any): number {
        // Check if effect has modifiers map
        if (effect.modifiers && effect.modifiers[stat] !== undefined) {
            return effect.modifiers[stat];
        }

        if (effect.stat === stat && effect.amount !== undefined) return this.staticAmount(effect.amount, sourceCard);

        // No modification for this stat
        return 0;
    }

    /**
     * Clear cached modifiers (call when game state changes)
     */
    clearModifierCache(): void {
        this.staticAbilityModifiers.clear();
    }

    /**
     * Get event bus (for direct access if needed)
     */
    getEventBus(): EventBus {
        return this.eventBus;
    }

    /**
     * Get executor (for direct access if needed)
     */
    getExecutor(): EffectExecutor {
        return this.executor;
    }
    /**
     * Execute abilities for an Action card immediately
     */
    async executeActionCard(card: any, player: any, targetCard?: any, payload?: any): Promise<void> {
        const triggered: { listener: AbilityListener; context: any }[] = [];
        this.chosenByAction.set(card, triggered);
        try {
            await this.resolveActionText(card, player, targetCard, payload);
        } finally {
            this.chosenByAction.delete(card);
        }
        for (const { listener, context } of triggered) await this.executeAbility(listener.ability, listener.card, context);
    }

    private async resolveActionText(card: any, player: any, targetCard?: any, payload?: any): Promise<void> {
        this.turnManager.logger.debug(`[AbilitySystem] executeActionCard called for ${card.name} target=${targetCard?.name}`);
        // Parse abilities (use cached if available)
        const abilities = (card.parsedEffects && card.parsedEffects.length > 0)
            ? card.parsedEffects
            : parseToAbilityDefinition(card);

        // One for the whole card: the target the player named answers its first choice, not every one
        const eventContext = {
            player,
            sourceCard: card,
            targetCard,
            presetTargetUsed: false,
            event: GameEvent.CARD_PLAYED, // Treat as card played event
            timestamp: Date.now()
        };
        for (const ability of abilities) {
            if ((ability as any).event === GameEvent.CARD_DISCARDED) continue; // "when you discard this card"
            if (!gateOpen((ability as any).gate, { turnManager: this.turnManager, player, card })) {
                this.turnManager.logger.effect(card.name, `had no effect: condition not met`);
                continue;
            }
            // A triggered ability's condition belongs to its trigger, not to playing the card.
            const condition = (ability as any).condition;
            if (condition && ability.type !== 'triggered' && knowsLegacyCondition(condition, false)
                && !this.legacyCondition(condition, player, card)) {
                this.turnManager.logger.effect(card.name, `had no effect: condition not met`);
                continue;
            }
            const gameContext: GameContext = {
                player,
                card,
                gameState: this.turnManager.game,
                eventContext,
                abilityName: ability.abilityName || card.name,
                abilityText: ability.rawText,
                modalChoice: payload?.modalChoice
            };

            // If type is 'modal', we treat it as an effect to execute directly.
            if ((ability as any).type === 'modal') {
                const effect = ability as any;
                await this.executor.execute(effect, gameContext);
            }

            // If type is 'triggered' or 'activated' or 'resolution' (for Action cards), execute its effects
            else if ((ability as any).type === 'triggered' || (ability as any).type === 'activated' || (ability as any).type === 'resolution') {
                const triggeredAbility = ability as TriggeredAbility; // or ActivatedAbility (compatible structure for effects)
                const effects = triggeredAbility.effects || [];
                for (const effect of effects) {
                    if (!this.effectConditionHolds(effect, player, card)) continue;
                    try {
                        this.turnManager.logger.debug(`[AbilitySystem] Executing action effect: ${effect.type}`);
                        console.log('[AbilitySystem] Executing action effect:', JSON.stringify(effect));
                        // Propagate duration from ability to effect if not present
                        const effectWithDuration = {
                            ...effect,
                            duration: (effect as any).duration || ability.duration
                        };
                        await this.executor.execute(effectWithDuration, gameContext);
                    } catch (error) {
                        this.turnManager.logger.error(`[AbilitySystem] Error executing action effect:`, error);
                    }
                }
            }
            // If type is 'static' or 'activated' (Action card effects), execute its effect(s)
            else if ((ability as any).type === 'static' || (ability as any).type === 'activated') {
                const staticAbility = ability as any;
                // Handle single effect (legacy static)
                if (staticAbility.effect) {
                    try {
                        await this.executor.execute(staticAbility.effect, gameContext);
                    } catch (error) {
                        this.turnManager.logger.error(`[AbilitySystem] Error executing static/activated action effect:`, error);
                    }
                }
                // Handle effects array (activated/new static)
                if (staticAbility.effects && Array.isArray(staticAbility.effects)) {
                    for (const effect of staticAbility.effects) {
                        // Skip metadata-only effects that aren't executable
                        // sing_cost is metadata about WHO can sing the song, not an executable effect
                        if (effect.type === 'sing_cost') {
                            this.turnManager.logger.debug(`[AbilitySystem] Skipping metadata effect: sing_cost (minCost: ${effect.minCost})`);
                            continue;
                        }
                        // What this action itself costs, not what later cards do (Next Stop, Olympus).
                        if (effect.type === 'cost_reduction_per_character'
                            || (ability.type === 'static' && effect.type === 'cost_reduction' && !effect.filter)) continue;
                        if (!this.effectConditionHolds(effect, player, card)) continue;

                        try {
                            await this.executor.execute(effect, gameContext);
                        } catch (error) {
                            this.turnManager.logger.error(`[AbilitySystem] Error executing static/activated action effect from list:`, error);
                        }
                    }
                }
            }
        }
    }

    /**
     * Cleanup temporary abilities at end of turn
     * Removes abilities marked as 'until_end_of_turn'
     */
    cleanupTurnBasedAbilities(): void {
        this.turnManager.logger.debug('[AbilitySystem] Cleaning up turn-based abilities...');

        // Parse each card once and cache the results
        const cardAbilities: Map<any, any[]> = new Map();
        this.registeredCards.forEach(card => {
            const abilities = parseToAbilityDefinition(card);
            cardAbilities.set(card, abilities);
        });

        // Find cards with GRANTED temporary abilities (not permanent abilities with timed effects)
        // CRITICAL: Permanent abilities from card text should NEVER be unregistered
        // Only abilities that were dynamically added with duration='until_end_of_turn' should be cleaned up
        const cardsToReparse: any[] = [];
        cardAbilities.forEach((abilities, card) => {
            // Check if card has any dynamically-granted temporary abilities
            // Permanent abilities (from card text) have no 'grantedBy' or similar marker
            const hasTemporary = abilities.some(a =>
                a.duration === 'until_end_of_turn' && a.grantedBy !== undefined
            );
            if (hasTemporary) {
                cardsToReparse.push(card);
            }
        });


        // Unregister and re-register cards that had temporary abilities
        // This removes the temporary listeners from the event bus
        let listenersRemoved = 0;
        cardsToReparse.forEach(card => {
            this.eventBus.unregister(card);
            listenersRemoved++;

            // Re-register all permanent triggered abilities
            const abilities = cardAbilities.get(card)!;
            abilities.forEach(ability => {
                // Only skip abilities that are EXPLICITLY temporary grants
                const isTemporaryGrant = ability.duration === 'until_end_of_turn' && ability.grantedBy !== undefined;
                if (ability.type === 'triggered' && !isTemporaryGrant) {
                    this.eventBus.register(ability, card);
                }
            });
        });

        // Log cleanup summary
        if (listenersRemoved > 0) {
            if (listenersRemoved > 0) {
            }
        }

        this.turnManager.logger.debug('[AbilitySystem] Cleaned up temporary abilities from ' + cardsToReparse.length + ' card(s)');
    }
}
