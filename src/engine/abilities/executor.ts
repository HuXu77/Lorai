/**
 * EffectExecutor - Lorcana Card Ability Execution Engine
 * ======================================================
 * 
 * This is the core executor that interprets parsed card abilities (EffectAST nodes)
 * and executes them against the game state. It handles 100+ different effect types,
 * targeting patterns, and conditional logic.
 * 
 * ARCHITECTURE:
 * - Main executor with 98 effect handler methods
 * - Family handlers for related effects (cost, damage, ready/exert, deck manipulation)
 * - Targeting resolution system
 * - Condition evaluation system
 * - Choice/modal effect handling
 * 
 * SUPPORTED FEATURES:
 * - Core Effects: damage, heal, draw, discard, banish, etc.
 * - Stat Modifications: strength, willpower, lore
 * - Keywords: grant abilities like Evasive, Challenger, etc.
 * - Restrictions: can't quest, can't challenge, etc.
 * - Deck Manipulation: search, reveal, shuffle, look
 * - Zone Changes: hand, play, discard, deck, inkwell
 * - Opponent Interactions: opponent choice, reveal hand, discard
 * - Conditional Logic: if/then, while conditions, count checks
 * - Complex Mechanics: for_each loops, modal choices, sequences
 * 
 * USAGE:
 * ```typescript
 * const executor = new EffectExecutor(turnManager);
 * await executor.execute(effectAST, context);
 * ```
 * 
 * ORGANIZATION:
 * - Initialization & Helpers: Constructor, setup, and helper methods
 * - Main Execution: Core switch statement routing to family handlers
 * - Core Effect Handlers: Basic effects (damage, heal, etc.)
 * - Advanced Effect Handlers: Complex interactions and state changes
 * - Complex Mechanics: Nested effects, loops, and special logic
 * - Targeting & Conditions: Target resolution and condition evaluation
 * 
 * TESTING:
 * See: src/tests/abilities/tdd-batch*.test.ts for comprehensive test coverage
 * 
 * @module EffectExecutor
 * @since 1.0.0
 */

import type { EffectAST, TargetAST, ConditionAST, Expression } from './effect-ast';
import { matchesFilter } from './card-filter';
import { GameEvent } from './events';
import { Card, CardInstance, Player, ChoiceType, ChoiceRequest, ChoiceResponse, ChoiceOption, ZoneType } from '../models';
import { EventContext } from './events';
import { BaseFamilyHandler } from './families/base-family-handler';
import { CostFamilyHandler } from './families/cost-family';
import { DamageFamilyHandler } from './families/damage-family';
import { ReadyExertFamilyHandler } from './families/ready-exert-family';
import { DeckManipulationFamilyHandler } from './families/deck-manipulation-family';
import { OpponentInteractionFamilyHandler } from './families/opponent-interaction-family';
import { LocationFamilyHandler } from './families/location-family';
import { ChallengeFamilyHandler } from './families/challenge-family';
import { DrawLoreFamilyHandler } from './families/draw-lore-family';
import { hasAbilityKeyword } from '../../utils/ability-helpers';
import { StaticEffectFamilyHandler } from './families/static-effect-family';
import { PreventionFamilyHandler } from './families/prevention-family';
import { ChoiceFamilyHandler } from './families/choice-family';
import { matchesCardFilter } from './filters';
import { UtilityFamilyHandler } from './families/utility-family';
import { SpecializedEffectsFamilyHandler } from './families/specialized-effects-family';
import { ConditionEvaluator } from './condition-evaluator';
import { StatFamilyHandler } from './families/stat-family';
import { ZoneFamilyHandler } from './families/zone-family';
import { drawCard, moveCardToZone, peekDeckTop, putCardsOnBottom, putCardsOnTop, takeCardFromTop } from '../state';
import { healCharacter, returnCardToHand } from '../combat';
import { putCardUnder } from '../effects/put-card-under';

/**
 * Game execution context passed to all effect handlers
 * 
 * Provides complete information about the current game state, the card executing
 * the ability, the player who owns it, and any event-specific context.
 * 
 * @property player - The player executing the effect (usually card owner)
 * @property card - The card instance executing this effect
 * @property gameState - Reference to the game state manager
 * @property eventContext - Event-specific information (triggers, targets, etc.)
 * @property abilityName - Optional: Name of the ability being executed
 * @property modalChoice - Optional: Player's choice for "Choose One" abilities
 * @property payload - Optional: Additional execution data
 * @property variables - Optional: Runtime variables (e.g., loop counters)
 */
export interface GameContext {
    player: any; // Player executing the effect
    card: any; // Card generating the effect
    gameState: any; // Current game state
    eventContext: EventContext; // Event that triggered this
    abilityName?: string; // Name of the ability triggering this effect
    abilityText?: string; // Full text of the ability (for UI display)
    modalChoice?: number; // Selected option for modal effects
    payload?: any; // Action payload (choices, targets, etc.);
    targets?: any[]; // Resolved targets available for current effect chain
    variables?: Record<string, any>; // Local variables for loops and complex effects
}

/**
 * A declarative description of a board-card query, consumed by
 * `EffectExecutor.selectCandidateCards`. See that method for semantics.
 */
export interface CandidateScope {
    /** Whose cards: the controller's, the opponents', or everyone's. */
    owner: 'self' | 'opponent' | 'any';
    /** Allowed card kinds (lowercased `type`), or `'any'` for no kind gate. */
    kinds: 'any' | string[];
    /** Zones to scan; defaults to `['play']`. */
    zones?: ('play' | 'discard' | 'hand' | 'inkwell' | 'deck')[];
    /** Exclude the effect's own source card (for "your *other* characters"). */
    excludeSource?: boolean;
}

/**
 * Declarative effect-type → family routing (architecture-review §5).
 *
 * The `execute()` switch used to carry ~185 case labels whose whole body was the same
 * boilerplate — `const h = familyHandlers.get('X'); if (h) await h.execute(...)` — repeated 21
 * times, one block per family. That is not logic, it is a lookup table written longhand. It now
 * IS a lookup table: `execute()` consults this map first and routes, leaving the switch for
 * effects with genuine inline logic (or special adaptation, e.g. `heal_and_draw`'s fallback and
 * `look_at_top_deck`'s type rewrite, which stay explicit cases).
 *
 * This is not a third dispatch mechanism — it is the existing family mechanism, expressed as
 * data instead of 185 case labels. Add a row here to route a new effect type to a family.
 */
export const EFFECT_FAMILY: Readonly<Record<string, string>> = {
    // zone
    banish: 'zone', return_self: 'zone', return_to_hand: 'zone', return_from_discard: 'zone',
    bounce_all: 'zone', return_multiple_with_cost_filter: 'zone',
    sacrifice: 'zone', vanish: 'zone', put_top_card_under: 'zone',

    // stat
    modify_stats: 'stat', grant_keyword: 'stat', grant_ability: 'stat', permanent_buff: 'stat',
    temporary_buff: 'stat', copy_stats: 'stat', set_cost: 'stat', double_lore: 'stat',
    lose_all_abilities: 'stat', transform: 'stat',
    set_strength: 'stat', set_willpower: 'stat', add_counter: 'stat', modify_stats_by_count: 'stat',

    // damage
    damage_equal_to_count: 'damage', remove_all_damage: 'damage', damage_reflection: 'damage',
    redirect_damage: 'damage', prevent_damage_removal: 'damage', prevent_damage_high_strength: 'damage',
    multi_target_damage: 'damage', damage_on_any_play: 'damage', damage_on_character_play: 'damage',
    deal_damage_each_exerted: 'damage', play_trigger_damage_self: 'damage',
    location_damage_all_characters: 'damage', damage_from_trigger: 'damage', move_damage: 'damage',

    // ready_exert
    prevent_ready: 'ready_exert', ready_after_challenge: 'ready_exert', exert_characters: 'ready_exert',
    exert_all: 'ready_exert', exert_banish_damaged: 'ready_exert', exert_banish_chosen_damaged: 'ready_exert',
    exert_to_deal_damage: 'ready_exert', exert_ally_for_damage: 'ready_exert',
    exert_and_damage_to_move: 'ready_exert', can_challenge_ready: 'ready_exert',
    challenge_ready_damaged: 'ready_exert', ready_inkwell: 'ready_exert', exert_inkwell: 'ready_exert',
    exert_self: 'ready_exert', ready_self: 'ready_exert', cant_ready: 'ready_exert',

    // deck_manipulation
    search_deck: 'deck_manipulation', reveal_top_card: 'deck_manipulation', reveal_top_deck: 'deck_manipulation',
    look_at_cards: 'deck_manipulation', look_at_top_of_deck: 'deck_manipulation',
    discard_hand_draw: 'deck_manipulation', shuffle_into_deck: 'deck_manipulation',
    shuffle_self_into_deck: 'deck_manipulation', shuffle_own_deck: 'deck_manipulation', discard_hand: 'deck_manipulation',
    play_from_inkwell: 'deck_manipulation', shuffle_from_discard: 'deck_manipulation',
    move_hand_to_bottom_deck: 'deck_manipulation', balance_hand: 'deck_manipulation',
    move_to_top_or_bottom: 'deck_manipulation', headless_horseman_combo: 'deck_manipulation',
    look_and_move_to_top_or_bottom: 'deck_manipulation', look_and_move: 'deck_manipulation',
    look_at_top_and_choose_placement: 'deck_manipulation', put_from_discard: 'deck_manipulation',
    play_from_discard: 'deck_manipulation', play_action_from_discard_then_bottom_deck: 'deck_manipulation',
    play_card: 'deck_manipulation', // APP-612 b25: play a specific hand card (Hades) — delegates to executor.executePlayCard
    look_and_distribute: 'deck_manipulation', look_and_rearrange: 'deck_manipulation',
    play_with_top_card_revealed: 'deck_manipulation', reveal_hand_opponent_choice_discard: 'deck_manipulation',
    play_reveal_opponent_hand_choice_discard: 'deck_manipulation', all_inkwell: 'deck_manipulation',
    hand_to_inkwell_all: 'deck_manipulation', inkwell_trigger_debuff: 'deck_manipulation',
    put_into_inkwell: 'deck_manipulation', grant_inkable: 'deck_manipulation', add_name: 'deck_manipulation',
    add_name_for_shift: 'deck_manipulation', name_and_reveal: 'deck_manipulation', scry: 'deck_manipulation',
    put_on_top: 'deck_manipulation', put_on_bottom: 'deck_manipulation', mill: 'deck_manipulation',
    mill_until: 'deck_manipulation', look_at_top: 'deck_manipulation',
    we_know_the_way: 'deck_manipulation',
    tutor_specific: 'deck_manipulation', reveal_and_draw: 'deck_manipulation',
    discard_to_hand_size: 'deck_manipulation',

    // opponent_interaction
    opponent_choice: 'opponent_interaction', opponent_discard: 'opponent_interaction',
    opponent_play_reveal_and_discard: 'opponent_interaction', opponent_choice_banish: 'opponent_interaction',
    opponent_discard_from_hand: 'opponent_interaction', opponent_loses_lore: 'opponent_interaction',
    opponent_banish_character: 'opponent_interaction', pay_lore_to_prevent_banish: 'opponent_interaction',
    opponent_reveals_hand_you_choose_discard: 'opponent_interaction', opponent_pays_ink_or_discard: 'opponent_interaction',
    prevent_opponent_lore_gain: 'opponent_interaction', steal_lore_from_opponent: 'opponent_interaction',
    force_opponent_to_choose: 'opponent_interaction', opponent_return_to_hand: 'opponent_interaction',
    opponent_choice_action: 'opponent_interaction', opponent_choice_damage: 'opponent_interaction',
    opponents_choose_action: 'opponent_interaction', // APP-612 b20: each/together opponent banishes their card
    opponent_choice_return: 'opponent_interaction', // APP-612 b21: opponent returns one of their characters to hand
    global_banish_except_chosen: 'opponent_interaction', // APP-612 b21: each opponent keeps one card, loses the rest
    opponent_choice_return_to_hand: 'opponent_interaction', opponent_discard_excess_hand: 'opponent_interaction',
    opponent_pay_to_banish_self: 'opponent_interaction', opponent_play_return_self: 'opponent_interaction',
    opponent_together_choice_banish: 'opponent_interaction', opponent_reveal_conditional_hand_bottom: 'opponent_interaction',
    opponent_reveal_top: 'opponent_interaction',

    // location
    move_to_location: 'location', move_characters: 'location', free_move_to_location: 'location',

    // challenge
    challenge_banish_both: 'challenge', challenge_banish_both_characters: 'challenge',
    challenge_damage_all_damaged: 'challenge', damage_on_being_challenged: 'challenge',
    return_character_banished_in_challenge: 'challenge', while_challenging_debuff_challenger: 'challenge',

    // draw_lore
    gain_lore_when_damaged: 'draw_lore', draw_when_damaged: 'draw_lore', draw_on_sing: 'draw_lore',
    prevent_lore_loss: 'draw_lore', draw_equal_to_count: 'draw_lore', gain_lore_equal_to_cost: 'draw_lore',
    double_lore_gain: 'draw_lore', lore_cost_to_activate: 'draw_lore', quest_debuff_chosen: 'draw_lore',
    quest_gain_equal_cost_ink: 'draw_lore', quest_gain_ink_equal_cost: 'draw_lore',
    quest_play_ally_free: 'draw_lore', quest_play_item_free: 'draw_lore',

    // static_effect
    conditional_buff_subtype_in_play: 'static_effect', conditional_multi_buff_subtype_count: 'static_effect',
    conditional_stat_buff_while_item_in_discard: 'static_effect', conditional_gain_keyword_while_damaged: 'static_effect',
    conditional_resist_no_damage: 'static_effect', stat_buff_per_damage: 'static_effect',
    while_exerted_buff_others: 'static_effect', singing_power_buff: 'static_effect',

    // prevention
    prevent_damage: 'prevention', restriction: 'prevention', cant_quest: 'prevention', cant_challenge: 'prevention',
    must_challenge: 'prevention', force_quest: 'prevention', unexertable: 'prevention', hexproof: 'prevention',
    prevent_damage_from_source: 'prevention', prevent_ability_use: 'prevention', prevent_discard: 'prevention',
    prevent_discard_effects: 'prevention', prevent_lore_at_location: 'prevention', prevent_play: 'prevention',
    prevent_selection: 'prevention', play_trigger_draw_opponent: 'prevention',
    play_trigger_opponent_draws: 'prevention', play_action_trigger_buff: 'prevention',
    prevent_next_damage: 'prevention',

    // utility
    cards_in_hand: 'utility', cards_in_opponent_hand: 'utility', attribute_of_target: 'utility',
    deck_copy_limit: 'utility', deck_limit_increase: 'utility', deck_limit_override: 'utility',
    ink: 'utility', lore: 'utility', self_status: 'utility', grant_activated_ability: 'utility',
    choice: 'utility', event_target: 'utility',
    cascade: 'utility', each_player_chooses_action: 'utility', play_additional_card: 'utility',

    // specialized
    mill_to_inkwell: 'specialized', return_damaged_character_to_hand: 'specialized',
    return_multiple_items: 'specialized', return_to_hand_on_banish: 'specialized',
    return_triggered_card_from_discard: 'specialized', activated_return_subtype_from_discard: 'specialized',
    item_banish_return_item: 'specialized', one_to_hand_rest_bottom: 'specialized',
    reveal_and_conditional: 'specialized', reveal_and_put_multiple: 'specialized',
    reveal_top_and_play_if_name: 'specialized', reveal_top_multi_name_conditional: 'specialized',
    recursive_reveal_conditional: 'specialized', reveal_opponent_hand_on_sing: 'specialized',
    look_at_hand: 'specialized', play_from_hand: 'specialized', conditional_play_for_free: 'specialized',
    play_named_card_free: 'specialized', play_same_name_as_banished: 'specialized', pay_to_resolve: 'specialized',
    draw_and_discard_by_count: 'specialized', challenge_trigger_buff_others: 'specialized',
    gain_lore_on_character_play: 'specialized', lose_lore_equal_to_stat: 'specialized',
    change_win_condition: 'specialized', chosen_character_at_self: 'specialized', chosen_from_discard: 'specialized',
    opposing_character_lowest_cost: 'specialized', self_and_chosen_other: 'specialized',
    self_damage_cost_for_effect: 'specialized', card_put_under_this_turn: 'specialized',
    inkwell_enters_exerted: 'specialized',
    create_copy: 'specialized', counter_ability: 'specialized', flashback: 'specialized',
    create_token: 'specialized', area_effect: 'specialized', ward: 'specialized',
    gain_control: 'specialized', reveal_hand: 'specialized',

    // choice
    choose_and_discard: 'choice', choose_one: 'choice', opponent_choose_and_discard: 'choice',
    choose_card_from_discard: 'choice', choose_to_play_for_free: 'choice', look_and_choose: 'choice',
    reveal_and_choose: 'choice', choose_target_effect: 'choice', distribute_damage_choice: 'choice',
    choose_keyword_to_grant: 'choice', optional_trigger: 'choice', choose_zone_target: 'choice',
    opponent_discard_choice: 'choice', opponent_reveal_and_discard: 'choice',
    discard_chosen: 'choice',

    // cost
    cost_reduction: 'cost', ability_cost_reduction: 'cost', singing_cost_modifier: 'cost',
    shift_cost_reduction_subtype: 'cost', reduce_shift_cost_subtype: 'cost', move_cost_reduction: 'cost',
    increase_play_cost: 'cost',
};

export class EffectExecutor {
    private turnManager: any = null; // TurnManager reference for game methods
    private familyHandlers: Map<string, any> = new Map();
    public conditionEvaluator: ConditionEvaluator | null = null;

    // Choice handling
    private pendingChoice: ChoiceRequest | null = null;
    private choiceResolver: ((result: ChoiceResponse) => void) | null = null;

    constructor(turnManager?: any) {
        this.turnManager = turnManager;

        // Initialize family handlers
        if (turnManager) {
            this.familyHandlers.set('cost', new CostFamilyHandler(this));
            this.familyHandlers.set('damage', new DamageFamilyHandler(this));
            this.familyHandlers.set('zone', new ZoneFamilyHandler(this));
            this.familyHandlers.set('prevention', new PreventionFamilyHandler(this));
            this.familyHandlers.set('choice', new ChoiceFamilyHandler(this));

            this.familyHandlers.set('ready_exert', new ReadyExertFamilyHandler(this));
            this.familyHandlers.set('deck_manipulation', new DeckManipulationFamilyHandler(this));
            this.familyHandlers.set('opponent_interaction', new OpponentInteractionFamilyHandler(this));
            // Batch 8: Location 
            this.familyHandlers.set('location', new LocationFamilyHandler(this));
            // Batch 9: Challenge
            this.familyHandlers.set('challenge', new ChallengeFamilyHandler(this));
            // Batch 10: Draw/Lore
            this.familyHandlers.set('draw_lore', new DrawLoreFamilyHandler(this));
            // Batch 12: Static Effects
            this.familyHandlers.set('static_effect', new StaticEffectFamilyHandler(this));
            // Batch 14: Prevention
            // this.familyHandlers.set('prevention', new PreventionFamilyHandler(this)); // Moved up
            // Batch 16: Utility
            this.familyHandlers.set('utility', new UtilityFamilyHandler(this));
            // Batch 17: Specialized Effects (100% Coverage)
            this.familyHandlers.set('specialized', new SpecializedEffectsFamilyHandler(this));
            // Phase 1 Refactor: Stat modification family
            this.familyHandlers.set('stat', new StatFamilyHandler(this));
            // Phase 2 Refactor: Zone transfer family
            // this.familyHandlers.set('zone', new ZoneFamilyHandler(this)); // Moved up

            // Ensure all handlers have turn manager
            this.familyHandlers.forEach(handler => handler.setTurnManager(turnManager));
        }

        // Initialize condition evaluator with bound checkFilter
        this.conditionEvaluator = new ConditionEvaluator(
            turnManager || null,
            this.checkFilter.bind(this)
        );
    }

    /**
     * Set TurnManager reference (for dependency injection)
     */
    setTurnManager(turnManager: any) {
        this.turnManager = turnManager;
        if (this.conditionEvaluator) {
            this.conditionEvaluator.setTurnManager(turnManager);
        }
        // Also update family handlers?
        this.familyHandlers.forEach(handler => handler.setTurnManager(turnManager));
    }




    /**
     * Evaluate a condition using the ConditionEvaluator
     * Wrapper for test compatibility and convenient access
     */
    evaluateCondition(condition: any, context: GameContext): boolean {
        return this.conditionEvaluator?.evaluateCondition(condition, context) || false;
    }

    /**
     * Execute an effect AST node
     * 
     * Central dispatcher that routes effect types to their specialized handlers.
     * Supports 100+ effect types organized into families (draw, damage, buffs, etc.).
     * 
     * This is the main entry point for all ability execution. Effects are validated,
     * targets resolved, and routed to family-specific handlers for execution.
     * 
     * @param effect - The effect AST node to execute
     * @param context - Game context including player, card, game state, and event info
     * @throws Error if effect execution fails or if effect type is unhandled
     * 
     * @example
     * ```typescript
     * const effect: EffectAST = { type: 'draw', amount: 2 };
     * await executor.execute(effect, context);
     * ```
     * @returns false if effect was optional and declined (abort remaining effects), true/undefined otherwise
     */
    async execute(effect: EffectAST, context: GameContext): Promise<boolean | void> {
        // Check optional
        // Skip check for effect types that handle optionality internally with specific prompts
        const typesWithInternalCheck = ['draw', 'damage', 'banish', 'exert', 'ready', 'ready_card', 'look_and_move', 'play_for_free', 'discard_chosen', 'return_from_discard'];
        if ((effect as any).optional && !typesWithInternalCheck.includes(effect.type) && !(await this.checkOptional(effect, context))) {
            return false;
        }

        // Table-driven family routing (§5). Effects whose only job is "hand off to family X"
        // are routed here instead of via 185 identical case labels. Genuine inline logic and
        // the two adapter cases (heal_and_draw, look_at_top_deck) remain in the switch below.
        const routedFamily = EFFECT_FAMILY[effect.type];
        if (routedFamily) {
            const handler = this.familyHandlers.get(routedFamily);
            if (handler) {
                await handler.execute(effect, context);
                return;
            }
            // Every family is registered in the constructor, so this is a real defect, not a
            // "not implemented" — say so loudly rather than letting the effect vanish.
            this.turnManager?.logger.error(
                `[EffectExecutor] '${effect.type}' routes to family '${routedFamily}', but that ` +
                `handler is not registered. The effect did nothing.`
            );
            return;
        }

        switch (effect.type) {
            // Handle ability definitions that wrap effects
            case 'activated':
            case 'triggered':
            case 'static':
            case 'resolution':
                // Unwrap nested effects if present
                if ((effect as any).effects && (effect as any).effects.length > 0) {
                    for (const innerEffect of (effect as any).effects) {
                        const result = await this.execute(innerEffect, context);
                        if (result === false) {
                            // If an optional effect was declined, abort the sequence
                            // This handles "You may X. Then Y." -> If X declined, Y doesn't happen.
                            break;
                        }
                    }
                }
                return;
            case 'draw':
                return await this.executeDraw(effect, context);
            case 'draw_until':
                await this.executeDrawUntil(effect, context);
                break;
            case 'damage':
                console.log(`[Executor] Case damage hit`);
                return await this.executeDamage(effect, context);
            case 'remove_damage':
            case 'heal':
                await this.executeHeal(effect, context);
                break;
            case 'heal_and_draw':
                {
                    const handler = this.familyHandlers.get('damage');
                    if (handler) {
                        await handler.execute(effect, context);
                    } else {
                        // Fallback if handler missing (should not happen)
                        await this.executeHeal(effect, context);
                    }
                }
                break;
            case 'discard':
                await this.executeDiscard(effect, context);
                break;
            case 'gain_lore':
                await this.executeGainLore(effect, context);
                break;
            case 'lose_lore':
                await this.executeLoseLore(effect, context);
                break;
            case 'sequence':
                await this.executeSequence(effect, context);
                break;
            case 'conditional':
                await this.executeConditional(effect, context);
                break;
            case 'conditional_action':
                await this.executeConditionalAction(effect as any, context);
                break;
            case 'additional_ink':
                await this.executeAdditionalInk(effect as any, context);
                break;
            case 'for_each':
                await this.executeForEach(effect, context);
                break;
            case 'lore_loss':
                await this.executeLoreLoss(effect as any, context);
                break;
            case 'enters_with_damage':
                await this.executeEntersWithDamage(effect as any, context);
                break;

            case 'keyword':
                await this.executeKeyword(effect as any, context);
                break;

            case 'look_at_top_deck':
                {
                    const handler = this.familyHandlers.get('deck_manipulation');
                    if (handler) {
                        // Adapt legacy alias to standard type
                        await handler.execute({ ...effect, type: 'look_and_move', destination: (effect as any).destination || 'top' } as any, context);
                    }
                }
                break;

            // ====== TIER 1 CRITICAL EFFECTS ======
            case 'boost':
                await this.executeBoost(effect as any, context);
                break;
            case 'put_card_under':
                await this.executePutCardUnder(effect, context);
                break;

            case 'exert':
                await this.executeExert(effect as any, context);
                break;

            // ====== METADATA EFFECTS (No execution needed) ======
            case 'alternate_sing_cost':
            case 'sing_cost':
                // Sing cost is metadata that affects HOW a card can be played
                // It's not an executable effect, so we silently skip it
                break;

            // ====== FAMILY HANDLERS ======

            case 'play_for_free':
                await this.executePlayForFree(effect, context);
                break;

            case 'play_revealed_card_for_free':
                await this.executePlayRevealedCardForFree(effect, context);
                break;
            case 'modal':
                await this.executeModal(effect as any, context);
                break;
            case 'modal_choice':
                await this.executeModalChoice(effect as any, context);
                break;
            case 'ink_from_hand':
                await this.executeInkFromHand(effect as any, context);
                break;
            // ====== TIER 2: SIMPLE STATE EFFECTS ======
            // case 'for_each': // Already handled above
            //     await this.executeForEach(effect as any, context);
            //     break;
            // ====== TIER 3: COMPLEX MECHANICS ======
            case 'ready':
            case 'ready_card':
                return await this.executeReadyCard(effect as any, context);
            // ====== CHOICE-BASED EFFECTS ======
            // These are now routed to ChoiceFamilyHandler
            // case 'choose_card_from_discard':
            //     await this.executeChooseCardFromDiscard(effect as any, context);
            //     break;
            // case 'choose_to_play_for_free':
            //     await this.executeChooseToPlayForFree(effect as any, context);
            //     break;
            // case 'opponent_choose_and_discard':
            //     await this.executeOpponentChooseAndDiscard(effect as any, context);
            //     break;
            // case 'look_and_choose':
            //     await this.executeLookAndChoose(effect as any, context);
            //     break;
            // case 'reveal_and_choose':
            //     await this.executeRevealAndChoose(effect as any, context);
            //     break;
            // case 'choose_target_effect':
            //     await this.executeChooseTargetEffect(effect as any, context);
            //     break;
            // case 'distribute_damage_choice':
            //     await this.executeDistributeDamageChoice(effect as any, context);
            //     break;
            // case 'choose_keyword_to_grant':
            //     await this.executeChooseKeywordToGrant(effect as any, context);
            //     break;
            // case 'optional_trigger':
            //     await this.executeOptionalTrigger(effect as any, context);
            //     break;
            // case 'choose_zone_target':
            //     await this.executeChooseZoneTarget(effect as any, context);
            //     break;
            // case 'opponent_reveal_and_discard':
            //     await this.executeOpponentRevealAndDiscard(effect as any, context);
            //     break;
            // case 'opponent_discard_choice':
            //     await this.executeOpponentDiscardChoice(effect as any, context);
            //     break;

            default:
                // For placeholder effect types not yet in EffectAST
                if (typeof (effect as any).type === 'string') {
                    const effectType = (effect as any).type as string;

                    // Route draw/lore effects
                    if (effectType.includes('draw') || effectType.includes('lore')) {
                        const handler = this.familyHandlers.get('draw_lore');
                        if (handler) {
                            await handler.execute(effect, context);
                            break;
                        }
                    }

                    // Route opponent interaction effects
                    if (effectType.includes('opponent')) {
                        const handler = this.familyHandlers.get('opponent_interaction');
                        if (handler) {
                            await handler.execute(effect, context);
                            break;
                        }
                    }

                    // Route deck manipulation effects
                    if (effectType.includes('discard') || effectType.includes('deck') || effectType.includes('look')) {
                        const handler = this.familyHandlers.get('deck_manipulation');
                        if (handler) {
                            await handler.execute(effect, context);
                            break;
                        }
                    }
                }

                if (this.turnManager) {
                    this.turnManager.logger.warn(`Unknown effect type: `, effect);
                }
        }
    }


    /**
     * Execute specific modal choice (Prompts player to choose one effect)
     * Used for cards like Madam Mim
     */
    private async executeModalChoice(effect: { type: 'modal_choice', choices: EffectAST[] }, context: GameContext): Promise<void> {
        if (!this.turnManager) return;

        // Generate user-friendly options
        const options = effect.choices.map((choice, index) => {
            let label = 'Unknown Effect';

            // Basic mapping for common modal choices
            switch (choice.type) {
                case 'banish':
                    if ((choice as any).target?.type === 'self') label = 'Banish this character';
                    else label = 'Banish a character';
                    break;
                case 'return_to_hand':
                    if ((choice as any).target?.type === 'self') label = 'Return this character to hand';
                    else label = 'Return another character to hand';
                    break;
                case 'draw':
                    label = `Draw ${(choice as any).amount || 1} card(s)`;
                    break;
                case 'gain_lore':
                    label = `Gain ${(choice as any).amount || 1} lore`;
                    break;
                case 'heal':
                    label = `Heal damage`;
                    break;
                case 'move_damage':
                    label = `Move damage`;
                    break;
            }

            return {
                id: index.toString(),
                label: label,
                display: label,
                value: index.toString(),
                valid: true
            };
        });

        // Request choice
        const response = await this.turnManager.requestChoice({
            id: 'modal-choice-' + Date.now(),
            type: 'modal', // Use generic modal type for UI
            playerId: context.player.id,
            prompt: `Choose an effect for ${context.abilityName || context.card?.name || 'Ability'}:`,
            options,
            min: 1,
            max: 1,
            optional: false, // Usually mandatory unless specified
            source: {
                card: context.card,
                abilityName: context.abilityName,
                abilityText: context.abilityText,
                player: context.player
            },
            timestamp: Date.now()
        });

        if (response.declined || response.selectedIds.length === 0) {
            this.turnManager.logger.info(`${context.player.name} declined modal choice.`);
            return;
        }

        const selectedIndex = parseInt(response.selectedIds[0]);
        const selectedEffect = effect.choices[selectedIndex];

        if (selectedEffect) {
            this.turnManager.logger.info(`${context.player.name} chose: ${options[selectedIndex].label}`);
            await this.execute(selectedEffect, context);
        }
    }

    /**
     * Execute modal effect (Choose one) (Pre-determined choice)
     */
    private async executeModal(effect: { type: 'modal', options: { effects: EffectAST[] }[] }, context: GameContext): Promise<void> {
        const choice = context.modalChoice ?? 0; // Default to first option if not specified

        if (choice < 0 || choice >= effect.options.length) {
            if (this.turnManager) {
                this.turnManager.logger.warn(`[EffectExecutor] Invalid modal choice ${choice}. Max options: ${effect.options.length} `);
            }
            throw new Error(`Invalid modal choice ${choice} `);
        }

        const selectedOption = effect.options[choice];
        if (this.turnManager) {
            this.turnManager.logger.info(`[EffectExecutor] Executing modal option ${choice + 1} `);
        }

        // Execute all effects in the selected option
        for (const subEffect of selectedOption.effects) {
            await this.execute(subEffect, context);
        }
    }

    /**
     * Check if an effect is optional and prompt player if so.
     * UNIFIED IMPLEMENTATION (Phase 3) - Uses turnManager.requestChoice()
     * No bot detection - just routes to TurnManager who handles players uniformly.
     * 
     * @returns true if effect should execute, false if player declined
     */
    private async checkOptional(effect: any, context: GameContext, promptMessage?: string): Promise<boolean> {
        if (!effect.optional || !this.turnManager) {
            return true; // Not optional or no turn manager, always execute
        }

        // 1. Cost Validation: Check if player can pay the cost (if defined)
        if (effect.cost && effect.cost.ink) {
            const player = context.player;
            const readyInk = player.inkwell.filter((c: any) => !c.exerted).length;
            if (readyInk < effect.cost.ink) {
                this.turnManager.logger.info(`[EffectExecutor] Auto-declining optional ability for ${context.card.name}: Insufficient ink (${readyInk}/${effect.cost.ink})`);
                return false;
            }
        }

        // 2. Prompt Construction
        // Use provided prompt, or ability text, or generic fallback to avoid "undefined"
        // 2. Prompt Construction
        // Use provided prompt, or ability text, or generic fallback to avoid "undefined"
        let displayPrompt = promptMessage;



        if (!displayPrompt) {
            // If no specific prompt provided, try to construct one from ability text
            const rawText = effect?.rawText;
            // Use ability text or name if available
            if (context.abilityText) {
                // If we have full text, that's the best context
                displayPrompt = context.abilityText;
            } else if (context.abilityName) {
                // If we have just the name, use it
                displayPrompt = context.abilityName;
            } else if (rawText) {
                displayPrompt = rawText;
            } else {
                displayPrompt = "Do you want to use this ability?";
            }
        } else {
            // If specific prompt provided, prepend context if available
            let contextStr = '';
            if (context.abilityName) contextStr += context.abilityName;

            if (context.abilityText) {
                if (contextStr) contextStr += ': ';
                contextStr += context.abilityText.replace(/\n/g, ' '); // Normalize newlines
            }

            if (contextStr) {
                // If we have text (very long), use double newline. If just name (short), use colon style?
                // Standard: "Name: Text\n\nPrompt" OR "Name: Prompt" (if no text) OR "Text\n\nPrompt" (if no name)

                if (context.abilityText) {
                    displayPrompt = `${contextStr}\n\n${displayPrompt}`;
                } else {
                    // Just Name
                    displayPrompt = `${contextStr}: ${displayPrompt}`;
                }
            }
        }

        const request: import('../models').ChoiceRequest = {
            id: `optional-${Date.now()}`,
            type: 'yes_no' as any,
            playerId: context.player.id,
            prompt: displayPrompt || "Do you want to use this ability?",
            options: [
                { id: 'yes', display: 'Yes', valid: true },
                { id: 'no', display: 'No', valid: true }
            ],
            source: {
                card: context.card,
                abilityName: context.abilityName,
                abilityText: context.abilityText,
                player: context.player
            },
            timestamp: Date.now()
        };

        // UNIFIED: Just ask TurnManager, it routes to correct player controller
        const response = await this.turnManager.requestChoice(request);
        const shouldExecute = response.selectedIds[0] === 'yes' && !response.declined;

        if (!shouldExecute) {
            this.turnManager.logger.info(`⏸️  Player declined optional effect`, {
                player: context.player.name,
                effect: effect.type
            });
        }

        return shouldExecute;
    }

    /**
     * Draw cards until hand reaches threshold
     */
    private async executeDrawUntil(effect: any, context: GameContext): Promise<void> {
        const threshold = effect.threshold || 3;
        const targetPlayers = await this.resolvePlayerTargets(effect.target, context);

        for (const player of targetPlayers) {
            const currentHand = player.hand.length;
            if (currentHand < threshold) {
                const amount = threshold - currentHand;

                // Use standard drawCards helper
                const drawn = await this.drawCards(player, amount);

                // Use standard logger action for UI visibility
                this.turnManager?.logger.action(
                    player.name,
                    `Drew ${drawn} card(s)`,
                    context.card?.name,
                    { amount: drawn, deckRemaining: player.deck.length }
                );
            }
        }
    }

    /**
     * Draw cards
     * @returns false if optional and declined, true/undefined otherwise
     */
    private async executeDraw(effect: Extract<EffectAST, { type: 'draw' }>, context: GameContext): Promise<boolean | void> {
        const amount = this.conditionEvaluator!.evaluateExpression(effect.amount, context);
        if (!this.turnManager) return;

        // Resolve targets (players)
        // This handles 'self', 'opponent', 'all_players', 'all_opponents' unified
        const targetPlayers = await this.resolvePlayerTargets(effect.target, context);

        let anyDrawDeclined = false;

        for (const player of targetPlayers) {
            // For optional effects, each player decides individually
            // But we only want to return 'false' (abort) if the *primary* player declines?
            // Or if ANY player declines? 
            // "may draw" usually implies independent choices.
            // If it's "You may draw", we return false if declined to stop sequence.
            // If it's "Each player may draw", one player declining shouldn't stop others or the ability sequence for others.
            // However, the current execute() contract returns false to abort sequence.
            // We should probably only abort if context.player declines?

            let shouldDraw = true;

            if ((effect as any).optional) {
                // Only prompt for human player - bot auto-accepts drawing
                const isBot = (player as any).isBot === true;

                if (!isBot && this.turnManager) {
                    // Prompt this player
                    // Keep the ability TEXT prominent (players need to know exactly what
                    // they're agreeing to) and include the ability NAME as a reference.
                    // The modal renders the ability name from `source`, so don't repeat
                    // it in the prompt text — keep the rules text prominent instead.
                    const question = `Do you want to draw ${amount} card(s)?`;
                    const promptText = context.abilityText
                        ? `${context.abilityText}\n\n${question}`
                        : (context.abilityName ? `${context.abilityName}: ${question}` : question);

                    const choice = await this.turnManager.requestChoice({
                        type: 'confirm',
                        playerId: (player as any).id,
                        prompt: promptText,
                        // Pass source so the modal can render the ability name/card itself.
                        source: {
                            card: context.card,
                            abilityName: context.abilityName,
                            abilityText: context.abilityText,
                            player: context.player
                        },
                        options: [
                            { id: 'yes', display: 'Yes', valid: true },
                            { id: 'no', display: 'No', valid: true }
                        ]
                    } as any);

                    if (choice?.selectedIds[0] === 'no' || choice?.declined) {
                        this.turnManager.logger.effect(
                            (player as any).name,
                            `Declined to draw`,
                            context.card?.name
                        );
                        shouldDraw = false;

                        // If the main player declined, potentially signal abort for sequence
                        if (player.id === context.player.id) {
                            anyDrawDeclined = true;
                        }
                    }
                }
            }

            if (shouldDraw) {
                // Draw for this player
                const drawn = await this.drawCards(player as any, amount);

                this.turnManager.logger.effect(
                    (player as any).name,
                    `Drew ${drawn} card(s)`,
                    context.card?.name,
                    { amount: drawn, deckRemaining: (player as any).deck.length }
                );
            }
        }

        if (anyDrawDeclined) return false;
        return true;
    }

    /**
     * Deal damage
     */
    private async executeDamage(effect: Extract<EffectAST, { type: 'damage' }>, context: GameContext): Promise<boolean | void> {
        const targets = await this.resolveTargets(effect.target, context);
        const amount = this.conditionEvaluator!.evaluateExpression(effect.amount, context);

        if (!this.turnManager) return;

        // Check if optional
        const shouldExecute = await this.checkOptional(effect, context, `Do you want to deal ${amount} damage?`);
        if (!shouldExecute) return false;

        // Apply damage to each target
        targets.forEach((target: any) => {
            const targetOwner = this.turnManager.game.getPlayer(target.ownerId);
            this.turnManager.applyDamage(targetOwner, target, amount, context.card?.instanceId);

            // Check for banishment (since applyDamage doesn't do it automatically)
            if (this.turnManager.checkBanishment) {
                this.turnManager.checkBanishment(targetOwner, target, context.card);
            }
        });

        const targetNames = targets.map((t: any) => t.name).join(', ');
        this.turnManager.logger.info(`💥 Dealt ${amount} damage to ${targetNames}`, {
            amount,
            targets: targets.map((t: any) => t.name)
        });

        return true;
    }

    /**
     * Heal (remove damage)
     */
    private async executeHeal(effect: any, context: GameContext): Promise<void> {
        // "Heal N damage from each of <count> chosen characters" (Gumbo Pot): the number of
        // characters to choose lives on the effect (effect.count), not the chosen_characters target.
        const healTarget = effect.count && effect.target?.type === 'chosen_characters'
            ? { ...effect.target, count: effect.count }
            : effect.target;
        const targets = await this.resolveTargets(healTarget, context);
        const amount = this.conditionEvaluator!.evaluateExpression(effect.amount, context);

        for (const target of targets) {
            await healCharacter(this.turnManager, target, amount);
        }

        if (this.turnManager) {
            this.turnManager.logger.info(`🏥 Healed ${amount} damage from ${targets.length} target(s)`, {
                amount,
                targets: targets.map((t: any) => t.name)
            });
        }
    }

    /**
     * Vanish - Character banishes itself when targeted by opponent's action
     */
    /**
     * Banish card
     */
    private async executeBanish(effect: Extract<EffectAST, { type: 'banish' }>, context: GameContext): Promise<boolean | void> {
        const targets = await this.resolveTargets(effect.target, context);

        if (!this.turnManager) return;

        // Check if optional
        const shouldExecute = await this.checkOptional(effect, context, `Do you want to banish ${targets.length > 1 ? targets.length + ' cards' : 'card'}?`);
        if (!shouldExecute) return false;

        targets.forEach((target: any) => {
            const targetPlayer = this.turnManager.game.getPlayer(target.ownerId);
            this.turnManager.banishCard(targetPlayer, target);
        });

        const targetNames = targets.map((t: any) => t.name).join(', ');
        this.turnManager.logger.info(`🗑️  Banished ${targetNames}`, {
            targets: targets.map((t: any) => t.name)
        });

        return true;
    }

    /**
     * Return to hand
     */
    private async executeReturnToHand(effect: any, context: GameContext, isSelfTarget: boolean = false): Promise<void> {
        let targets: any[] = [];
        if (isSelfTarget) {
            targets = [context.card];
        } else {
            targets = await this.resolveTargets(effect.target, context);
        }

        // Return cards to owner's hand (the one sanctioned path, so CARD_RETURNED_TO_HAND fires)
        for (const target of targets) {
            const owner = this.turnManager.game.getPlayer(target.ownerId);
            await returnCardToHand(this.turnManager, owner, target);
        }

        if (this.turnManager) {
            const targetNames = targets.map((t: any) => t.name).join(', ');
            const source = context.abilityName ? ` (Source: ${context.abilityName})` : '';
            this.turnManager.logger.info(`↩️ Returned ${targetNames} to hand${source}`);
        }
    }

    /**
     * Discard cards
     */
    private async executeDiscard(effect: Extract<EffectAST, { type: 'discard' }>, context: GameContext): Promise<void> {
        if (!this.turnManager) return;

        const amount = effect.amount;
        // Resolve targets (players)
        const targets = await this.resolvePlayerTargets(effect.target, context);

        targets.forEach(player => {
            // Discard from hand to discard pile
            // TODO: Implement 'choose card to discard' logic using ChoiceHandler
            // Currently defaulting to 'pop' (last card) as placeholder behavior
            for (let i = 0; i < amount && player.hand.length > 0; i++) {
                const card = player.hand.pop();
                if (card) {
                    moveCardToZone(player, card, ZoneType.Discard);
                    if (this.turnManager) {
                        this.turnManager.trackZoneChange(card, 'hand', 'discard');
                    }
                }
            }

            if (this.turnManager) {
                const source = context.abilityName ? ` (Source: ${context.abilityName})` : '';
                this.turnManager.logger.info(`[EffectExecutor] ${player.name} discarded ${amount} card(s)${source}`);
                this.turnManager.logger.effect(
                    player.name,
                    `Discarded ${amount} card(s)`,
                    context.card?.name,
                    { amount: amount, handRemaining: player.hand.length }
                );
            }
        });
    }

    /**
     * Modify stats
     */
    private async executeModifyStats(effect: Extract<EffectAST, { type: 'modify_stats' }>, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        // Create active effects AND directly update card stats for immediate UI display
        targets.forEach(target => {
            if (!this.turnManager?.game?.state?.activeEffects) {
                if (!this.turnManager?.game?.state) return;
                this.turnManager.game.state.activeEffects = [];
            }

            let effectType: 'modify_strength' | 'modify_willpower' | 'modify_lore' | 'modify_damage';
            if (effect.stat === 'strength') {
                effectType = 'modify_strength';
                // DIRECTLY update card strength for immediate UI display
                target.strength = (target.strength || 0) + (effect.amount || 0);
            } else if (effect.stat === 'willpower') {
                effectType = 'modify_willpower';
                // DIRECTLY update card willpower
                target.willpower = (target.willpower || 0) + (effect.amount || 0);
            } else if (effect.stat === 'lore') {
                effectType = 'modify_lore';
                // DIRECTLY update card lore
                target.lore = (target.lore || 0) + (effect.amount || 0);
            } else if (effect.stat === 'damage') {
                effectType = 'modify_damage';
                // DIRECTLY update card damage
                target.damage = (target.damage || 0) + (effect.amount || 0);
            } else {
                return; // Unknown stat type
            }

            // Create effect for tracking/cleanup
            const activeEffect = {
                id: `effect_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                sourceCardId: context.card?.instanceId || 'unknown',
                targetCardId: target.instanceId,
                type: effectType,
                value: effect.amount,
                duration: effect.duration || 'until_end_of_turn',
                timestamp: Date.now()
            };

            this.turnManager.addActiveEffect(activeEffect);

            // Log effect creation
            const durationStr = effect.duration === 'until_end_of_turn' ? 'this_turn' : effect.duration;
            const amount = effect.amount || 0;
            console.log(`→ Effect: ${target.name} ${amount > 0 ? '+' : ''}${amount} ${effect.stat} (${durationStr})`);
        });

        if (this.turnManager) {
            const source = context.abilityName ? ` (Source: ${context.abilityName})` : '';
            this.turnManager.logger.info(`[EffectExecutor] Modified ${effect.stat} by ${effect.amount} for ${targets.length} target(s)${source}`);
        }
    }

    /**
     * Grant keyword
     */
    private async executeGrantKeyword(effect: Extract<EffectAST, { type: 'grant_keyword' }>, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        // Determine final keyword string (e.g. "Resist +2")
        let finalKeyword = effect.keyword;
        // Check if amount is present (e.g. for Resist)
        // Note: EffectAST type for grant_keyword might need 'amount' if not present?
        // But parser output showed 'amount: 2'. So it's there on runtime object.
        const effectAny = effect as any;
        if (effectAny.amount !== undefined && (effect.keyword === 'Resist' || effect.keyword === 'Challenger')) {
            finalKeyword = `${effect.keyword} +${effectAny.amount}`;
        }

        // Grant keyword abilities via Continuous Effects
        targets.forEach(target => {
            if (!this.turnManager?.game?.state?.activeEffects) {
                if (!this.turnManager?.game?.state) return;
                this.turnManager.game.state.activeEffects = [];
            }

            // CRITICAL: Also add to target.meta.grantedKeywords for direct access
            // This is what tests expect and allows simpler keyword checking
            if (!target.meta) target.meta = {};
            if (!target.meta.grantedKeywords) target.meta.grantedKeywords = [];
            if (!target.meta.grantedKeywords.includes(finalKeyword)) {
                target.meta.grantedKeywords.push(finalKeyword);
            }

            // Create effect for tracking/cleanup
            const activeEffect = {
                id: `effect_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                sourceCardId: context.card?.instanceId || 'unknown',
                targetCardIds: [target.instanceId], // Expects array for grant_keyword?
                // modify_stats above used targetCardId (singular).
                // Let's check ContinuousEffect definition.
                // Assuming singular targetCardId is valid or it supports array?
                // Legacy system used targetCardIds (array).
                // New system seems to use targetCardId?
                // Wait. modify_stats used targetCardId.
                // But actions.ts `calculateContinuousEffects` iterates...
                // Let's check actions.ts usage of grant_keyword.
                // It checks `effect.targetCardIds?.includes(card.instanceId)`.
                // So for grant_keyword it expects ARRAY `targetCardIds`.
                // Whereas modify_stats likely uses `targetCardId` or `targetCardIds`.
                // I will use targetCardIds: [target.instanceId].

                type: 'modification', // Must match actions.ts check
                modificationType: 'grant_keyword',
                params: { keyword: finalKeyword },
                duration: effect.duration || 'until_end_of_turn',
                targetPlayerIds: [target.ownerId], // Required for duration cleanup?
                sourcePlayerId: context.card?.ownerId || target.ownerId, // Correctly track source for expiration
                timestamp: Date.now()
            };

            // @ts-ignore
            this.turnManager.addActiveEffect(activeEffect);
        });

        if (this.turnManager) {
            const source = context.abilityName ? ` (Source: ${context.abilityName})` : '';
            this.turnManager.logger.info(`[EffectExecutor] Granted ${finalKeyword} to ${targets.length} target(s)${source}`);
        }
    }

    /**
     * Grant special ability (like can_challenge_ready)
     */
    private async executeGrantAbility(effect: { type: 'grant_ability', target: TargetAST, ability: string, duration?: string }, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const duration = effect.duration || 'turn';

        if (!this.turnManager) return;

        targets.forEach(target => {
            // Add ability grant to activeEffects
            this.turnManager.addActiveEffect({
                type: 'ability_grant',
                ability: effect.ability,
                targetCardIds: [target.instanceId],
                duration,
                sourceCardId: context.card?.instanceId
            });
        });

        this.turnManager.logger.info(`[EffectExecutor] Granted ability "${effect.ability}" to ${targets.length} card(s)`);
    }

    /**
     * Gain lore
     */
    private async executeGainLore(effect: Extract<EffectAST, { type: 'gain_lore' }>, context: GameContext): Promise<void> {
        const amount = this.conditionEvaluator!.evaluateExpression(effect.amount, context);
        const player = context.player;

        // Add lore to player
        player.lore += amount;

        if (this.turnManager) {
            const source = context.abilityName ? ` (Source: ${context.abilityName})` : '';
            this.turnManager.logger.info(`[EffectExecutor] ${player.name} gained ${amount} lore (Total: ${player.lore})${source}`);
            this.turnManager.checkWinCondition(player);
        }
    }

    /**
     * Lose lore
     */
    private async executeLoseLore(effect: Extract<EffectAST, { type: 'lose_lore' }>, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        // Remove lore from target players
        targets.forEach(target => {
            if (target.lore !== undefined) {
                target.lore = Math.max(0, target.lore - effect.amount);
            }
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`[EffectExecutor] ${targets.length} player(s) lost ${effect.amount} lore`);
        }
    }

    /**
     * Execute sequence of effects
     */
    private async executeSequence(effect: Extract<EffectAST, { type: 'sequence' }>, context: GameContext): Promise<void> {
        for (const subEffect of effect.effects) {
            await this.execute(subEffect, context);
        }
    }



    /**
     * Execute conditional effect
     */
    private async executeConditional(effect: Extract<EffectAST, { type: 'conditional' }>, context: GameContext): Promise<void> {
        const condition = this.conditionEvaluator!.evaluateCondition(effect.condition, context);

        if (condition) {
            await this.execute(effect.effect, context);
        } else if (effect.else) {
            await this.execute(effect.else, context);
        }
    }

    /**
     * Execute conditional action - execute different actions based on condition
     */
    private async executeConditionalAction(
        effect: { type: 'conditional_action', base_action: EffectAST, condition: ConditionAST, replacement_action: EffectAST },
        context: GameContext
    ): Promise<void> {
        const conditionMet = this.conditionEvaluator!.evaluateCondition(effect.condition, context);

        if (conditionMet) {
            // Execute replacement action if condition is met
            await this.execute(effect.replacement_action, context);
        } else {
            // Execute base action if condition is not met
            await this.execute(effect.base_action, context);
        }
    }

    /**
     * Grant additional ink ability
     */
    private async executeAdditionalInk(effect: { type: 'additional_ink' }, context: GameContext): Promise<void> {
        const player = context.player;

        // Grant ability to ink an additional card this turn
        player.canInkAdditional = true;

        if (this.turnManager) {
            this.turnManager.logger.info(`[EffectExecutor] ${player.name} can ink an additional card this turn`);
        }
    }

    /**
     * Lore loss effect - subtract lore from target players
     */
    private async executeLoreLoss(effect: { type: 'lore_loss', amount: number, target: TargetAST }, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const amount = effect.amount;

        targets.forEach((target: any) => {
            // Target should be a player
            if (target.lore !== undefined) {
                target.lore = Math.max(0, target.lore - amount);

                if (this.turnManager) {
                    this.turnManager.logger.info(`[EffectExecutor] ${target.name} lost ${amount} lore (Total: ${target.lore})`);
                }
            }
        });
    }

    /**
     * Enters with damage - apply damage when card enters play
     */
    private async executeEntersWithDamage(effect: { type: 'enters_with_damage', amount: number }, context: GameContext): Promise<void> {
        const card = context.card;
        const amount = effect.amount;

        if (card) {
            card.damage = (card.damage || 0) + amount;

            if (this.turnManager) {
                this.turnManager.logger.info(`[EffectExecutor] ${card.name} enters play with ${amount} damage`);
            }
        }
    }






    /**
     * Reveal hand
     */

    /**
     * Card-filter predicate. Delegates to the single implementation in `card-filter.ts`.
     *
     * This method used to BE an implementation — one of three, each understanding a
     * different set of keys (see docs/filter-unification.md). It is kept as a thin wrapper
     * because 27 call sites use it and because it is the natural place to supply the
     * executor's context and logger.
     */
    private checkFilter(card: any, filter: any, context: GameContext): boolean {
        return matchesFilter(
            card,
            filter,
            { player: context?.player, card: (context as any)?.card },
            this.turnManager?.logger
        );
    }

    // ============================================================================
    // TIER 1 CRITICAL EFFECTS (Essential for gameplay)
    // ============================================================================

    /**
     * Exert self (ready → exerted)
     */

    /**
     * Ready self (exerted → ready)
     */

    /**
     * Execute boost ability - pay ink to place top deck card under character
     * 
     * Boost is a keyword ability that allows paying ink to put the top card of the
     * player's deck facedown under the character. Can only be used once per turn.
     * 
     * @param effect - Boost effect with ink cost
     * @param context - Game context
     */
    private async executeBoost(effect: { type: 'boost', cost: number }, context: GameContext): Promise<void> {
        if (!this.turnManager) return;

        const card = context.card;
        // IMPORTANT: Fetch FRESH player from game state, not context.player which may be stale
        const player = this.turnManager.game.state.players[context.player.id];
        const cost = effect.cost;

        // NOTE: Ink cost and Usage Limits are handled by TurnManager for 'activated' abilities.
        // We do NOT check usage here because TurnManager already marked it as used before calling execute.

        // Place top deck card under character
        if (player.deck.length > 0) {
            const topCard = takeCardFromTop(player)!;

            // One sanctioned path: keeps cardsUnder/meta.cardsUnder in sync and emits CARD_PUT_UNDER.
            await putCardUnder(this.turnManager, card, topCard, { facedown: true });

            this.turnManager.logger.action(player.name, `${card.name} Boost: Placed card facedown under character (${card.meta.cardsUnder.length} total)`);
        } else {
            this.turnManager.logger.debug(`[${player.name}] No cards in deck to Boost.`);
            return;
        }

        // CRITICAL: Recalculate static abilities to apply conditional effects like Flynn Rider's buff
        this.turnManager.recalculateEffects();
    }

    /**
     * Place a card under a character
     * 
     * Moves a card from a specified source to under a target character, typically facedown.
     * Used by various effects including Boost, placement abilities, and "put under" mechanics.
     * 
     * @param effect - Put card under effect
     * @param context - Game context
     */
    private async executePutCardUnder(effect: any, context: GameContext): Promise<void> {
        if (!this.turnManager) return;
        const player = context.player;

        const source = effect.source; // 'top_of_deck', 'chosen', etc.
        const facedown = effect.facedown !== false; // Default to facedown
        const optional = effect.optional || false;

        // Resolve targets using standard mechanism
        const targets = await this.resolveTargets(effect.target, context);

        if (targets.length === 0) {
            if (optional) {
                this.turnManager.logger.debug(`[executePutCardUnder] No valid targets or selection cancelled, skipping optional effect.`);
                return;
            }
            this.turnManager.logger.debug(`[executePutCardUnder] No target found.`);
            return;
        }

        const targetCharacter = targets[0];

        // Resolve source card
        let cardToPlace = null;

        if (source === 'top_of_deck') {
            if (player.deck.length > 0) {
                cardToPlace = takeCardFromTop(player)!;
            } else if (!optional) {
                this.turnManager.logger.debug(`[${player.name}] No cards in deck to place under ${targetCharacter.name}.`);
                return;
            }
        } else {
            this.turnManager.logger.warn(`[executePutCardUnder] Unsupported source: ${source}`);
            return;
        }

        if (cardToPlace) {
            await putCardUnder(this.turnManager, targetCharacter, cardToPlace, { facedown });

            this.turnManager.logger.info(`📥 Placed ${facedown ? 'facedown card' : cardToPlace.name} under ${targetCharacter.name} (${targetCharacter.meta.cardsUnder.length} total)`);

            // Mark Boost as used for this turn (even if card was placed via another ability)
            // This ensures UI hides Boost button since the effect has already happened
            if (!targetCharacter.meta.usedAbilities) targetCharacter.meta.usedAbilities = {};
            targetCharacter.meta.usedAbilities.boost = this.turnManager.game.state.turnCount;

            // CRITICAL: Recalculate static abilities to apply conditional effects like Flynn Rider's buff
            this.turnManager.recalculateEffects();
        }
    }

    /**
     * Execute a keyword effect (e.g. Boost)
     */
    private async executeKeyword(effect: { type: 'keyword', keyword: string, keywordValue?: string, keywordValueNumber?: number }, context: GameContext): Promise<boolean> {
        if (effect.keyword.toLowerCase() === 'boost') {
            const boostCost = effect.keywordValueNumber || parseInt(effect.keywordValue || '0');
            const player = context.player;

            // Check ink manually
            const availableInk = player.inkwell.filter((c: any) => c.ready).length;
            if (availableInk < boostCost) {
                if (this.turnManager) this.turnManager.logger.debug(`[BOOST] Not enough ink to Boost. Need ${boostCost}, have ${availableInk}`);
                return false;
            }

            // Pay cost
            let paid = 0;
            for (const ink of player.inkwell) {
                if (ink.ready && paid < boostCost) {
                    ink.ready = false;
                    paid++;
                }
            }
            if (this.turnManager) this.turnManager.logger.action(player.name, `Paid ${boostCost} ink to Boost`);

            // Execute Put Card Under logic manually for "Top Deck -> Self"
            const targetCharacter = context.card;
            if (!targetCharacter) return false;

            if (player.deck.length === 0) {
                if (this.turnManager) this.turnManager.logger.debug(`[BOOST] No cards in deck.`);
                return false;
            }

            const cardToPlace = takeCardFromTop(player)!;
            (cardToPlace as any).ready = true;

            await putCardUnder(this.turnManager, targetCharacter, cardToPlace, { facedown: true });

            if (this.turnManager) this.turnManager.logger.info(`📥 Placed facedown card under ${targetCharacter.name} (${targetCharacter.meta.cardsUnder.length} total)`);
            return true;
        }

        return false;
    }

    /**
     * Shuffle into deck
     */
    private async executeShuffleIntoDeck(effect: Extract<EffectAST, { type: 'shuffle_into_deck' }>, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        targets.forEach(target => {
            const owner = this.turnManager.game.state.players[target.ownerId];
            if (!owner) return;

            moveCardToZone(owner, target, ZoneType.Deck);

            // Shuffle
            for (let i = owner.deck.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [owner.deck[i], owner.deck[j]] = [owner.deck[j], owner.deck[i]];
            }
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`🔀 Shuffled ${targets.length} card(s) into deck`);
        }
    }

    /**
     * Search deck (enhanced implementation)
     */


    /**
     * Set strength (absolute value, not modify)
     */

    /**
     * Set willpower (absolute value, not modify)
     */

    /**
     * Add counter to card
     */

    /**
     * Play card from discard
     */
    private async executePlayFromDiscard(
        effect: { type: 'play_from_discard', target?: TargetAST, filter?: any, free?: boolean, costAdjust?: number },
        context: GameContext
    ): Promise<void> {
        const player = context.player;
        
        // Normalize filter to target if needed
        const target = effect.target || {
            type: 'chosen_card_in_discard',
            filter: effect.filter || {}
        };
        
        const targets = await this.resolveTargets(target, context);

        if (targets.length > 0) {
            const card = targets[0]; // Play first matching card (player would choose in real game)

            // Remove from discard
            const index = player.discard.indexOf(card);
            if (index !== -1) {
                moveCardToZone(player, card, ZoneType.Play);

                if (this.turnManager) {
                    this.turnManager.logger.action(player.name, `plays ${card.name} from discard${effect.free ? ' for free' : ''}`);
                }
            }
        }
    }

    /**
     * Modify stats based on card count
     */

    /**
     * Return card from discard to hand/deck
     */
    private async executeReturnFromDiscard(
        effect: { type: 'return_from_discard', target: TargetAST, destination?: string },
        context: GameContext
    ): Promise<void> {
        const player = context.player;
        const targets = await this.resolveTargets(effect.target, context);
        const destination = effect.destination || 'hand';

        if (this.turnManager) {
            this.turnManager.logger.debug(`[executeReturnFromDiscard] Resolved ${targets.length} targets from discard`);
        }

        targets.forEach((card: any) => {
            const index = player.discard.indexOf(card);
            if (index !== -1) {
                player.discard.splice(index, 1);

                if (destination === 'hand') {
                    moveCardToZone(player, card, ZoneType.Hand);
                } else if (destination === 'top_of_deck') {
                    putCardsOnBottom(player, card);
                    card.zone = ZoneType.Deck;
                }

                if (this.turnManager) {
                    this.turnManager.logger.info(`[EffectExecutor] Returned ${card.name} from discard to ${destination}`);
                }
            } else {
                if (this.turnManager) {
                    this.turnManager.logger.warn(`[executeReturnFromDiscard] Card ${card.name} not found in discard (index ${index})`);
                }
            }
        });
    }

    /**
     * Request a choice from a player
     * This method is async and will wait for the choice to be resolved
     */
    async requestChoice(choice: ChoiceRequest): Promise<ChoiceResponse> {
        this.pendingChoice = choice;

        // Return a promise that resolves when choice is made
        return new Promise((resolve) => {
            this.choiceResolver = resolve;

            // Emit choice request to TurnManager
            if (this.turnManager) {
                this.turnManager.emitChoiceRequest(choice).then((result: ChoiceResponse) => {
                    this.resolveChoice(result);
                });
            } else {
                // Fallback: auto-resolve with first option (for testing without TurnManager)
                const autoResult: ChoiceResponse = {
                    requestId: choice.id,
                    playerId: choice.playerId,
                    selectedIds: choice.options.slice(0, choice.min).map(opt => opt.id),
                    timestamp: Date.now()
                };
                this.resolveChoice(autoResult);
            }
        });
    }

    /**
     * Resolve a pending choice with a result
     */
    resolveChoice(result: ChoiceResponse): void {
        if (this.choiceResolver) {
            this.choiceResolver(result);
            this.choiceResolver = null;
            this.pendingChoice = null;
        }
    }

    /**
     * Get the current pending choice (if any)
     */
    getPendingChoice(): ChoiceRequest | null {
        return this.pendingChoice;
    }

    // ====== EFFECT EXECUTION METHODS ======================================================================
    // UTILITY METHODS (Private helpers for common operations)
    // ============================================================================

    /**
     * Draw cards from deck to hand
     */
    private async drawCards(player: any, amount: number): Promise<number> {
        const initialDeckSize = player.deck.length;
        const toDraw = Math.min(amount, initialDeckSize);

        if (this.turnManager) {
            await this.turnManager.drawCards(player.id, amount);
        } else {
            // Fallback for tests without turnManager? (Should likely shouldn't happen)
            // Copy old logic if needed, but turnManager is usually present
            let drawn = 0;
            for (let i = 0; i < amount && player.deck.length > 0; i++) {
                const card = drawCard(player);
                if (card) {
                    drawn++;
                }
            }
            return drawn;
        }

        return toDraw;
    }

    /**
     * Banish a card (move to discard from any zone)
     */
    private banishCard(card: any, owner: any): void {
        moveCardToZone(owner, card, ZoneType.Discard);
    }

    /**
     * Apply stat modifier to a target
     */
    private applyStatModifier(target: any, stat: string, amount: number, duration?: string): void {
        if (!target.modifiers) {
            target.modifiers = [];
        }
        target.modifiers.push({
            stat,
            amount,
            duration: duration || 'permanent',
            type: 'stat_modification'
        });
    }

    /**
     * Grant keyword to target
     */
    private grantKeyword(target: any, keyword: string, duration?: string): void {
        if (!target.grantedKeywords) {
            target.grantedKeywords = [];
        }
        target.grantedKeywords.push({
            keyword,
            duration: duration || 'permanent'
        });
    }

    /**
     * Modify lore for a player
     */
    private modifyLore(player: any, amount: number): void {
        player.lore = Math.max(0, player.lore + amount);
    }

    /**
     * Put card into inkwell
     */
    private putIntoInkwell(card: any, owner: any, exerted: boolean = false): void {
        card.ready = !exerted;
        moveCardToZone(owner, card, ZoneType.Inkwell);
    }

    // =============================================================================
    // CHOICE SYSTEM - Interactive Targeting (SYNCHRONOUS)
    // =============================================================================

    /**
     * Request a target choice from a player (synchronous).
     * UNIFIED IMPLEMENTATION (Phase 3) - Uses turnManager.requestChoice()
     * No bot detection - just routes to TurnManager who handles players uniformly.
     */
    private async requestTargetChoice(request: Partial<any>, context: GameContext): Promise<any[]> {
        if (!this.turnManager) {
            throw new Error('[EffectExecutor] Cannot request choice without Turn Manager');
        }

        // Map target type strings to proper ChoiceType enum values for visual card display
        // const { ChoiceType } = require('../models'); <--- Removed dynamic require
        let choiceType = ChoiceType.TARGET_CHARACTER; // Default to card-based display

        if (request.type) {
            const typeStr = String(request.type).toLowerCase();
            if (typeStr.includes('opposing_character') || typeStr.includes('opposing-character')) {
                choiceType = ChoiceType.TARGET_OPPOSING_CHARACTER;
            } else if (typeStr.includes('character')) {
                choiceType = ChoiceType.TARGET_CHARACTER;
            } else if (typeStr.includes('item')) {
                choiceType = ChoiceType.TARGET_ITEM;
            } else if (typeStr.includes('location')) {
                choiceType = ChoiceType.TARGET_LOCATION;
            } else if (typeStr.includes('hand')) {
                choiceType = ChoiceType.TARGET_CARD_IN_HAND;
            } else if (typeStr.includes('discard')) {
                choiceType = ChoiceType.TARGET_CARD_IN_DISCARD;
            } else if (typeStr.includes('card') || typeStr.includes('target')) {
                choiceType = ChoiceType.TARGET_CARD;
            }
        }

        const fullRequest: import('../models').ChoiceRequest = {
            id: `choice_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            type: choiceType,
            playerId: context.player.id,
            prompt: request.prompt || 'Make a choice',
            options: request.options || [],
            min: request.min,
            max: request.max,
            source: {
                card: context.card,
                abilityName: context.abilityName,
                abilityText: context.abilityText,
                player: context.player
            },
            timestamp: Date.now()
        };

        this.turnManager.logger.debug(`[EffectExecutor] Requesting choice: ${fullRequest.prompt} (${fullRequest.options.length} options)`);

        // UNIFIED: Just ask TurnManager, it routes to correct player controller
        // Fallback for tests without full TurnManager implementation
        let response: import('../models').ChoiceResponse;
        if (typeof this.turnManager.requestChoice === 'function') {
            response = await this.turnManager.requestChoice(fullRequest);
        } else {
            // Fallback: For optional effects ("may"), decline by returning empty selection
            // This respects the "may" wording - the player must actively choose to use it
            this.turnManager.logger.debug(`[EffectExecutor] No requestChoice available, declining optional choice`);
            response = {
                requestId: fullRequest.id,
                playerId: fullRequest.playerId,
                selectedIds: [], // Don't auto-select - let optional effects be declined
                timestamp: Date.now()
            };
        }

        // Convert response IDs back to option objects
        const selected = fullRequest.options.filter((opt: any) => response.selectedIds.includes(opt.id));

        // ENFORCE the limit we advertised. `min`/`max` were sent to the client and then
        // never checked, so whatever came back was applied verbatim — "put up to 2 cards
        // from your discard into your inkwell" happily inked the entire discard pile if the
        // response said so. The engine is the authority on the rules, not the responder
        // (a UI bug, a bot, or a test handler must not be able to break a card's limit).
        const max = typeof fullRequest.max === 'number' ? fullRequest.max : undefined;
        if (max !== undefined && selected.length > max) {
            this.turnManager.logger.error(
                `[EffectExecutor] Choice response selected ${selected.length} option(s) but the ` +
                `limit is ${max} ("${fullRequest.prompt}"). Truncating to ${max} — the caller ` +
                `returned an illegal selection.`
            );
            return selected.slice(0, max);
        }

        return selected;
    }

    /**
     * THE single "is this card a legal chosen target" decision, for an interactive
     * `chosen*` target type. Used by every path that picks or validates a chosen card:
     * the options list (`getValidTargets`), a preset target from the event, and a mock
     * choice in tests. Those three used to decide validity independently — with different
     * Ward checks (`hasAbilityKeyword` vs `keywords.includes('Ward')`) and different
     * ownership handling — so a card offered by one could be rejected by another. That
     * divergence is the APP-610 class.
     *
     * Self-contained: ownership implied by the target type is folded into the filter, so
     * this is correct without a surrounding per-player loop.
     */
    private passesChosenTargetFilter(card: any, targetType: string, filter: any, context: GameContext): boolean {
        // Type gate: which card types this target type may pick. The preset and mock paths
        // used to SKIP this, so a `chosen_item` effect with an event-supplied Character target
        // (or a `chosen_character` with a typeless card) was accepted — the options list would
        // never have offered it. Folded in here so all three paths gate identically.
        if (!this.chosenTargetTypeMatches(card, targetType)) return false;

        // Ownership implied by the target type, folded into the filter so a single
        // checkFilter enforces it (the preset/mock paths have no player loop to skip on).
        // Derived from the same scope the options list uses, so the two cannot disagree.
        const scope = this.chosenTargetScope(targetType);
        // "chosen OTHER character" may not pick the source, on every path.
        if (scope.excludeSource && context.card && card.instanceId === context.card.instanceId) return false;
        const effectiveFilter = { ...(filter || {}) };
        if (scope.owner === 'opponent') effectiveFilter.opposing = true;
        if (scope.owner === 'self') effectiveFilter.mine = true;
        if (!this.checkFilter(card, effectiveFilter, context)) return false;

        // Ward: an opponent cannot choose a character with Ward. Unified on
        // `hasAbilityKeyword` — the preset/mock paths used `keywords.includes('Ward')`, which
        // missed Ward carried in keywordAbilities.
        const isOpponent = context.player.id !== card.ownerId;
        if (isOpponent && hasAbilityKeyword(card, 'ward')) return false;

        return true;
    }

    /**
     * The single reusable query behind every "select cards from the board" target — the
     * group cases (`all_opposing_characters`, `your_characters`, …) and the candidate list
     * for interactive `chosen*` picks alike. Scan `zones` (default `play`) across the players
     * `owner` selects, keep cards of the allowed `kinds` that pass `filter`.
     *
     * Deliberately does NOT apply Ward or the leaving-play exclusion — those are concerns of
     * an interactive *choice*, not of "which cards match". `getValidTargets` layers them on;
     * a static group effect ("your characters get +1") must reach Ward characters too.
     */
    /** Every Character in play sitting at the location `locationId` (any owner — you only move
     *  your own characters to your own locations, so ownership is naturally constrained). */
    private charactersAtLocation(locationId: string | undefined, _context: GameContext): any[] {
        if (!this.turnManager || !locationId) return [];
        const out: any[] = [];
        for (const p of Object.values(this.turnManager.game.state.players) as any[]) {
            for (const c of (p.play || [])) {
                if ((c.type || '').toLowerCase() === 'character' && c.locationId === locationId) out.push(c);
            }
        }
        return out;
    }

    /** The single highest- or lowest-cost Character among `cards`, as a one-element array.
     *  Ties: the rules say the opposing player chooses; the engine picks the first tied card
     *  deterministically (a real interactive tie-break is a later refinement). */
    private pickCharacterByCost(cards: any[], mode: 'highest' | 'lowest'): any[] {
        const chars = (cards || []).filter((c: any) => (c.type || '').toLowerCase() === 'character');
        if (chars.length === 0) return [];
        const costOf = (c: any) => c.cost ?? 0;
        const best = mode === 'highest'
            ? Math.max(...chars.map(costOf))
            : Math.min(...chars.map(costOf));
        const tied = chars.filter((c: any) => costOf(c) === best);
        return tied.length ? [tied[0]] : [];
    }

    private opponentPlayers(context: GameContext): any[] {
        if (!this.turnManager) return [];
        return (Object.values(this.turnManager.game.state.players) as any[])
            .filter((p: any) => p.id !== context.player.id);
    }

    private selectCandidateCards(scope: CandidateScope, filter: any, context: GameContext): any[] {
        if (!this.turnManager) return [];
        const me = context.player.id;
        const zones = scope.zones ?? ['play'];
        const out: any[] = [];
        for (const p of Object.values(this.turnManager.game.state.players) as any[]) {
            if (scope.owner === 'self' && p.id !== me) continue;
            if (scope.owner === 'opponent' && p.id === me) continue;
            for (const zone of zones) {
                for (const card of (p[zone] || [])) {
                    if (scope.kinds !== 'any' &&
                        !scope.kinds.includes((card.type || '').toLowerCase())) continue;
                    if (scope.excludeSource && context.card &&
                        card.instanceId === context.card.instanceId) continue;
                    if (!this.checkFilter(card, filter, context)) continue;
                    out.push(card);
                }
            }
        }
        return out;
    }

    /**
     * The single source of truth for what an interactive `chosen*` target type selects:
     * which players own the candidates (`owner`) and which card kinds qualify (`kinds`).
     * Both the candidate list and the validate-one predicate below derive from this, so a
     * chosen type means the same thing whether the card is picked or supplied.
     */
    private chosenTargetScope(targetType: string): CandidateScope {
        // `chosen`/`chosen_card`, discard picks and `chosen_player` impose no card-kind gate.
        const UNGATED_KIND = new Set([
            'chosen', 'chosen_card', 'chosen_card_in_discard', 'card_in_discard',
            'card_from_discard', 'chosen_player',
        ]);

        let kinds: 'any' | string[];
        if (UNGATED_KIND.has(targetType)) {
            kinds = 'any';
        } else if (targetType === 'chosen_permanent') {
            kinds = ['character', 'item', 'location'];
        } else {
            const k: string[] = [];
            if (targetType.includes('character')) k.push('character');
            if (targetType.includes('item')) k.push('item');
            if (targetType.includes('location')) k.push('location');
            kinds = k.length > 0 ? k : 'any';
        }

        const owner: CandidateScope['owner'] = targetType.includes('opposing')
            ? 'opponent'
            : (targetType.includes('your') || targetType.includes('own') ? 'self' : 'any');

        // "chosen OTHER character" excludes the source (Yzma, Tuk Tuk).
        const excludeSource = targetType.includes('other');

        return { owner, kinds, excludeSource };
    }

    /**
     * Does `card`'s type satisfy the card-kind a `chosen*` target type requires? Derived from
     * `chosenTargetScope` so the validate-one path (preset/mock) and the select-many path
     * (the options list) can never disagree on kinds.
     */
    private chosenTargetTypeMatches(card: any, targetType: string): boolean {
        const { kinds } = this.chosenTargetScope(targetType);
        if (kinds === 'any') return true;
        return kinds.includes((card.type || '').toLowerCase());
    }

    /** An opponent cannot *choose* a character with Ward. (Ward never blocks group effects.) */
    private opponentCannotChoose(card: any, context: GameContext): boolean {
        return context.player.id !== card.ownerId && hasAbilityKeyword(card, 'ward');
    }

    /**
     * Get valid targets for a choice
     */
    private getValidTargets(targetType: string, filter: any, context: GameContext): any[] {
        if (!this.turnManager) return [];

        // Handle Discard Targeting
        if (targetType === 'chosen_card_in_discard' || targetType === 'card_in_discard' || targetType === 'card_from_discard' || targetType === 'chosen_item_from_discard' || targetType === 'character' || (targetType === 'chosen_card' && filter?.zone?.includes('discard'))) {
            const options: any[] = [];
            const allPlayers = Object.values(this.turnManager.game.state.players) as any[];

            // "return up to 2 ITEM cards from YOUR discard" (Tamatoa): pin owner + kind so the
            // pick can't offer the opponent's discard or non-item cards.
            // APP-612 batch 17: a bare `character` target of `play_from_discard` ("play a character
            // from your discard", Pride Lands) is an interactive pick from YOUR discard, gated to
            // characters. (Its only other producer, play_for_free/Aladdin, self-selects from hand
            // and never calls this resolver.)
            const df = targetType === 'chosen_item_from_discard'
                ? { ...(filter || {}), mine: true, cardType: 'item' }
                : targetType === 'character'
                    ? { ...(filter || {}), mine: true, cardType: 'character' }
                    : filter;

            allPlayers.forEach((player: any) => {
                // If filter specifies mine/opponent, respect it
                if (df?.mine && player.id !== context.player.id) return;
                if (df?.opponent && player.id === context.player.id) return;

                if (player.discard) {
                    player.discard.forEach((card: any) => {
                        if (this.checkFilter(card, df, context)) {
                            options.push({
                                id: card.instanceId,
                                display: `${card.name} (Discard)`,
                                card: card,
                                valid: true
                            });
                        }
                    });
                }
            });
            return options;
        }

        // Handle Player Targeting
        if (targetType === 'chosen_player') {
            const options: any[] = [];
            const allPlayers = Object.values(this.turnManager.game.state.players) as any[];
            allPlayers.forEach((player: any) => {
                options.push({
                    id: player.id,
                    display: player.name || `Player ${player.id}`,
                    // Mock card shape for choice resolution
                    card: { instanceId: player.id, name: player.name || `Player ${player.id}`, ownerId: player.id, isPlayerTarget: true },
                    valid: true
                });
            });
            return options;
        }

        // Handle Hand Targeting (if needed for chosen_card)
        if (targetType === 'chosen_card' && filter?.zone?.includes('hand')) {
            const options: any[] = [];
            const player = context.player; // Usually you only choose from your own hand unless specified
            player.hand.forEach((card: any) => {
                if (this.checkFilter(card, filter, context)) {
                    options.push({
                        id: card.instanceId,
                        display: `${card.name} (Hand)`,
                        card: card,
                        valid: true
                    });
                }
            });
            return options;
        }

        // The candidate list for an interactive pick is the shared query plus the two
        // choice-only concerns: a card mid-exit from play can't be chosen, and an opponent
        // can't choose a Ward character.
        const leavingPlay = (card: any) => context.eventContext
            && context.eventContext.event === GameEvent.CARD_LEAVES_PLAY
            && context.eventContext.card
            && context.eventContext.card.instanceId === card.instanceId;

        return this.selectCandidateCards(this.chosenTargetScope(targetType), filter, context)
            .filter((card: any) => !leavingPlay(card) && !this.opponentCannotChoose(card, context))
            .map((card: any) => {
                const owner = this.turnManager.game.state.players[card.ownerId];
                return { id: card.instanceId, display: `${card.name} (${owner?.name ?? card.ownerId})`, card, valid: true };
            });
    }

    /**
     * Resolve target specification to actual card instances
     * 
     * Translates abstract target specifications (e.g., "chosen_character", "all_opposing_characters")
     * into concrete arrays of CardInstance objects. Handles:
     * - Self targets
     * - Chosen targets (from player choices or event context)
     * - Filtered targets (by type, subtype, owner, status, etc.)
     * - Mock choices (for testing)
     * 
     * @param target - The target specification from the effect AST
     * @param context - Game context for filtering and validation
     * @returns Array of CardInstance objects that match the target specification
     */
    /**
     * Resolve targets specifically for Player objects
     * Handles: 'self', 'opponent', 'all_players', 'all_opponents', 'target_owner'
     */
    public async resolvePlayerTargets(target: TargetAST | undefined, context: GameContext): Promise<any[]> {
        if (!target) return [context.player]; // Default to self if no target specified

        // Handle explicit player targets
        switch (target.type) {
            case 'self':
                return [context.player];

            case 'opponent':
            case 'chosen_opponent':
                // Find opponent(s)
                const opponents = Object.values(this.turnManager.game.state.players).filter((p: any) => p.id !== context.player.id);
                return opponents;

            case 'all_players':
                return Object.values(this.turnManager.game.state.players);

            case 'all_opponents':
                return Object.values(this.turnManager.game.state.players).filter((p: any) => p.id !== context.player.id);

            case 'owner_of_chosen':
                const chosen = context.targets && context.targets[0];
                if (chosen && chosen.ownerId) {
                    const owner = this.turnManager.game.state.players[chosen.ownerId];
                    if (owner) return [owner];
                }
                return [];

            case 'chosen_player':
                const chosenPlayers = await this._resolveTargetsInternal(target, context);
                // The resolved targets are mock cards with instanceId = player.id
                return chosenPlayers.map(pMock => this.turnManager.game.state.players[pMock.instanceId]).filter(p => p);
        }

        return [context.player];
    }

    public async resolveTargets(target: TargetAST | undefined, context: GameContext): Promise<any[]> {
        if (!target) return [];

        // Handle same_target
        if (target.type === 'same_target') {
            const lastTargets = (context as any).lastResolvedTargets || [];
            return lastTargets;
        }

        // Resolve new targets
        const targets = await this._resolveTargetsInternal(target, context);

        // Cache them
        (context as any).lastResolvedTargets = targets;

        return targets;
    }

    private async _resolveTargetsInternal(target: TargetAST, context: GameContext): Promise<any[]> {
        if (!target) return [];

        // Handle same_target (UNIMPLEMENTED PREVIOUSLY)
        if (target.type === 'same_target') {
            const lastTargets = (context as any).lastResolvedTargets || [];
            if (this.turnManager) {
                this.turnManager.logger.debug(`[Executor] Resolving same_target. Found ${lastTargets.length} targets.`);
            }
            return lastTargets;
        }

        let resolvedTargets: any[] = [];

        // Wrap the switch to capture result
        switch (target.type) {
            case 'self':
                resolvedTargets = [context.card];
                break;
            // APP-612 batch 17: bare `character` — an interactive pick from YOUR discard, used by
            // `play_from_discard` ("play a character from your discard", Pride Lands). getValidTargets
            // scopes it to your discard characters; play_for_free (Aladdin) self-selects and never
            // reaches here.
            case 'character':
            case 'chosen_character':
            // APP-612 batch 23: "N chosen characters" (Gumbo Pot heals 2, Voyage moves 2). Plural of
            // chosen_character; the COUNT is carried on the effect (heal.count / move.amount), so the
            // consuming handlers thread it onto target.count before resolving — see executeHeal /
            // handleMoveToLocation. The interactive machinery below already honours target.count.
            case 'chosen_characters':
            case 'chosen_own_character':      // "one of your characters" (Falling Down the Rabbit Hole) — owner self
            case 'chosen_other_character':    // "another chosen character" (Yzma, Tuk Tuk) — any board, excludes the source
            case 'chosen_card':
            case 'chosen_card_in_discard': // Added to interactive list
            case 'chosen_item_from_discard': // Tamatoa: interactive item pick from your discard
            case 'card_in_discard': // Treat as interactive choice
            // "Return a character card from your discard to your hand" (Dragon Gem,
            // I Won't Give In) — same interactive discard pick under another name.
            case 'card_from_discard':
            case 'chosen_opposing_character':
            case 'chosen_item':
            case 'chosen_opposing_item':
            case 'chosen_location':
            case 'chosen_opposing_location':
            case 'chosen_item_or_location':
            case 'chosen_character_item_or_location':
            case 'chosen_character_or_location':  // ADDED: For Emily Quackfaster's put_card_under effect
            case 'chosen_permanent':
            case 'chosen_player':
            case 'chosen':
                // Check payload first (UI/Test injection)
                if ((context as any).payload && (context as any).payload.targets) {
                    return (context as any).payload.targets;
                }

                // Check context.targets (set by previous choice effects)
                if ((context as any).targets && (context as any).targets.length > 0) {
                    return (context as any).targets;
                }

                // ===== INTERACTIVE TARGETING (SYNCHRONOUS) =====
                // First check if target already provided (from event or test mock)
                // IMPORTANT: Only use pre-set targetCard if it's NOT the source card itself.
                const presetTarget = context.eventContext.targetCard;
                const isPresetTargetTheSourceCard = presetTarget && context.card &&
                    presetTarget.instanceId === context.card.instanceId;

                if (presetTarget && !isPresetTargetTheSourceCard) {
                    const targetCard = presetTarget;

                    // Same filter + ownership + Ward decision as the options list and the mock
                    // path — one predicate, so a preset target cannot be accepted where the
                    // offered list would have excluded it.
                    if (this.passesChosenTargetFilter(targetCard, target.type, (target as any).filter, context)) {
                        return [targetCard];
                    }
                    if (this.turnManager) {
                        this.turnManager.logger.warn(`[EffectExecutor] Preset target ${targetCard.name} (${targetCard.instanceId}) rejected by filter/Ward.`);
                    }
                    return [];
                }

                // Check for mock choice (for testing)
                if (this.turnManager && (this.turnManager as any).mockPendingChoice) {
                    const choiceIds = (this.turnManager as any).mockPendingChoice;
                    const resolvedCards: any[] = [];

                    if (this.turnManager) this.turnManager.logger.debug(`[resolveTargets] Resolving mock choices: ${JSON.stringify(choiceIds)} `);

                    choiceIds.forEach((id: string) => {
                        let found = false;
                        Object.values(this.turnManager.game.state.players).forEach((p: any) => {
                            const card = p.play.find((c: any) => c.instanceId === id) || p.discard.find((c: any) => c.instanceId === id);
                            if (card) {
                                // Same shared predicate as the options list and the preset path.
                                if (this.passesChosenTargetFilter(card, target.type, (target as any).filter, context)) {
                                    resolvedCards.push(card);
                                } else if (this.turnManager) {
                                    this.turnManager.logger.warn(`[resolveTargets] Mock choice ${card.name} (${id}) rejected by filter/Ward.`);
                                }
                                found = true;
                            }
                        });
                        if (!found) {
                            this.turnManager.logger.warn(`[EffectExecutor] Mock choice ID ${id} not found in play.`);
                        }
                    });
                    return resolvedCards;
                }

                // ===== NEW: REQUEST CHOICE (SYNCHRONOUS) =====
                // Generate valid target options
                const validOptions = this.getValidTargets(target.type, (target as any).filter, context);

                if (validOptions.length === 0) {
                    if (this.turnManager) {
                        this.turnManager.logger.warn(`[EffectExecutor] No valid targets for ${target.type}`);
                    }
                    return [];
                }

                // Determine counts
                const count = (target as any).count || 1;
                const isUpTo = (target as any).upTo === true;
                const min = isUpTo ? 0 : count;
                const max = count;

                // Better prompts
                let prompt = `Choose a target for ${context.abilityName || 'ability'}`;
                if (target.type.includes('character')) prompt = 'Choose a character';
                if (target.type.includes('item')) prompt = 'Choose an item';
                if (target.type.includes('location')) prompt = 'Choose a location';
                if (target.type === 'chosen_opposing_character') prompt = 'Choose an opposing character';
                if (context.abilityName) prompt += ` (${context.abilityName})`;

                // Request choice SYNCHRONOUSLY -> NOW ASYNC
                let choiceType: any = target.type;
                // Map AST types to ChoiceType enum
                if (target.type === 'chosen_card_in_discard') choiceType = 'target_card_in_discard';
                if (target.type === 'chosen_character') choiceType = 'target_character';
                if (target.type === 'chosen_opposing_character') choiceType = 'target_opposing_character';
                if (target.type === 'chosen_item') choiceType = 'target_item';
                if (target.type === 'chosen_location') choiceType = 'target_location';
                if (target.type === 'chosen_player') choiceType = 'target_player';

                const chosenOptions = await this.requestTargetChoice({
                    type: choiceType as any,
                    prompt,
                    options: validOptions,
                    filter: (target as any).filter,
                    min,
                    max
                }, context);

                // Return chosen cards
                return chosenOptions.map((opt: any) => opt.card).filter((c: any) => c);

            case 'chosen_opponent':
                // Target should be in eventContext.targetCard (which can be a player object)
                if (context.eventContext.targetCard) {
                    return [context.eventContext.targetCard];
                }
                // Fallback: if targetId was passed but not resolved to targetCard in eventContext?
                // Usually eventContext.targetCard is populated by TurnManager.
                return [];
            case 'my_items':
                return this.selectCandidateCards({ owner: 'self', kinds: ['item'] }, (target as any).filter, context);
            case 'all_characters':
                // Ownership (mine/opposing/owner), excludeSelf and damaged all live in the
                // shared filter (card-filter); no need to pre-filter here.
                return this.selectCandidateCards({ owner: 'any', kinds: ['character'] }, (target as any).filter, context);
            case 'count':
                // Handle { type: 'count', what: 'characters', filter: ... }
                // Returns the actual items to iterate over, or an array of length N if items aren't retrievable
                if (this.turnManager && target.what === 'characters') {
                    let items: any[] = [];
                    // This effectively duplicates logic from all_characters but tailored to the 'count' spec
                    Object.values(this.turnManager.game.state.players).forEach((p: any) => {
                        items.push(...p.play.filter((c: any) => c.type === 'Character'));
                    });

                    const filter = (target as any).filter || {};
                    if (filter.controller === 'self' || filter.mine === true) {
                        items = items.filter(c => c.ownerId === context.player.id);
                    }
                    if (filter.zone === ZoneType.Play) {
                        // already filtered by source p.play
                    }
                    return items;
                }
                return [];

            case 'variable':
                if (target.name && context.variables && context.variables[target.name]) {
                    return [context.variables[target.name]];
                }
                return [];

            case 'all_opposing_characters':
                return this.selectCandidateCards({ owner: 'opponent', kinds: ['character'] }, (target as any).filter, context);
            case 'player':
                if ((target as any).value === 'opponent') {
                    if (this.turnManager) {
                        return Object.values(this.turnManager.game.state.players).filter((p: any) => p.id !== context.player.id);
                    }
                    return [];
                }
                return [context.player];
            case 'all_opponents':
            case 'each_player':
            case 'all_players':
                // Returns all players (for effects like "Each player discards their hand...")
                if (this.turnManager) {
                    return Object.values(this.turnManager.game.state.players);
                }
                return [];

            case 'each_opposing_character':
                // Same as all_opposing_characters but semantically "each" for clarity
                return this.selectCandidateCards({ owner: 'opponent', kinds: ['character'] }, (target as any).filter, context);
            case 'all_friendly_characters':
                return this.selectCandidateCards({ owner: 'self', kinds: ['character'] }, (target as any).filter, context);

            // "Your characters gain X" / "Your other Seven Dwarfs characters get +1 ¤".
            // Both resolve to the controller's characters in play; `other_characters` always
            // excludes the source, `your_characters` only when the text said "other"
            // (parsed as filter.other). Previously neither had a case, so 50 cards' static
            // buffs and keyword grants silently applied to nobody.
            case 'your_characters':
            case 'other_characters': {
                if (!this.turnManager) return [];

                const filter: any = (target as any).filter || {};
                const excludeSelf = target.type === 'other_characters' || filter.other === true;
                return this.selectCandidateCards(
                    { owner: 'self', kinds: ['character'], excludeSource: excludeSelf }, filter, context);
            }

            // The controlling player, as an effect target ("⟳ — Draw a card", "gain 1 lore").
            // Synonym of `self`; it existed in parser output but not here, so 21 cards'
            // draw/lore effects resolved to no player and did nothing.
            case 'self_player':
                return [context.player];

            // ---- Aliases the parser emits for already-implemented scopes (APP-612) ----
            //
            // Each was checked against EVERY card that produces it before being aliased —
            // a rename that looks obvious can be wrong (see `card_enters_play`, which reads
            // like an alias of `card_played` and is not).
            //
            // `all`: all 4 producers say "Ready all YOUR characters" (On Your Feet! Now!,
            // Don't Let the Frostbite Bite, We've Got Company!, Nothing We Won't Do) — it is
            // never "all characters on the board".
            case 'all':
            case 'my_characters':
                return this.selectCandidateCards({ owner: 'self', kinds: ['character'] }, (target as any).filter, context);

            // "opposing characters can't ..." / "opposing characters enter play exerted"
            case 'opposing_characters':
                return this.selectCandidateCards({ owner: 'opponent', kinds: ['character'] }, (target as any).filter, context);

            // ---- APP-612 group aliases, batch 1 (2026-08-14) ----
            // Each verified against every producing card. Ownership comes from the type name
            // where it encodes it, else from the parsed `mine`/`filter.mine` flag; a parsed
            // `other` maps to excludeSource. Locations/items reuse the same candidate query as
            // characters, just with different `kinds`.
            case 'all_friendly_locations':   // "Your locations gain X" (Launchpad, Fat Cat)
            case 'your_locations':           // "Your locations get +2 ⛉" (Fix-It Felix Jr.)
                return this.selectCandidateCards({ owner: 'self', kinds: ['location'] }, (target as any).filter, context);
            case 'all_locations': {          // Vault Door: "Your locations…" — ownership rides in filter.mine
                const t: any = target;
                return this.selectCandidateCards({ owner: (t.mine || t.filter?.mine) ? 'self' : 'any', kinds: ['location'] }, t.filter, context);
            }
            case 'all_items': {              // Aurora - Lore Guardian: "your items" (mine flag on the target)
                const t: any = target;
                return this.selectCandidateCards({ owner: (t.mine || t.filter?.mine) ? 'self' : 'any', kinds: ['item'] }, t.filter, context);
            }
            case 'all_opposing_items':       // Figaro: "Opposing items enter play exerted"
                return this.selectCandidateCards({ owner: 'opponent', kinds: ['item'] }, (target as any).filter, context);
            case 'all_opponents_characters': // Sandblast / Giant Hourglass: "each opposing character" — alias of all_opposing_characters
                return this.selectCandidateCards({ owner: 'opponent', kinds: ['character'] }, (target as any).filter, context);
            case 'all_my_characters': {      // Kuzco: "Your OTHER characters gain Resist" — the `other` flag excludes the source
                const t: any = target;
                return this.selectCandidateCards({ owner: 'self', kinds: ['character'], excludeSource: t.other === true }, t.filter, context);
            }
            case 'all_other_characters':     // Jasmine: "all OTHER exerted characters" — both boards, excluding the source
                return this.selectCandidateCards({ owner: 'any', kinds: ['character'], excludeSource: true }, (target as any).filter, context);

            // ---- APP-612 group aliases, batch 2 (2026-08-14) ----
            case 'this_character':           // Hercules: "banish this character" — synonym of self
                return context.card ? [context.card] : [];
            case 'other_locations': {        // The Wall: "your OTHER locations can't be challenged"
                const t: any = target;
                return this.selectCandidateCards(
                    { owner: (t.mine || t.filter?.mine) ? 'self' : 'any', kinds: ['location'], excludeSource: true }, t.filter, context);
            }
            case 'all_inkwell_cards':        // Mufasa / Belle & Beast: "exert all cards in YOUR inkwell"
            case 'all_ink':                  // Mufasa: same — every card in your inkwell
                return this.selectCandidateCards({ owner: 'self', kinds: 'any', zones: ['inkwell'] }, (target as any).filter, context);

            // ---- APP-612 all_cards, batch 12 (2026-08-14) ----
            // "all cards in <zone> matching <filter>". The filter.zone is either a real zone
            // (hand/discard — HeiHei, Perdita, Jafar) or the 'location' card KIND in play (Iago,
            // Destructive Misstep). All five producers act on YOUR cards unless filter.owner is
            // explicitly 'opponent'. cardType → kinds; name/subtype ride through checkFilter.
            case 'all_cards': {
                const f: any = (target as any).filter || {};
                const owner: CandidateScope['owner'] = f.owner === 'opponent' ? 'opponent' : 'self';
                let kinds: 'any' | string[] = f.cardType ? [String(f.cardType).toLowerCase()] : 'any';
                // filter.zone is the PARSER's zone string (not card.zone). 'location' is a card
                // KIND in play; the others map to real zone arrays. A map keeps this out of the
                // `.zone === '<zone>'` pattern the zone-enum guard forbids for card.zone.
                let zones: ('play' | 'discard' | 'hand' | 'inkwell' | 'deck')[] = ['play'];
                if (f.zone === 'location') {
                    kinds = ['location'];
                } else if (typeof f.zone === 'string') {
                    const byZone: Record<string, ('play' | 'discard' | 'hand' | 'inkwell' | 'deck')[]> = {
                        hand: ['hand'], discard: ['discard'], inkwell: ['inkwell'], deck: ['deck'], play: ['play'],
                    };
                    if (byZone[f.zone]) zones = byZone[f.zone];
                }
                const rest: any = { ...f };
                delete rest.zone; delete rest.owner; delete rest.cardType; delete rest.mine;
                return this.selectCandidateCards({ owner, kinds, zones }, rest, context);
            }

            // ---- APP-612 location-relative, batch 5 (2026-08-14) ----
            // "characters ... while here" / "they [the characters here]" — the source card is the
            // LOCATION; resolve to the characters sitting at it (filtered).
            case 'characters_here':          // Bad-Anon: "Villain characters ... while here"
            case 'characters_at_location':   // Atlantica: "Characters ... while here"
            case 'chosen_character_at_self': { // Andy's Room: "you have only 1 character here, they get…"
                const at = this.charactersAtLocation(context.card?.instanceId, context);
                const filter = (target as any).filter;
                return filter ? at.filter((c: any) => this.checkFilter(c, filter, context)) : at;
            }
            // APP-612 batch 18 (2026-08-17): "Chosen character here gets …" (Training Grounds).
            // Like chosen_character_at_self the candidate pool is the characters at the SOURCE
            // location, but the player picks one rather than every character being affected.
            case 'chosen_character_at_location': {
                const filter = (target as any).filter;
                const here = this.charactersAtLocation(context.card?.instanceId, context)
                    .filter((c: any) => !filter || this.checkFilter(c, filter, context));
                if (here.length === 0) return [];

                // Preset (event-supplied) target, if it is genuinely one of the characters here.
                const preset = context.eventContext?.targetCard;
                if (preset && here.some((c: any) => c.instanceId === preset.instanceId)) return [preset];

                // Mock choice (tests).
                const mock = this.turnManager && (this.turnManager as any).mockPendingChoice;
                if (mock) {
                    const picked = here.filter((c: any) => mock.includes(c.instanceId));
                    if (picked.length > 0) return picked;
                }

                const count = (target as any).count || 1;
                const selected = await this.requestTargetChoice({
                    type: 'character',
                    prompt: `Choose a character here for ${context.abilityName || 'ability'}`,
                    options: here.map((c: any) => ({ id: c.instanceId, display: c.name, card: c, valid: true })),
                    min: (target as any).upTo ? 0 : count,
                    max: count,
                }, context);
                return selected.map((s: any) => s.card || here.find((c: any) => c.instanceId === s.id)).filter(Boolean);
            }
            // APP-612 batch 19 (2026-08-17): "each Illumineer chooses and banishes one of their
            // characters, one item, and one location" (Metal Scorpion). Feeds a `banish` effect, so
            // this must resolve to the actual cards each player gives up. "Each Illumineer" is every
            // player (including the source's controller). filter names how many of each kind:
            // { characters: 1, items: 1, locations: 1 }. Each player's own choice is modelled as the
            // least-valuable card of that kind (the same "least bad" bot logic the opponent-choice
            // handler already uses).
            case 'each_player_chooses': {
                const filter: any = (target as any).filter || {};
                const players = this.turnManager
                    ? (Object.values(this.turnManager.game.state.players) as any[])
                    : [];
                const KINDS: [string, string][] = [['characters', 'character'], ['items', 'item'], ['locations', 'location']];
                const picks: any[] = [];
                for (const p of players) {
                    for (const [key, kind] of KINDS) {
                        const n = filter[key];
                        if (!n) continue;
                        const pool = (p.play || []).filter((c: any) => (c.type || '').toLowerCase() === kind);
                        picks.push(...[...pool].sort((a: any, b: any) => (a.cost || 0) - (b.cost || 0)).slice(0, n));
                    }
                }
                return picks;
            }
            // APP-612 batch 22 (2026-08-17): "this character AND one of your other characters" — the
            // compound target of Tuk Tuk / Russell / Carl's move_to_location. Resolves to the source
            // card plus one interactively-chosen OTHER character of yours (delegated to the existing
            // chosen_other_character machinery, which excludes the source and honours mine/owner).
            case 'self_and_chosen_other': {
                const self = context.card ? [context.card] : [];
                const others = await this.resolveTargets(
                    { type: 'chosen_other_character', filter: (target as any).filter } as any, context);
                return [...self, ...others.filter((c: any) => !self.some((s: any) => s.instanceId === c.instanceId))];
            }
            // APP-612 batch 24 (2026-08-17): "all cards from under this location" (Graveyard of
            // Christmas Future). Despite the name, this is NOT turn-scoped — the card text is "put ALL
            // cards from under this location into your hand." Resolves to the cards currently stashed
            // under the source host; returning them detaches them from cardsUnder via the mover.
            case 'card_put_under_this_turn': {
                const host: any = context.card;
                const under = host?.meta?.cardsUnder ?? host?.cardsUnder ?? [];
                return [...under]; // copy — the consumer mutates cardsUnder as it moves each card
            }
            // ---- APP-612 cost-superlatives, batch 6 (2026-08-14) ----
            // "the opposing character with the lowest cost" (Gaston) / "the character with the
            // highest cost each Illumineer has in play" (Endless Staircase).
            case 'opposing_character': {
                const opps = this.opponentPlayers(context);
                if ((target as any).criteria === 'highest_cost_per_player') {
                    return opps.flatMap((p: any) => this.pickCharacterByCost(p.play, 'highest'));
                }
                const mode = (target as any).criteria === 'highest_cost' ? 'highest' : 'lowest';
                return this.pickCharacterByCost(opps.flatMap((p: any) => p.play), mode);
            }
            // "the highest cost character each opposing player has in play" (Choppy Waters).
            case 'highest_cost': {
                const opps = this.opponentPlayers(context);
                if ((target as any).scope === 'each_opponent') {
                    return opps.flatMap((p: any) => this.pickCharacterByCost(p.play, 'highest'));
                }
                const all = this.turnManager
                    ? (Object.values(this.turnManager.game.state.players) as any[]).flatMap((p: any) => p.play)
                    : [];
                return this.pickCharacterByCost(all, 'highest');
            }

            // "this character" is at a location; return that location (Carl Fredricksen).
            case 'location_at_self': {
                const locId = context.card?.locationId;
                if (!locId || !this.turnManager) return [];
                for (const p of Object.values(this.turnManager.game.state.players) as any[]) {
                    const loc = (p.play || []).find((c: any) => c.instanceId === locId);
                    if (loc) return [loc];
                }
                return [];
            }

            // "Opponents need 25 lore to win" / "Opposing players can't use battleground
            // abilities" (Ursula's Contract) — every opponent player.
            case 'opponents':
            case 'opposing_players':
                if (!this.turnManager) return [];
                return Object.values(this.turnManager.game.state.players)
                    .filter((p: any) => p.id !== context.player.id);

            // ---- APP-612 owner-of-chosen & revealed, batch 8 (2026-08-14) ----
            // The PLAYER who owns the just-chosen / targeted / banished card: "their player gains
            // 2 lore" (Glean), "into THEIR player's inkwell" (Sudden Scare), Hades/Chernabog. The
            // chosen card sits in context.targets (set by the preceding choice) or the event.
            case 'owner_of_chosen':
            case 'target_owner':
            case 'controller_of_banished': {
                const chosen = (context as any).targets?.[0]
                    ?? context.eventContext?.targetCard ?? context.eventContext?.card;
                if (chosen && this.turnManager) return [this.turnManager.game.getPlayer(chosen.ownerId)];
                return [];
            }
            // The card just revealed (Queen's/King's Sensor Core: "put the revealed card into
            // your hand" / "on top of your deck").
            case 'revealed_card': {
                const revealed = (context.eventContext as any)?.revealedCard ?? (context as any).targets?.[0];
                return revealed ? [revealed] : [];
            }
            // "Ready chosen character. THEY can't quest" (Fan the Flames, Shield of Virtue, …) /
            // "Those characters [just exerted] can't ready" (Ursula's Plan) — the characters the
            // PRECEDING effect just acted on, threaded through context.targets. (End-to-end also
            // relies on the sequence threading targets; this branch is the resolution half.)
            case 'affected_characters':
            case 'exerted_characters':
                return (context as any).targets ?? [];

            // Friar Tuck: "the player or players with the most cards in their hand."
            case 'players_with_most_cards': {
                if (!this.turnManager) return [];
                const players = Object.values(this.turnManager.game.state.players) as any[];
                const max = Math.max(...players.map((p: any) => p.hand?.length ?? 0));
                return players.filter((p: any) => (p.hand?.length ?? 0) === max);
            }

            // "All cards in your hand count as having ◉"
            case 'cards_in_hand': {
                const filter: any = (target as any).filter || {};
                return (context.player.hand || []).filter(
                    (c: any) => this.checkFilter(c, filter, context)
                );
            }

            // "them"/"they" — the card the triggering event acted ON, as opposed to
            // `trigger_source` which is the card that caused it. Ursula's Lair returns the
            // character banished while here; Mirabel readies the character you just healed.
            // Yzma - Above It All: "Whenever another character is banished in a challenge, return
            // THAT card to hand." The banished card rides as `banishedCard` on CHALLENGE_BANISH
            // (evt.card there is the BANISHER, so this is NOT an alias of event_target).
            case 'triggered_card': {
                const evt: any = context.eventContext || {};
                const resolved = evt.banishedCard ?? evt.targetCard ?? evt.target ?? evt.card;
                if (resolved) return [resolved];
                this.turnManager?.logger.error(
                    `[EffectExecutor] 'triggered_card' could not resolve on ` +
                    `"${(context as any).card?.fullName || (context as any).card?.name || 'unknown card'}" — ` +
                    `the event context carries no banished/target card. The ability did nothing.`
                );
                return [];
            }
            case 'event_target':
            case 'trigger_target': {
                const evt: any = context.eventContext || {};
                const resolved = evt.target ?? evt.targetCard ?? evt.card;
                if (resolved) return [resolved];
                this.turnManager?.logger.error(
                    `[EffectExecutor] '${target.type}' could not resolve on ` +
                    `"${(context as any).card?.fullName || (context as any).card?.name || 'unknown card'}" — ` +
                    `the event context carries no target. The ability did nothing.`
                );
                return [];
            }
            case 'each_opponent':
            case 'opponent':
                // Return all opponents or single opponent
                if (this.turnManager) {
                    const opponents: any[] = [];
                    Object.values(this.turnManager.game.state.players).forEach((p: any) => {
                        if (p.id !== context.player.id) {
                            opponents.push(p);
                        }
                    });
                    return opponents;
                }
                return [];
            case 'top_card_of_deck':
                // Return top card of player's deck
                if (context.player && context.player.deck && context.player.deck.length > 0) {
                    return [peekDeckTop(context.player)];
                }
                return [];
            // "the challenging character" — the attacker in a challenge. Supplied as
            // `challenger` on CARD_CHALLENGED and CHARACTER_BANISHED_IN_CHALLENGE.
            // The PLAYER controlling the challenger (Flynn Rider, Anastasia: "the challenging
            // player chooses and discards"). Distinct from challenging_character (the card).
            case 'challenging_player':
                if (context.eventContext?.challenger && this.turnManager) {
                    return [this.turnManager.game.getPlayer(context.eventContext.challenger.ownerId)];
                }
                return [];
            // "the challenged character" — the defender the source challenged. Prince Phillip is
            // banished WHILE challenging, so on character_challenged_and_banished the `challenger`
            // (the banisher) is exactly the character he attacked.
            case 'challenged_character':
                if (context.eventContext?.challenger) {
                    return [context.eventContext.challenger];
                }
                return [];

            case 'challenging_character':
                if (context.eventContext?.challenger) {
                    return [context.eventContext.challenger];
                }
                this.turnManager?.logger.error(
                    `[EffectExecutor] 'challenging_character' could not resolve on ` +
                    `"${(context as any).card?.fullName || (context as any).card?.name || 'unknown card'}" — ` +
                    `no challenger in the event context. The ability did nothing.`
                );
                return [];

            case 'trigger_card':
            // Te Kā: "whenever an opposing character is exerted, banish THEM." The exerted
            // character is the event's subject (evt.card) — same as trigger_source.
            case 'triggering_character':
            // Alma Madrigal: "whenever one or more of your characters sings a song, ready THOSE
            // characters." CARD_SINGS_SONG fires per singer with the singer as evt.card.
            case 'singing_characters':
            // "they" in "Whenever you play a character, THEY gain Resist +1" — the card that
            // caused the trigger. A synonym of `trigger_card`; it had no case, so 8 cards'
            // keyword grants silently applied to nobody.
            case 'trigger_source':
                if (context.eventContext && context.eventContext.card) {
                    return [context.eventContext.card];
                }
                // Reaching here means the trigger fired without recording what caused it.
                // Returning [] quietly would make the ability look like it chose to do
                // nothing, so say it plainly.
                this.turnManager?.logger.error(
                    `[EffectExecutor] '${target.type}' could not resolve on ` +
                    `"${(context as any).card?.fullName || (context as any).card?.name || 'unknown card'}" — ` +
                    `the event context carries no card. The ability did nothing.`
                );
                return [];
            case 'all_opposing_cards':
                // Return all opposing cards with optional filtering
                if (this.turnManager) {
                    let cards: any[] = [];
                    Object.values(this.turnManager.game.state.players).forEach((p: any) => {
                        if (p.id !== context.player.id) {
                            cards = cards.concat(p.play);
                        }
                    });

                    if ((target as any).filter) {
                        cards = cards.filter((card: any) => {
                            // Check cost with comparison
                            if ((target as any).filter.cost !== undefined && (target as any).filter.costComparison) {
                                const cost = card.cost || 0;
                                const targetCost = (target as any).filter.cost;

                                switch ((target as any).filter.costComparison) {
                                    case 'less_or_equal': if (cost > targetCost) return false; break;
                                    case 'greater_or_equal': if (cost < targetCost) return false; break;
                                    case 'equal': if (cost !== targetCost) return false; break;
                                    default: break;
                                }
                            }

                            // Other filters
                            return this.checkFilter(card, (target as any).filter, context);
                        });
                    }

                    return cards;
                }
                return [];
            // APP-612 batch 13 (2026-08-15): cost-modifier MARKER. This is NOT a card target —
            // it rides on a `cost_reduction` effect ("the next character you play costs 1 less").
            // The reduction is registered against the player by CostFamilyHandler; there is no
            // card to resolve here, so an empty result is correct, not a silent no-op.
            case 'next_card_played':
                return [];
            // APP-612 batch 14 (2026-08-15): static play-cost MARKER ("you pay N less to play
            // <cardType>", Belle's House / Map of Treasure Planet). Consumed by getModifiedCost's
            // static cost_reduction loop (resolveCostReductionParams reads target.cardType), not by
            // target resolution — so an empty result is correct, not a silent no-op.
            case 'play':
                return [];
            // APP-612 batch 15 (2026-08-15): move-cost MARKERS, consumed by getModifiedMoveCost, not
            // by target resolution. `move_to_location` here is the cost_reduction target ("pay N less
            // to move …", Map of Treasure Planet / Raksha) — distinct from the move_to_location
            // EFFECT type. `player_move_cost` is the "your characters move here for free/less" marker
            // (Sorcerer's Tower, Jolly Roger, Sherwood Forest, RLS Legacy). Empty by design.
            case 'move_to_location':
            case 'player_move_cost':
                return [];
            // APP-612 batch 20 (2026-08-17): opponent-forced-choice MARKERS. The opponent chooses one
            // of their own cards; the choosing + banish is performed inline by the
            // opponent_choice_action / opponents_choose_action handlers (which read the target spec,
            // never resolve it). Be King pairs opponent_choice_action with a `banish` whose target is
            // `opponent_chosen_character` — resolving that to [] is correct, the sibling effect does
            // the banish, so this does not double-banish.
            case 'opponent_chosen':
            case 'opponent_chosen_character':
                return [];
            // APP-612 batch 21 (2026-08-17): more opponent-forced-choice markers, consumed inline by
            // opponent_choice_return (Daisy Duck) and global_banish_except_chosen (Cataclysmic
            // Cyclone). No card to resolve here by design.
            case 'opponent_character':
            case 'each_opponent_chooses_one_card_to_keep':
                return [];
            // APP-612 batch 25 (2026-08-17): `card_from_hand` MARKER. The play effects self-select
            // from hand by the target's filter — play_for_free (Just in Time, Bad-Anon) and play_card
            // (Hades) — so the target itself resolves to no cards by design.
            case 'card_from_hand':
                return [];
            default:
                // NOT a no-op. An unrecognised target type means this ability resolved to
                // zero targets and silently did nothing. Say so, loudly. See target-types.ts.
                this.reportUnresolvableTarget(target, context);
                return [];
        }

        return resolvedTargets;
    }

    /**
     * Report a target type the resolver cannot handle.
     *
     * This is deliberately noisy. The alternative — returning `[]` quietly — is how 264
     * card-instances came to be silently inert while every test and metric reported them
     * healthy. An ability that cannot find its target has FAILED; it has not "done nothing".
     *
     * Errors go to the engine log (developer-visible) and the player-facing game log
     * (so a real game shows the ability didn't work, rather than appearing to fizzle).
     */
    private reportUnresolvableTarget(target: TargetAST | undefined, context: GameContext): void {
        const targetType = (target as any)?.type ?? '(no type)';
        const sourceCard = (context as any)?.card;
        const cardName = sourceCard?.fullName || sourceCard?.name || 'unknown card';

        const message =
            `[EffectExecutor] UNIMPLEMENTED TARGET TYPE '${targetType}' on "${cardName}" — ` +
            `the ability resolved to no targets and did nothing. This is a bug, not a rules outcome.`;

        this.turnManager?.logger.error(message, target);

        // Surface it where a player would actually notice.
        try {
            this.turnManager?.logger.effect(
                cardName,
                `ability could not be resolved (unsupported target '${targetType}')`
            );
        } catch {
            // benign: the logger.error above is the authoritative report. A failure in
            // the secondary player-facing log must never mask the original problem.
        }
    }
    /**
     * Execute a for_each loop
     */
    private async executeForEach(effect: Extract<EffectAST, { type: 'for_each' }>, context: GameContext): Promise<void> {
        const variableName = effect.variable;
        const source = effect.in || effect.source; // Use 'in' (parser) or 'source' (legacy)
        const subEffect = effect.effect;

        // Resolve targets to iterate over
        const targets = await this.resolveTargets(source, context);

        if (this.turnManager) {
            this.turnManager.logger.info(`[EffectExecutor] Executing for_each loop over ${targets.length} items.`);
        }

        // Initialize variables if needed
        if (!context.variables) {
            context.variables = {};
        }

        // Iterate and execute
        for (const item of targets) {
            // Set loop variable
            context.variables[variableName] = item;

            // Execute sub-effect
            await this.execute(subEffect, context);
        }

        // Clean up variable?
        delete context.variables[variableName];
    }



    /**
     * Ink from Hand - Put a card from hand into inkwell
     */
    private async executeInkFromHand(effect: { type: 'ink_from_hand', optional?: boolean }, context: GameContext): Promise<void> {
        const player = context.player;

        if (!this.turnManager) return;

        // Check if player has cards in hand
        if (player.hand.length === 0) {
            this.turnManager.logger.debug(`[EffectExecutor] ${player.name} has no cards to ink from hand`);
            return;
        }

        let cardToInk: any;

        // Use requestChoice to allow player selection (and Bot controller support)
        // `valid: true` is required — CardSelectionChoice renders
        // `disabled={!option.valid}`, so omitting it disabled every option. The
        // prompt is REQUIRED (no cancel) and the ability cost is already spent, so
        // the player was softlocked with the board covered by the overlay.
        const options = player.hand.map((c: any) => ({
            id: c.instanceId,
            display: c.name,
            card: c,
            valid: true
        }));

        // Request choice using TARGET_CARD_IN_HAND (ui maps this to hand selection usually)
        // or fall back to modal list
        const response = await this.turnManager.requestChoice({
            id: `ink_${Date.now()}`,
            type: 'target_card_in_hand', // Enum ChoiceType.TARGET_CARD_IN_HAND
            playerId: player.id,
            prompt: "Choose a card to put into your inkwell",
            options: options,
            min: 1,
            max: 1,
            source: {
                card: cardToInk,
                player: player,
                abilityName: "Ink Card"
            }
        });

        if (response && response.selectedIds && response.selectedIds.length > 0) {
            const selectedId = response.selectedIds[0];
            cardToInk = player.hand.find((c: any) => c.instanceId === selectedId);
        }

        if (!cardToInk) {
            this.turnManager.logger.debug(`[EffectExecutor] No card selected for ink.`);
            return;
        }

        // Remove from hand
        const originalZone = cardToInk.zone || 'hand';
        moveCardToZone(player, cardToInk, ZoneType.Inkwell);

        this.turnManager.logger.info(`🖌️ ${player.name} put ${cardToInk.name} into their inkwell`);
        if (this.turnManager.trackZoneChange) {
            this.turnManager.trackZoneChange(cardToInk, originalZone, 'inkwell');
        }
    }

    /**
     * Return multiple cards with cost filter
     */



    /**
     * Play card for free.
     * Handles the 'play_for_free' effect type, managing the sequence of identifying eligible cards,
     * prompting the user for selection (if multiple or optional), and executing the play action.
     * Supports filtering by card type and max cost.
     * @param effect The play_for_free effect.
     * @param context The game context.
     */
    private async executePlayForFree(effect: Extract<EffectAST, { type: 'play_for_free' }>, context: GameContext): Promise<void> {
        // Log: { type: 'play_for_free', filter: { cardType: 'character', maxCost: 2 }, optional: true }

        if (!this.turnManager) return;
        const player = context.player;

        // APP-612 batch 16: the play restriction is parsed onto the TARGET marker
        // (`target.filter`), not `effect.filter`. Reading `effect.filter` blind gave `{}`, so
        // "play a character with cost 5 or less for free" (Just in Time) and "play an Ally with
        // cost 3 or less" (Aladdin) offered EVERY card in hand for free. Prefer the target filter.
        const rawFilter = (effect as any).target?.filter ?? effect.filter ?? {};
        const filter: any = { ...rawFilter };
        // "…with the same name as this character" (Bad-Anon's granted ability) — resolve the
        // sentinel against the source card so the name filter is a real name.
        if (filter.name === 'same_name_as_self') {
            filter.name = context.card?.name ?? context.card?.fullName;
        }
        // `costLimit` is a play-restriction alias for `maxCost` (matchesFilter understands maxCost).
        if (filter.costLimit !== undefined && filter.maxCost === undefined) {
            filter.maxCost = filter.costLimit;
        }

        // Log: { type: 'play_for_free', filter: { cardType: 'character', maxCost: 2 }, optional: true }
        if (this.turnManager) {
            this.turnManager.logger.debug(`[PlayForFree] Filter: ${JSON.stringify(filter)}, Hand size: ${player.hand.length}`);
        }

        // Filter eligible cards from hand using shared helper
        const eligibleCards = player.hand.filter((c: any) => {
            // Use shared filter helper for type/subtype matching
            if (!matchesCardFilter(c, filter)) {
                return false;
            }

            // Check max cost if specified
            if (filter.maxCost !== undefined && (c.cost || 0) > filter.maxCost) {
                return false;
            }

            return true;
        });

        if (eligibleCards.length === 0) {
            if (this.turnManager) {
                this.turnManager.logger.info(`[EffectExecutor] No valid cards to play for free (Filter: ${JSON.stringify(filter)})`);
            }
            return;
        }

        // Build choice options
        const options = eligibleCards.map((card: any) => ({
            id: card.instanceId,
            display: `${card.fullName || card.name} (Cost ${card.cost || 0})`,
            card: card,
            valid: true
        }));

        // Build prompt based on filter
        let cardTypeDesc = 'card';
        if (filter.cardType) {
            cardTypeDesc = filter.cardType;
        }
        let costDesc = '';
        if (filter.maxCost !== undefined) {
            costDesc = ` with cost ${filter.maxCost} or less`;
        }
        let contextStr = '';
        if (context.abilityName) contextStr += context.abilityName;
        if (context.abilityText) {
            if (contextStr) contextStr += ': ';
            contextStr += context.abilityText.replace(/\n/g, ' ');
        }

        let prompt = `Choose a ${cardTypeDesc}${costDesc} to play for free`;
        if (contextStr) {
            if (context.abilityText) {
                prompt = `${contextStr}\n\n${prompt}`;
            } else {
                prompt = `${contextStr}: ${prompt}`;
            }
        }

        // Request choice from player
        const selectedCards = await this.requestTargetChoice({
            type: 'card_in_hand',
            prompt: prompt,
            options: options,
            min: (effect as any).optional ? 0 : 1,
            max: 1
        }, context);

        if (selectedCards.length === 0) {
            if (this.turnManager) {
                this.turnManager.logger.info(`[EffectExecutor] Player chose not to play a card for free`);
            }
            return;
        }

        const cardToPlay = selectedCards[0].card || eligibleCards.find((c: any) => c.instanceId === selectedCards[0].id);

        // Play the card using TurnManager to ensure triggers and state updates happen correctly.
        if (this.turnManager && cardToPlay) {
            this.turnManager.logger.info(`[EffectExecutor] ${player.name} playing ${cardToPlay.name} for free`);
            await this.turnManager.playCard(player, cardToPlay.instanceId, undefined, undefined, undefined, undefined, undefined, { free: true });
        }
    }

    /**
     * APP-612 batch 25: `play_card` — play a specific card FROM HAND, matched by the target
     * marker's filter. Hades - Double Dealer plays "a character with the same name as the banished
     * character for free" — the `same_as_banished` sentinel resolves against the card banished to
     * pay the ability's cost (recorded on the source's meta by use-ability). Unlike play_for_free
     * this is mandatory, not a "may". The `card_from_hand` target is a marker (we self-select here).
     */
    // Public so the deck-manipulation family (which owns `play_card` routing via EFFECT_FAMILY,
    // keeping it out of the execute() dispatch switch and its ratchet) can delegate to it.
    async executePlayCard(effect: any, context: GameContext): Promise<void> {
        if (!this.turnManager) return;
        const player = context.player;

        const rawFilter = (effect as any).target?.filter ?? (effect as any).filter ?? {};
        const filter: any = { ...rawFilter };
        const hadNameSentinel = rawFilter.name === 'same_as_banished' || rawFilter.name === 'same_name_as_self';
        if (rawFilter.name === 'same_as_banished') {
            const rec = context.card?.meta?.lastBanishedForCost;
            filter.name = rec?.name ?? rec?.fullName;
        } else if (rawFilter.name === 'same_name_as_self') {
            filter.name = context.card?.name ?? context.card?.fullName;
        }
        if (hadNameSentinel && !filter.name) return; // the name sentinel resolved to nothing

        const eligible = player.hand.filter((c: any) => matchesCardFilter(c, filter));
        if (eligible.length === 0) {
            this.turnManager.logger.info(`[EffectExecutor] play_card: no card matching ${JSON.stringify(filter)} in hand`);
            return;
        }

        let cardToPlay = eligible[0];
        if (eligible.length > 1) {
            const selected = await this.requestTargetChoice({
                type: 'card_in_hand',
                prompt: `Choose a ${filter.name || 'card'} to play${effect.free ? ' for free' : ''}`,
                options: eligible.map((c: any) => ({ id: c.instanceId, display: c.fullName || c.name, card: c, valid: true })),
                min: 1,
                max: 1,
            }, context);
            cardToPlay = selected[0]?.card || eligible.find((c: any) => c.instanceId === selected[0]?.id) || eligible[0];
        }

        this.turnManager.logger.info(`[EffectExecutor] ${player.name} plays ${cardToPlay.name}${effect.free ? ' for free' : ''}`);
        const options = effect.free ? { free: true } : undefined;
        await this.turnManager.playCard(player, cardToPlay.instanceId, undefined, undefined, undefined, undefined, undefined, options);
    }
    /**
     * Reveal top card of deck
     */
    private async executeRevealTopCard(effect: Extract<EffectAST, { type: 'reveal_top_card' }>, context: GameContext): Promise<void> {
        if (!this.turnManager) return;
        const player = context.player;

        if (player.deck.length > 0) {
            const card = peekDeckTop(player);
            if (this.turnManager) {
                this.turnManager.logger.info(`[EffectExecutor] ${player.name} revealed top card: ${card.name}`);
            }
            // In a real game, this would show the card to all players.
            // For now, logging is sufficient.
            // We might need to store this "revealed" state if subsequent effects depend on it (like check_revealed_card).
            // Let's assume context.eventContext can store it or we attach it to player meta temporarily.
            if (!context.eventContext) context.eventContext = {} as any;
            (context.eventContext as any).revealedCard = card;
        } else {
            if (this.turnManager) {
                this.turnManager.logger.info(`[EffectExecutor] ${player.name} has no cards to reveal.`);
            }
        }
    }

    /**
     * Look at top cards and move to top or bottom
     */
    private async executeLookAndMoveToTopOrBottom(effect: Extract<EffectAST, { type: 'look_and_move_to_top_or_bottom' }>, context: GameContext): Promise<void> {
        if (!this.turnManager) return;
        const player = context.player;
        const amount = effect.amount;

        // Look at top X cards
        const cardsToLook = [];
        for (let i = 0; i < amount; i++) {
            if (player.deck.length > 0) {
                cardsToLook.push(takeCardFromTop(player));
            }
        }

        if (cardsToLook.length === 0) return;

        if (this.turnManager) {
            this.turnManager.logger.info(`[EffectExecutor] ${player.name} looking at top ${cardsToLook.length} cards`);
        }

        // Bot Logic: Put best cards on top, others on bottom.
        // Simple heuristic: Put all on bottom to cycle deck, or keep high cost on bottom?
        // Let's just put them back on top for now to minimize disruption, or put all on bottom.
        // "Look at top X, put any number on bottom, rest on top in any order."
        // Bot will put ALL on bottom for now (simple logic).

        cardsToLook.forEach(card => {
            putCardsOnBottom(player, card); // Unshift puts at start (bottom of stack if pop is top? No, pop is end.)
            // Array: [bottom, ..., top]
            // pop() takes from end (top).
            // unshift() adds to start (bottom).
            // So this puts them on bottom.
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`[EffectExecutor] ${player.name} put ${cardsToLook.length} cards on bottom of deck`);
        }
    }

    /**
     * Play revealed card for free
     */
    private async executePlayRevealedCardForFree(effect: Extract<EffectAST, { type: 'play_revealed_card_for_free' }>, context: GameContext): Promise<void> {
        if (!this.turnManager) return;
        const player = context.player;
        const revealedCard = (context.eventContext as any).revealedCard;

        if (!revealedCard) {
            if (this.turnManager) {
                this.turnManager.logger.info(`[EffectExecutor] No revealed card to play for free.`);
            }
            return;
        }

        // Puts the revealed card (still on top of deck) on the BOTTOM of the deck.
        // Deck convention: end of array = top (see reveal/mill), start = bottom (see look_and_move).
        const putRevealedOnBottom = () => {
            if (player.deck.length > 0 && peekDeckTop(player).instanceId === revealedCard.instanceId) {
                takeCardFromTop(player);
                putCardsOnBottom(player, revealedCard);
                if (this.turnManager) {
                    this.turnManager.logger.info(`[EffectExecutor] ${player.name} put revealed ${revealedCard.name} on the bottom of their deck`);
                }
            }
        };

        // Optional TYPE FILTER: only certain revealed cards may be played (e.g. only characters).
        // A non-matching card goes to the bottom when `otherwise: 'bottom'`. Absent filter = play anything (legacy behaviour).
        if (effect.filter) {
            const wanted = String(effect.filter.type || '').toLowerCase();
            const actual = String(revealedCard.type || '').toLowerCase();
            if (wanted && actual !== wanted) {
                if (this.turnManager) {
                    this.turnManager.logger.info(`[EffectExecutor] Revealed ${revealedCard.name} is not a ${wanted}; not playable.`);
                }
                if (effect.otherwise === 'bottom') putRevealedOnBottom();
                return;
            }
        }

        // Optional "you may play it": let the player decline. Declined cards go to the bottom when `otherwise: 'bottom'`.
        if (effect.optional) {
            const shouldPlay = await this.checkOptional(
                { optional: true, rawText: (effect as any).rawText },
                context,
                `Play revealed ${revealedCard.name} for free?`
            );
            if (!shouldPlay) {
                if (effect.otherwise === 'bottom') putRevealedOnBottom();
                return;
            }
        }

        if (this.turnManager) {
            this.turnManager.logger.info(`[EffectExecutor] ${player.name} playing revealed card ${revealedCard.name} for free`);
        }

        // Remove from deck (it was just revealed, so it's still on top or popped? 
        // reveal_top_card just peeked at it (deck[length-1]). It didn't pop it.
        // So we need to pop it from deck.

        // Check if it's still on top of deck
        if (player.deck.length > 0 && peekDeckTop(player).instanceId === revealedCard.instanceId) {
            takeCardFromTop(player);
        } else {
            // It might have moved?
            if (this.turnManager) {
                this.turnManager.logger.warn(`[EffectExecutor] Revealed card ${revealedCard.name} is not on top of deck anymore?`);
            }
            // Try to find it in deck and remove it?
            // For now assume it is.
        }

        // Add the existing instance to play; never re-instantiate a revealed card.
        revealedCard.ready = false;
        revealedCard.playedThisTurn = true;
        moveCardToZone(player, revealedCard, ZoneType.Play);

        if (this.turnManager) {
            this.turnManager.trackZoneChange(revealedCard, 'deck', 'play');
            // Trigger on_play effects?
        }
    }

    // ====== TIER 2: SIMPLE STATE EFFECTS ======

    /**
     * Prevent next X damage to target
     */
    /**
     * Move damage from one character to another
     */




    // ====== TIER 3: COMPLEX MECHANICS ======

    /**
     * Look at top X cards (scry-like)
     */

    /**
     * Mill until condition met
     */


    /**
     * Ready/untap an exerted card
     */
    private async executeReadyCard(effect: { type: 'ready_card', target: TargetAST, optional?: boolean }, context: GameContext): Promise<boolean | void> {
        const targets = await this.resolveTargets(effect.target, context);

        // Check if optional
        const shouldExecute = await this.checkOptional(effect, context, `Do you want to ready ${targets.length > 1 ? targets.length + ' cards' : 'card'}?`);
        if (!shouldExecute) return false;

        targets.forEach((target: any) => {
            target.ready = true;

            if (this.turnManager) {
                this.turnManager.logger.info(`${target.name} readies`);
            }
        });

        return true;
    }

    // ====== CHOICE-BASED EFFECTS ======




    /**
     * Prevent target from readying
     */
    /**
     * Return card from discard to hand/deck
     */
    /**
     * Exert target
     */
    private async executeExert(effect: { type: 'exert', target: TargetAST, optional?: boolean }, context: GameContext): Promise<boolean | void> {
        const targets = await this.resolveTargets(effect.target, context);

        // Check if optional
        const shouldExecute = await this.checkOptional(effect, context, `Do you want to exert ${targets.length > 1 ? targets.length + ' cards' : 'card'}?`);
        if (!shouldExecute) return false;

        targets.forEach((target: any) => {
            if (target.ready) {
                target.ready = false;
            }
        });

        if (this.turnManager && targets.length > 0) {
            const targetNames = targets.map((t: any) => t.name).join(', ');
            this.turnManager.logger.info(`⤵️ Exerted ${targetNames}`);
        }

        return true;
    }
}
