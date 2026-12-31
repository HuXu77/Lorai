/**
 * Effect AST (Abstract Syntax Tree)
 * 
 * Declarative representation of what an ability does.
 * Effects are interpreted at runtime, not executed during parsing.
 */

import { GameEvent } from './events';
import type { PerAmount } from '../conditions/for-each';
import type { OutcomeCondition, OutcomeFilter, OutcomeStep } from '../conditions/outcome';

/**
 * Expression - dynamic values
 */
export type Expression =
    | PerAmount // "1 lore for each …"
    // "2 damage for each action card discarded this way"
    | { type: 'outcome_stat', step: OutcomeStep, stat: 'strength' | 'willpower' | 'lore' }
    | { type: 'outcome_count', step: OutcomeStep, filter: OutcomeFilter, multiplier?: number }
    | { type: 'constant', value: number }
    | { type: 'variable', name: string } // e.g., "damage_removed"
    | { type: 'count', what?: string, filter?: any, source?: string, owner?: string, count?: string } // e.g., "cards in hand" or "damaged_opponent_characters"
    | { type: 'attribute_of_self', attribute: string }
    | { type: 'outcome_amount', step: OutcomeStep } // how much an earlier step did: "that many cards"
    | { type: 'attribute_of_target', attribute: string, target: TargetAST };

/**
 * Target specification
 */
export type TargetAST =
    | { type: 'self' }
    | { type: 'chosen_card', filter?: any }
    | { type: 'chosen_character', filter?: any, count?: number, upTo?: boolean }
    | { type: 'chosen_characters', filter?: any, count?: number, upTo?: boolean } // APP-612 b23: N chosen characters (count threaded from the effect)
    | { type: 'card_put_under_this_turn' } // APP-612 b24: cards currently under the source host (Graveyard)
    | { type: 'card_from_hand', filter?: any } // APP-612 b25: marker — play effects self-select from hand
    | { type: 'chosen_opposing_character', filter?: any, count?: number, upTo?: boolean }
    // APP-612 chosen-variants, batch 3 (2026-08-14). own → your characters; other → excludes source.
    | { type: 'chosen_own_character', filter?: any, count?: number, upTo?: boolean }
    | { type: 'chosen_other_character', filter?: any, count?: number, upTo?: boolean }
    | { type: 'all_characters', filter?: any }
    | { type: 'all_opposing_characters' }
    | { type: 'player' }
    | { type: 'chosen_player', count?: 'any' }
    | { type: 'all_opponents' }
    | { type: 'chosen', filter?: any }
    | { type: 'self_and_chosen_other', filter?: any } // APP-612 b22: self + one chosen OTHER character of yours
    | { type: 'my_items', filter?: any }
    | { type: 'cards_in_hand' }
    | { type: 'cards_in_opponent_hand' }
    | { type: 'event_target' }
    | { type: 'chosen_character_at_self', filter?: any }  // APP-612 batch 5: chars at the source location
    | { type: 'chosen_character_at_location', filter?: any, count?: number, upTo?: boolean } // APP-612 b18: interactive pick among chars here
    | { type: 'each_player_chooses', filter?: { characters?: number, items?: number, locations?: number } } // APP-612 b19: each player's least-valuable card of each kind
    // APP-612 b20: opponent-forced-choice markers — the opponent_choice_action/opponents_choose_action
    // handlers pick + banish inline; these resolve to no cards.
    | { type: 'opponent_chosen', filter?: any, mine?: boolean, cardType?: string | string[] }
    | { type: 'opponent_chosen_character', count?: number }
    // APP-612 b21: opponent_choice_return (Daisy Duck) / global_banish_except_chosen (Cataclysmic
    // Cyclone) markers — handlers act inline; resolve to no cards.
    | { type: 'opponent_character' }
    | { type: 'each_opponent_chooses_one_card_to_keep' }
    | { type: 'opposing_character_lowest_cost' }
    | { type: 'chosen_character_item_or_location', filter?: any }
    | { type: 'chosen_item', filter?: any }
    | { type: 'chosen_opposing_item', filter?: any }
    | { type: 'chosen_item_or_location', filter?: any }
    | { type: 'chosen_opposing_location', filter?: any }
    | { type: 'card_in_discard', filter?: any, mockChoices?: string[] }
    | { type: 'chosen_card_in_discard', filter?: any }
    | { type: 'chosen_card_under', of?: 'self', filter?: any, count?: 'any', upTo?: boolean }
    // The controller's characters in play. `other_characters` always excludes the source
    // card; `your_characters` excludes it when the card text said "other" (filter.other).
    | { type: 'your_characters', filter?: any }
    | { type: 'other_characters', filter?: any }
    // The controlling player as an effect target ("⟳ — Draw a card"). Synonym of 'self'.
    | { type: 'self_player' }
    // The card that caused the trigger ("they" in "Whenever you play a character, they...").
    | { type: 'trigger_source' }
    // APP-612 aliases, each verified against every card that produces it.
    | { type: 'all', filter?: any }                 // "Ready all YOUR characters"
    | { type: 'my_characters', filter?: any }
    | { type: 'opposing_characters', filter?: any }
    | { type: 'opponents' }
    | { type: 'card_from_discard', filter?: any }
    | { type: 'trigger_target' }                    // the card the event acted ON
    // APP-612 trigger-context, batch 4 (2026-08-14)
    | { type: 'triggering_character' }              // the event subject (Te Kā: the exerted char)
    | { type: 'triggered_card' }                    // Yzma: the card banished in a challenge
    // The attacker in a challenge (eventContext.challenger).
    | { type: 'challenging_character' }
    // APP-612 group aliases, batch 1 (2026-08-14). Ownership rides in the type name or the
    // parsed mine/other flags; see _resolveTargetsInternal.
    | { type: 'all_friendly_locations', filter?: any }
    | { type: 'your_locations', filter?: any }
    | { type: 'all_locations', filter?: any, mine?: boolean }
    | { type: 'all_items', filter?: any, mine?: boolean }
    | { type: 'all_opposing_items', filter?: any }
    | { type: 'all_opponents_characters', filter?: any }
    | { type: 'all_my_characters', filter?: any, other?: boolean }
    | { type: 'all_other_characters', filter?: any }
    // APP-612 group aliases, batch 2 (2026-08-14)
    | { type: 'this_character' }
    | { type: 'other_locations', filter?: any, mine?: boolean }
    | { type: 'all_inkwell_cards', filter?: any, mine?: boolean }
    | { type: 'all_ink', filter?: any }
    // APP-612 location-relative, batch 5 (2026-08-14). Source is a location (…_here/_at_location/
    // _at_self) or a character at one (location_at_self).
    | { type: 'characters_here', filter?: any }
    | { type: 'characters_at_location', filter?: any }
    | { type: 'location_at_self' }
    // APP-612 cost-superlatives, batch 6 (2026-08-14)
    | { type: 'opposing_character', criteria?: string, filter?: any }
    | { type: 'highest_cost', scope?: string, cardType?: string, filter?: any }
    // APP-612 event-context / player, batch 7 (2026-08-14)
    | { type: 'challenging_player' }
    | { type: 'challenged_character' }
    | { type: 'opposing_players' }
    // APP-612 owner-of-chosen & revealed, batch 8 (2026-08-14). owner_of_chosen was already
    // declared below (declared-but-unimplemented); these three were not.
    | { type: 'target_owner' }
    | { type: 'controller_of_banished' }
    | { type: 'revealed_card' }
    // APP-612 batch 9 (2026-08-14)
    | { type: 'singing_characters' }
    | { type: 'players_with_most_cards' }
    // APP-612 batch 10 (2026-08-14)
    | { type: 'chosen_item_from_discard', count?: number, filter?: any }
    // APP-612 batch 11 (2026-08-14) — the characters the preceding effect just acted on
    | { type: 'affected_characters' }
    | { type: 'exerted_characters' }
    // APP-612 batch 12 (2026-08-14) — cards in a zone (filter.zone) matching filter
    | { type: 'all_cards', filter?: any }
    // APP-612 batch 13 (2026-08-15) — cost-modifier MARKER, not a resolvable card target.
    // Rides on a cost_reduction effect ("the next character you play this turn costs 1 less",
    // Lantern). The reduction is registered against the player in cost-family; resolving this
    // target yields no cards by design. filter.cardType names the affected card type.
    | { type: 'next_card_played', filter?: { cardType?: string } }
    // APP-612 batch 14 (2026-08-15) — static play-cost MARKER ("pay N less to play <cardType>",
    // Belle's House / Map of Treasure Planet). cardType names the affected type; consumed by
    // getModifiedCost, resolves to no cards by design.
    | { type: 'play', cardType?: string, count?: number, filter?: any }
    // APP-612 batch 15 (2026-08-15) — move-cost MARKERS (as TARGETs on a cost_reduction /
    // move_cost_modifier), consumed by getModifiedMoveCost; resolve to no cards by design.
    // `move_to_location` here names who a "pay N less to move" reduction helps (its inner target);
    // it is distinct from the move_to_location EFFECT declared above. `player_move_cost` is the
    // "your characters move here for free/less" marker (filter = the affected name/subtype).
    | { type: 'move_to_location', target?: TargetAST, filter?: any }
    | { type: 'player_move_cost', filter?: any, destination?: string }
    // APP-612 batch 17 (2026-08-17) — bare "a character (card)" target of play_from_discard
    // (Pride Lands) / play_for_free (Aladdin). Resolves to an interactive your-discard character
    // pick; play_for_free self-selects from hand and ignores it.
    | { type: 'character', filter?: any }
    // NOTE: `chosen_from_discard` was declared here twice as a TARGET type but had no branch
    // in `_resolveTargetsInternal` and no case in `getValidTargets` — so any card using it
    // resolved to nothing and its ability silently did nothing (Metamorphosis). Removed;
    // `chosen_card_in_discard` is the canonical name. (An EffectAST member of the same name
    // still exists further down — that one is a real, handled *effect*, not a target.)
    | { type: 'all_inkwell' }
    | { type: 'chosen_opponent' }
    | { type: 'count', what: string, filter?: any }
    | { type: 'variable', name: string } // For loop iteration
    | { type: 'each_opposing_character' }
    | { type: 'all_friendly_characters' }
    | { type: 'each_opponent' }
    | { type: 'opponents_with_more_lore' }
    | { type: 'opponent' }
    | { type: 'top_card_of_deck' }
    | { type: 'trigger_card' }
    | { type: 'chosen_location', filter?: any }
    | { type: 'chosen_character_or_location', filter?: any }
    | { type: 'chosen_permanent', filter?: any }
    | { type: 'all_players' }
    | { type: 'each_player' }
    | { type: 'all_opposing_cards', filter?: any }
    | { type: 'owner_of_chosen' }
    | { type: 'same_target' };

/**
 * Condition AST
 */
export type ConditionAST =
    | OutcomeCondition
    | { type: 'is_turn', turnCount: number, turnPlayerId: string }
    | { type: 'this_was_challenged' }
    | { type: 'this_challenged_a_damaged_character' }
    | { type: 'turn_player_hand_size', min?: number, max?: number }
    | { type: 'is_self', card?: any }
    | { type: 'is_self_or_has_subtype', subtype: string, card?: any }
    | { type: 'has_subtype', subtype: string }
    | { type: 'cost_less_than', amount: number }
    | { type: 'in_challenge' }
    | { type: 'has_cards_in_hand', amount: number, comparison: 'less_than' | 'greater_than' | 'equal' }
    | { type: 'ink_available', amount: number }
    | { type: 'card_put_under_this_turn' }
    | { type: 'has_character_in_play', subtype?: string }
    | { type: 'is_damaged', target?: 'self' | 'opponent' }
    | { type: 'check_revealed_card', filter: any }
    | { type: 'min_ink', amount: number }
    | { type: 'empty_hand' }
    | { type: 'control_character', name: string }
    | { type: 'self_status', status: string }
    | { type: 'self_stat_check', stat: string, operator: 'gte' | 'lte' | 'eq', value: number }
    | { type: 'at_location' }
    | { type: 'at_any_location' }
    | { type: 'deck_building' }
    | { type: 'count_check', amount: number, filter: any, operator?: 'gte' | 'lte' | 'eq' | 'gt' | 'lt' } | { type: 'opponent_lore_check', amount: number, operator: 'gte' | 'lte' | 'eq' }
    | { type: 'has_damaged_character_at_location' }
    | { type: 'status', status: string, target: string }
    | { type: 'my_turn' }
    | { type: 'self_exerted' }
    | { type: 'played_song_this_turn' }
    | { type: 'target_has_subtype', subtype: string }
    | { type: 'during_your_turn' }
    | { type: 'unless_presence', filter: any }
    | { type: 'unless_location' }
    | { type: 'while_here' }
    | { type: 'presence', filter: any }
    | { type: 'while_here_exerted', location?: string }
    | { type: 'event_occurred', event: string, turn?: string }
    | { type: 'ink_count', amount: number, comparison: string }
    | { type: 'min_other_characters', amount: number }
    | { type: 'hand_size', amount: number, comparison: string }
    | { type: 'relative_hand_size', comparison: string, opponent: string }
    | { type: 'has_card_under' }
    | { type: 'has_target' }
    | { type: 'has_no_damage', target?: 'self' };
/**
 * Effect AST - All possible effect types
 */
export type EffectAST =
    // Ability wrappers (contain nested effects)
    | { type: 'activated', effects?: EffectAST[], costs?: any[], rawText?: string }
    | { type: 'triggered', effects?: EffectAST[], trigger?: string, rawText?: string }
    | { type: 'static', effects?: EffectAST[], condition?: ConditionAST, rawText?: string }
    | { type: 'resolution', effects?: EffectAST[] }

    // Card draw
    | { type: 'draw', amount: number | Expression, optional?: boolean, target?: TargetAST }
    | { type: 'reveal_hand', target: TargetAST }
    | { type: 'discard_chosen', target: TargetAST, filter: any, chooser: 'self' | 'opponent' }
    | { type: 'draw_until', threshold: number, target?: TargetAST }

    // Damage & healing
    | { type: 'damage', target: TargetAST, amount: number | Expression }

    | { type: 'heal', target: TargetAST, amount: number | Expression }
    | { type: 'damage_from_trigger', target: TargetAST }

    // Card movement
    | { type: 'banish', target: TargetAST }
    | { type: 'return_to_hand', target: TargetAST, amount?: number }
    | { type: 'discard', amount: number, optional?: boolean, target?: TargetAST }
    | { type: 'put_from_discard', filter?: { cardType?: string }, destination: string, optional?: boolean }
    | { type: 'shuffle_into_deck', target: TargetAST }
    | { type: 'shuffle_self_into_deck' }

    // Stat modification
    | { type: 'modify_stats', target?: TargetAST, stat?: string, amount?: number, modifiers?: { [key: string]: number }, duration?: string, condition?: any, scaling?: any }

    // Keyword grants
    | { type: 'grant_keyword', target?: TargetAST, keyword: string, amount?: number, duration?: string, condition?: any }
    | { type: 'grant_ability', target: TargetAST, ability: string, duration?: string }

    // Lore
    | { type: 'gain_lore', amount: number | Expression }
    | { type: 'lose_lore', target: TargetAST, amount: number }

    // Batch 3: Complex trigger effects
    | { type: 'look_at_cards', amount: number, zone: string }
    | { type: 'look_and_rearrange', amount: number }
    | { type: 'scry', amount: number, mode?: string }
    | { type: 'exert_characters', amount: number, optional?: boolean }
    | { type: 'play_for_free', filter: any, optional?: boolean }
    | { type: 'play_card', target?: TargetAST, filter?: any, free?: boolean } // APP-612 b25: play a specific hand card (Hades)
    | { type: 'play_revealed_card_for_free', filter?: any, optional?: boolean, otherwise?: 'bottom' }
    | { type: 'reveal_top_card', amount?: number }
    | { type: 'shuffle_from_discard', optional?: boolean, target?: TargetAST }
    | { type: 'cost_reduction', amount: number, filter?: { cardType?: string }, duration?: string, condition?: any }
    | { type: 'ink_from_hand', optional?: boolean }
    | { type: 'discard_hand_draw', amount: number, target?: TargetAST }
    | { type: 'heal_and_draw', amount: number, target: TargetAST }

    | { type: 'reveal_top_deck_always', target?: TargetAST }

    // Batch 3 Aliases
    | { type: 'headless_horseman_combo' }
    | { type: 'remove_damage', target: TargetAST, amount: number | Expression }
    | { type: 'return_self' }

    // Batch 5 Search types
    | { type: 'reveal_top_deck', amount?: number }
    | { type: 'tutor_specific', filter: any }
    | { type: 'look_at_top_and_choose_placement', target: TargetAST }

    // Batch 7 Recursion types
    | { type: 'play_from_discard', target?: TargetAST, filter?: any, free?: boolean, costAdjust?: number } // Ensure play_from_discard has properties

    // Batch 4: Remaining trigger variations

    // Batch 4: Remaining trigger variations
    | { type: 'return_from_discard', filter?: { cardType?: string, name?: string }, optional?: boolean, target?: TargetAST, destination?: 'hand' | 'deck' | string }

    // Batch 8 Location types
    | { type: 'move_to_location', target: TargetAST, destination?: TargetAST | 'self', free?: boolean }
    | { type: 'move_characters', target: TargetAST, destination?: TargetAST | 'self' }
    | { type: 'free_move_to_location', target: TargetAST, destination?: TargetAST }
    | { type: 'opponent_discard', amount: number }
    | { type: 'discard_to_hand_size', limit?: number } // Hand size enforcement

    // Boost mechanic - Place cards under characters
    | { type: 'boost', cost: number } // Activated ability: pay ink to put top deck card under character
    | { type: 'put_card_under', source: 'top_of_deck' | 'self' | 'under_self' | 'discard', filter?: any, facedown?: boolean, target?: TargetAST, optional?: boolean }

    // Tier 1 critical effects
    | { type: 'exert_self' }
    | { type: 'ready_self' }
    | { type: 'put_on_top', target: TargetAST }
    | { type: 'put_on_bottom', target: TargetAST }
    | { type: 'create_token', tokenType?: string, amount?: number, strength?: number, willpower?: number, lore?: number }
    | { type: 'search_deck', filter?: any, amount?: number, destination?: string, shuffle?: boolean, reveal?: boolean }
    | { type: 'set_strength', target: TargetAST, value: number | Expression }
    | { type: 'set_willpower', target: TargetAST, value: number | Expression }
    | { type: 'add_counter', target: TargetAST, counterType?: string, amount?: number }
    | { type: 'choose_and_discard', amount?: number | 'any', asCost?: boolean, filter?: any, optional?: boolean }
    | { type: 'draw_and_discard_by_count', countSource?: { type: string, filter?: any }, optional?: boolean }

    // Tier 2: Simple State Effects
    | { type: 'prevent_next_damage', target: TargetAST, amount: number | 'all' }
    | { type: 'exert', target: TargetAST }
    | { type: 'cant_quest', target: TargetAST, duration?: string }
    | { type: 'cant_challenge', target: TargetAST, duration?: string }
    | { type: 'cant_ready', target: TargetAST, duration?: string }
    | { type: 'must_challenge', target: TargetAST, duration?: string }
    | { type: 'force_quest', target: TargetAST, duration?: string }
    | { type: 'unexertable', target: TargetAST, duration?: string }
    | { type: 'hexproof', target: TargetAST }
    | { type: 'lose_all_abilities', target: TargetAST }
    | { type: 'double_lore', target: TargetAST }
    | { type: 'copy_stats', target: TargetAST, source: TargetAST }
    | { type: 'set_cost', target: TargetAST, value: number }
    | { type: 'permanent_buff', target: TargetAST, strength?: number, willpower?: number }
    | { type: 'temporary_buff', target: TargetAST, strength?: number, willpower?: number, duration: string }
    | { type: 'restriction', restriction: string, target?: TargetAST, duration?: string, params?: any }

    // Tier 3: Complex Mechanics
    | { type: 'transform', target: TargetAST, cardType?: string, strength?: number, willpower?: number }
    | { type: 'create_copy', target: TargetAST }
    | { type: 'bounce_all', filter?: any }
    | { type: 'counter_ability', target: TargetAST }
    | { type: 'cascade', effects: EffectAST[] }
    | { type: 'flashback', target: TargetAST }
    | { type: 'gain_control', target: TargetAST, duration?: string }
    | { type: 'look_at_top', amount: number }
    | { type: 'mill_until', condition: any }
    | { type: 'play_additional_card', cardType?: string }
    | { type: 'sacrifice', target: TargetAST, amount?: number }
    | { type: 'ready_card', target: TargetAST }
    | { type: 'ward', target: TargetAST, amount?: number }

    // Choice-Based Effects (using choice system)
    | { type: 'choose_one', options: { label: string, effects: EffectAST[] }[] }
    | { type: 'choose_card_from_discard', filter?: any }
    | { type: 'choose_to_play_for_free', filter?: any }
    | { type: 'opponent_choose_and_discard', amount: number }
    | { type: 'look_and_choose', amount: number, chooseAmount: number }
    | { type: 'reveal_and_choose', amount: number }
    | { type: 'choose_target_effect', effects: EffectAST[] }
    | { type: 'modal_choice', choices: EffectAST[] }
    | { type: 'distribute_damage_choice', totalDamage: number, targets: TargetAST }
    | { type: 'choose_keyword_to_grant', target: TargetAST, keywords: string[] }
    | { type: 'optional_trigger', effect: EffectAST }
    | { type: 'choose_zone_target', zones: string[] }
    | { type: 'opponent_reveal_and_discard', filter?: any, target?: TargetAST, chooser?: string }
    | { type: 'opponent_reveal_top', target?: TargetAST, amount?: number }

    // Complex gameplay effects
    | { type: 'opponent_discard_choice', choices?: any[], amount?: number | Expression, target?: TargetAST }
    | { type: 'opponent_choice_banish', amount: number }
    | { type: 'opponent_discard_from_hand', amount?: number }
    | { type: 'opponent_loses_lore', amount: number }
    | { type: 'opponent_banish_character', target: TargetAST }
    | { type: 'pay_lore_to_prevent_banish', cost: number, target: TargetAST }
    | { type: 'opponent_reveals_hand_you_choose_discard' }
    | { type: 'opponent_pays_ink_or_discard', inkCost?: number, discardCost?: number }
    | { type: 'prevent_opponent_lore_gain', amount?: number }
    | { type: 'steal_lore_from_opponent', amount: number }
    | { type: 'force_opponent_to_choose', choiceType: string }
    | { type: 'opponent_return_to_hand', target: TargetAST }
    | { type: 'opponent_choice_action', action: string, target?: any }
    | { type: 'exert_all', filter?: { damaged?: boolean, opposing?: boolean } }
    | { type: 'reveal_and_conditional', filter?: any, destination?: string, optional?: boolean, condition?: any, effect?: EffectAST }
    | { type: 'prevent_damage', source: string }

    // Batch 6: Advanced trigger variations
    | { type: 'put_into_inkwell', target?: TargetAST, source?: string }
    | { type: 'prevent_ready', target: TargetAST, duration?: string }
    | { type: 'redirect_damage', target: TargetAST }
    | { type: 'can_challenge_ready' }
    | { type: 'move_damage', amount: number, from: TargetAST, to: TargetAST }
    | { type: 'prevent_damage_from_source', source: string }
    | { type: 'prevent_play', target?: TargetAST, filter?: any }
    | { type: 'inkwell_enters_exerted', target?: string }
    | { type: 'reveal_and_put_multiple', amount: number, filter?: any, destination?: string }
    | { type: 'name_and_reveal', effect?: EffectAST }
    | { type: 'move_cost_reduction', amount: number | 'free', target: TargetAST }
    | { type: 'challenge_banish_both' }
    | { type: 'challenge_banish_both_characters' }
    | { type: 'challenge_damage_all_damaged', damage?: number }
    | { type: 'damage_on_being_challenged', amount?: number, damage?: number, target?: string }
    | { type: 'return_character_banished_in_challenge', target?: TargetAST }
    | { type: 'while_challenging_debuff_challenger', amount: number, stat?: string }

    // Batch 10: Quest/Draw/Lore
    | { type: 'gain_lore_when_damaged', amount?: number }
    | { type: 'draw_when_damaged', amount?: number }
    | { type: 'draw_on_sing', amount?: number }
    | { type: 'prevent_lore_loss', target?: TargetAST, duration?: string }
    | { type: 'draw_equal_to_count', count: any }
    | { type: 'draw_equal_to_damage', target: TargetAST } // Dinner Bell
    | { type: 'draw_until_equal_hand_size', optional?: boolean } // as many cards as the opponent
    | { type: 'gain_lore_equal_to_cost' }
    | { type: 'double_lore_gain' }
    | { type: 'lore_cost_to_activate', cost: number }
    | { type: 'quest_debuff_chosen', target: TargetAST, amount: number, stat: 'strength' | 'willpower' | string }
    | { type: 'quest_gain_equal_cost_ink' }
    | { type: 'quest_gain_ink_equal_cost' }
    | { type: 'quest_play_ally_free', filter?: any }
    | { type: 'quest_play_item_free', filter?: any }

    // Batch 11: Advanced Card Manipulation
    | { type: 'look_and_distribute', amount: number, destination?: 'top' | 'bottom', distribution?: any }
    | { type: 'play_with_top_card_revealed' }
    | { type: 'reveal_hand_opponent_choice_discard', amount?: number }
    | { type: 'play_reveal_opponent_hand_choice_discard', filter?: any }

    // Batch 12: Static Abilities & Conditional Buffs
    | { type: 'conditional_buff_subtype_in_play', subtype: string, strength?: number, willpower?: number, stat?: string, amount?: number, count?: number }
    | { type: 'conditional_multi_buff_subtype_count', subtype: string, strengthPerCount?: number, willpowerPerCount?: number, stats?: any[], minCount?: number }
    | { type: 'conditional_stat_buff_while_item_in_discard', strength?: number, willpower?: number, stat?: string, amount?: number }
    | { type: 'conditional_gain_keyword_while_damaged', keyword: string }
    | { type: 'conditional_resist_no_damage', resistAmount?: number }
    | { type: 'stat_buff_per_damage', strengthPerDamage?: number, willpowerPerDamage?: number, stat?: string, scaling?: any }
    | { type: 'while_exerted_buff_others', target?: TargetAST, strength?: number, willpower?: number, stat?: string, amount?: number, filter?: any }
    | { type: 'singing_power_buff', amount: number, target?: TargetAST }

    // Batch 13: Inkwell & Special Mechanics
    | { type: 'all_inkwell' }
    | { type: 'hand_to_inkwell_all', target?: TargetAST, facedown?: boolean, exerted?: boolean }
    | { type: 'inkwell_trigger_debuff', target?: TargetAST, amount: number, stat: 'strength' | 'willpower' | string }
    | { type: 'grant_inkable', target: TargetAST }
    | { type: 'add_name', name?: string, names?: string[] }
    | { type: 'add_name_for_shift', name: string }

    // Batch 14: Prevention & Restriction Effects
    | { type: 'prevent_ability_use', target?: TargetAST, abilityType?: string }
    | { type: 'prevent_discard', target?: TargetAST, source?: string, duration?: string }
    | { type: 'prevent_discard_effects' }
    | { type: 'prevent_lore_at_location', location?: string }
    | { type: 'prevent_selection', target: TargetAST, source?: string }
    | { type: 'play_trigger_draw_opponent', amount?: number }
    | { type: 'play_trigger_opponent_draws', amount?: number }
    | { type: 'play_action_trigger_buff', target: TargetAST, strength?: number, willpower?: number, stat?: string, amount?: number }

    // Batch 15: Advanced Opponent Interactions
    | { type: 'opponent_choice_damage', amount: number, filter?: any }
    | { type: 'opponent_choice_return_to_hand', filter?: any, target?: TargetAST }
    | { type: 'opponent_discard_excess_hand', maxHandSize?: number, limit?: number }
    | { type: 'opponent_pay_to_banish_self', cost: number | { type: 'lore', amount: number } }
    | { type: 'opponent_play_return_self', filter?: any }
    | { type: 'opponent_together_choice_banish', amount: number, target?: TargetAST }
    | { type: 'opponent_reveal_conditional_hand_bottom', condition?: any, filter?: any, target?: TargetAST }

    // Batch 16: Utility & Miscellaneous Effects
    | { type: 'cards_in_hand' }
    | { type: 'cards_in_opponent_hand' }
    | { type: 'attribute_of_target', target: TargetAST, attribute: string }
    | { type: 'deck_copy_limit', cardName: string, limit: number }
    | { type: 'deck_limit_increase', amount: number, cardName?: string }
    | { type: 'deck_limit_override', cardName: string, limit?: number }
    | { type: 'ink', amount: number }
    | { type: 'lore', amount: number }
    | { type: 'self_status', status: string, value: any }
    | { type: 'grant_activated_ability', target: TargetAST, ability?: any, cost?: any, effect?: EffectAST, duration?: string }
    | { type: 'choice', options?: any[], choices?: EffectAST[] }
    | { type: 'event_target' }

    // Batch 17: Final Consolidation - Specialized Effects (100% Coverage)
    // Return Mechanics
    | { type: 'return_damaged_character_to_hand', target?: TargetAST }
    | { type: 'return_multiple_items', amount: number }
    | { type: 'return_to_hand_on_banish', target?: TargetAST }
    | { type: 'return_triggered_card_from_discard' }
    | { type: 'activated_return_subtype_from_discard', subtype: string, cost?: any }
    | { type: 'item_banish_return_item', filter?: any }
    | { type: 'one_to_hand_rest_bottom', amount: number }
    | { type: 'mill_to_inkwell', amount: number, facedown?: boolean, exerted?: boolean, target?: TargetAST }
    // Reveal & Play Mechanics
    | { type: 'reveal_top_and_play_if_name', cardName?: string, name?: string }
    | { type: 'reveal_top_multi_name_conditional', names: string[], destination?: string }
    | { type: 'recursive_reveal_conditional', condition?: any, filter?: any, successEffect?: EffectAST, failEffect?: EffectAST }
    | { type: 'reveal_opponent_hand_on_sing', target?: TargetAST }
    | { type: 'look_at_hand', target: TargetAST }
    // Conditional Play
    | { type: 'play_from_hand', filter?: any, free?: boolean }
    | { type: 'conditional_play_for_free', condition: any, filter?: any }
    | { type: 'play_named_card_free', cardName: string, filter?: any }
    | { type: 'play_same_name_as_banished', free?: boolean }
    | { type: 'pay_to_resolve', cost: number | { type: 'discard_hand' } | { type: 'ink' | 'discard' | 'lore' | 'banish_self' | 'mill', amount: number }, effect?: EffectAST }
    // Challenge & Lore
    | { type: 'challenge_trigger_buff_others', target?: TargetAST, strength?: number, willpower?: number, stat?: string, amount?: number, duration?: string }
    | { type: 'gain_lore_on_character_play', amount: number, filter?: any }
    | { type: 'lose_lore_equal_to_stat', stat: string, target?: TargetAST, sourceTarget?: TargetAST, duration?: string }
    // Edge Cases
    | { type: 'change_win_condition', newCondition?: any, loreRequired?: number }
    | { type: 'chosen_character_at_self' }
    | { type: 'chosen_from_discard', filter?: any }
    | { type: 'opposing_character_lowest_cost' }
    | { type: 'self_and_chosen_other', target: TargetAST }
    | { type: 'self_damage_cost_for_effect', damageAmount?: number, effect: EffectAST, damage?: number }
    | { type: 'card_put_under_this_turn' }
    | { type: 'opponent_choice_discard', target: TargetAST }
    | { type: 'conditional_action', base_action: EffectAST, condition: ConditionAST, replacement_action: EffectAST }
    | { type: 'additional_ink' }
    | { type: 'ready', target: TargetAST }
    | { type: 'lore_loss', amount: number, target: TargetAST }
    | { type: 'enters_with_damage', amount: number }
    | { type: 'look_and_move', amount: number, filter?: any, destination: 'hand' | 'top' | 'bottom', restDestination?: 'top' | 'bottom' | 'deck', moveAmount?: number, optional?: boolean }
    | { type: 'look_and_play', amount: number, cardTypes?: string[], filter?: any }
    | { type: 'opponent_choice', target: TargetAST, action: EffectAST }
    | { type: 'look_at_top_deck', amount: number, destination?: string }
    | { type: 'reveal_and_draw', amount: number, filter: any, destination: 'hand' | 'top' | 'bottom' }
    | { type: 'modify_stats_by_count', stat: string, amountMultiplier: number, countTarget: TargetAST, target: TargetAST, duration?: string }
    | { type: 'each_player_chooses_action', action: EffectAST }
    | { type: 'look_and_move_to_top_or_bottom', amount: number, source?: string, target?: TargetAST }
    | { type: 'prevent_damage_removal', target: TargetAST }
    | { type: 'damage_reflection', target: TargetAST }
    | { type: 'mill', amount: number, target: TargetAST }
    | { type: 'ready_after_challenge', target: TargetAST }
    | { type: 'exert_and_damage_to_move', damage: number, free?: boolean }
    | { type: 'singing_cost_modifier', target: TargetAST, amount: number, duration?: string }
    | { type: 'damage_equal_to_count', target: TargetAST, countFilter: any }
    | { type: 'remove_all_damage', target: TargetAST }
    | { type: 'return_multiple_with_cost_filter', amount: number, filter: any, maxCost: number }
    | { type: 'vanish' }

    | { type: 'discard_hand', target?: TargetAST }
    | { type: 'discard_random', amount: number, target?: TargetAST }
    | { type: 'damage_on_any_play' }
    | { type: 'challenge_ready_damaged' }
    | { type: 'damage_on_character_play' }
    | { type: 'exert_to_deal_damage', damage: number, target: TargetAST }
    | { type: 'location_damage_all_characters', damage: number }
    | { type: 'ready_inkwell', amount: number, target?: TargetAST }
    | { type: 'exert_inkwell', amount: number, target?: TargetAST }
    | { type: 'ability_cost_reduction', abilityName: string, amount: 'free' | number }
    | { type: 'prevent_damage_high_strength', minStrength: number }
    | { type: 'increase_play_cost', amount: number, filter: any }
    | { type: 'opponent_play_reveal_and_discard' }
    | { type: 'multi_target_damage', targets: TargetAST[], damage: number }
    | { type: 'exert_banish_damaged' }
    | { type: 'shift_cost_reduction_subtype', amount: number, subtype: string }
    | { type: 'exert_banish_chosen_damaged' }
    | { type: 'reduce_shift_cost_subtype', amount: number, subtype: string }
    | { type: 'deal_damage_each_exerted', damage: number }
    | { type: 'play_trigger_damage_self', damage: number }

    // Batch 7: Complex "When You Play"

    | { type: 'play_from_inkwell', filter?: any, free?: boolean }
    | { type: 'move_hand_to_bottom_deck' }
    | { type: 'balance_hand', amount: number }
    | { type: 'move_to_top_or_bottom', target: TargetAST, destination: 'top' | 'bottom' }

    // Control flow
    | { type: 'sequence', effects: EffectAST[] }
    | { type: 'conditional', condition: ConditionAST, effect: EffectAST, else?: EffectAST }

    // Acting on what an earlier step of the same ability did (conditions/outcome.ts)
    | { type: 'look_at_top_card' }
    | { type: 'play_from_under_card', filter?: any }
    | { type: 'play_that_card', step: OutcomeStep, optional?: boolean, exerted?: boolean }
    | { type: 'put_that_card', step: OutcomeStep, destination: 'hand' | 'bottom', optional?: boolean }
    | { type: 'repeat_while', condition: OutcomeCondition, effect: EffectAST } // "… and repeat this effect"
    | { type: 'for_owner_of', step: OutcomeStep, effect: EffectAST }
    | { type: 'opponent_does', effect: EffectAST }
    | { type: 'cost_to_effect', cost: { type: 'exert_trigger_card' }, effect: EffectAST }
    | { type: 'grant_triggered_ability', target: TargetAST, ability?: any, abilityText?: string, duration?: string }
    | { type: 'put_damage_counter', amount: number, target: TargetAST, optional?: boolean }
    | { type: 'remove_keyword', keyword: string, target: TargetAST, duration?: string }
    | { type: 'opponent_discard_to_deck_bottom', amount: number }
    | { type: 'discard_to_deck_bottom', filter?: any, amount?: number }
    | { type: 'choose_target', target: TargetAST }
    | { type: 'for_each', variable: string, source?: TargetAST, in?: TargetAST, effect: EffectAST }
    | { type: 'area_effect', target: TargetAST }
    | { type: 'put_top_card_under', target: TargetAST }
    | { type: 'modal', options: { description?: string, effects: EffectAST[] }[] }
    | { type: 'exert_ally_for_damage', target: TargetAST }

    // Metadata effects (not executable, just informational)
    | { type: 'alternate_sing_cost', cost?: any }
    | { type: 'sing_cost', minCost?: number }
    | { type: 'cost_reduction_per_character', reductionPerCharacter: number, filter?: any, appliesTo?: string }
    | { type: 'keyword', keyword: string, keywordValue?: string, keywordValueNumber?: number };
