/**
 * The canonical list of target types `EffectExecutor._resolveTargetsInternal` can resolve.
 *
 * WHY THIS EXISTS
 * ---------------
 * That switch used to end in `default: return []`. An ability whose target type had no case
 * resolved to zero targets and then did nothing — successfully, as far as every log, test and
 * coverage metric was concerned. 264 card-instances across 70 target types were failing that
 * way, including a target type (`chosen_from_discard`) that IS declared in `effect-ast.ts`,
 * and one (`chosen_character `) that was broken solely by a stray space in a template literal.
 *
 * A silent no-op is the worst possible failure mode here: the card looks implemented, the
 * test passes, and the bug is only visible to a player wondering why nothing happened.
 *
 * RULES
 * -----
 * 1. Adding a `case` to that switch means adding the type here, and vice versa.
 *    `target-resolution-guard.test.ts` fails if the two drift apart.
 * 2. Anything not in this set is reported loudly (see `reportUnresolvableTarget`) and
 *    recorded against the ratchet in that same guard test. A NEW unimplemented type is a
 *    hard test failure — it can never again slip in unnoticed.
 */
export const IMPLEMENTED_TARGET_TYPES: ReadonlySet<string> = new Set([
    // resolved by resolveTargets() before the internal switch is reached
    'same_target',

    // single chosen permanents
    'chosen',
    'chosen_card',
    'chosen_character',
    'chosen_character_item_or_location',
    'chosen_character_or_location',
    'chosen_item',
    'chosen_item_or_location',
    'chosen_location',
    'chosen_permanent',
    'chosen_opposing_character',
    'chosen_opposing_item',
    'chosen_opposing_location',
    'chosen_player',
    // APP-612 chosen-variants, batch 3 (2026-08-14)
    'chosen_own_character',
    'chosen_other_character',

    // groups
    'all_characters',
    'all_friendly_characters',
    'your_characters',
    'other_characters',
    'all',
    'my_characters',
    'opposing_characters',
    'all_opposing_cards',
    'all_opposing_characters',
    'each_opposing_character',
    'my_items',
    // APP-612 group aliases, batch 1 (2026-08-14)
    'all_friendly_locations',
    'your_locations',
    'all_locations',
    'all_items',
    'all_opposing_items',
    'all_opponents_characters',
    'all_my_characters',
    'all_other_characters',
    // APP-612 group aliases, batch 2 (2026-08-14)
    'this_character',
    'other_locations',
    'all_inkwell_cards',
    'all_ink',
    // APP-612 location-relative, batch 5 (2026-08-14)
    'characters_here',
    'characters_at_location',
    'chosen_character_at_self',
    'location_at_self',
    // APP-612 cost-superlatives, batch 6 (2026-08-14)
    'opposing_character',
    'highest_cost',
    // APP-612 event-context / player, batch 7 (2026-08-14)
    'challenging_player',
    'challenged_character',
    'opposing_players',
    // APP-612 owner-of-chosen & revealed, batch 8 (2026-08-14)
    'owner_of_chosen',
    'target_owner',
    'controller_of_banished',
    'revealed_card',
    // APP-612 batch 9 (2026-08-14)
    'singing_characters',
    'players_with_most_cards',
    // APP-612 batch 10 (2026-08-14)
    'chosen_item_from_discard',
    // APP-612 batch 11 (2026-08-14) — the characters the preceding effect just acted on
    'affected_characters',
    'exerted_characters',
    // APP-612 batch 12 (2026-08-14)
    'all_cards',
    // APP-612 batch 13 (2026-08-15) — cost-modifier marker (next-card-played reduction);
    // resolves to no cards by design, the reduction is registered in cost-family.
    'next_card_played',
    // APP-612 batch 14 (2026-08-15) — static play-cost marker ("pay N less to play <cardType>");
    // consumed by getModifiedCost, resolves to no cards by design.
    'play',
    // APP-612 batch 15 (2026-08-15) — move-cost markers, consumed by getModifiedMoveCost;
    // resolve to no cards by design. move_to_location = cost_reduction target (Map, Raksha);
    // player_move_cost = "your characters move here for free/less" (Sorcerer's Tower, Jolly Roger…).
    'move_to_location',
    'player_move_cost',
    // APP-612 batch 17 (2026-08-17) — bare `character`: interactive pick from your discard for
    // play_from_discard (Pride Lands). play_for_free (Aladdin) self-selects and ignores this.
    'character',
    // APP-612 batch 18 (2026-08-17) — "chosen character here" (Training Grounds): interactive pick
    // among the characters at the source location.
    'chosen_character_at_location',
    // APP-612 batch 19 (2026-08-17) — "each Illumineer banishes one of their characters/items/
    // locations" (Metal Scorpion): resolves to each player's least-valuable card of each kind.
    'each_player_chooses',
    // APP-612 batch 20 (2026-08-17) — opponent-forced-choice markers (Tamatoa, Fortunate Hit,
    // Disastrous Sandstorm, Be King). The opponent_choice_action / opponents_choose_action handlers
    // pick + banish inline; these resolve to no cards by design.
    'opponent_chosen',
    'opponent_chosen_character',
    // APP-612 batch 21 (2026-08-17) — more opponent-forced-choice markers: opponent_choice_return
    // (Daisy Duck returns one of their characters) and global_banish_except_chosen (Cataclysmic
    // Cyclone: each opponent keeps one, loses the rest). Handlers act inline; resolve to no cards.
    'opponent_character',
    'each_opponent_chooses_one_card_to_keep',
    // APP-612 batch 22 (2026-08-17) — "this character and one of your other characters" (Tuk Tuk,
    // Russell, Carl): the source plus one chosen OTHER character of yours.
    'self_and_chosen_other',
    // APP-612 batch 23 (2026-08-17) — "N chosen characters" (Gumbo Pot heals 2, Voyage moves 2):
    // plural chosen_character; count threaded from the effect (heal.count / move.amount).
    'chosen_characters',
    // APP-612 batch 24 (2026-08-17) — "all cards from under this location" (Graveyard of Christmas
    // Future). NOT turn-scoped despite the name; resolves to the cards currently under the source.
    'card_put_under_this_turn',
    'chosen_card_under',
    // APP-612 batch 25 (2026-08-17) — marker for the play effects that self-select from hand:
    // play_for_free (Just in Time, Bad-Anon) and play_card (Hades). Resolves to no cards by design.
    'card_from_hand',

    // players
    'all_opponents',
    'opponents',
    'all_players',
    'chosen_opponent',
    'each_opponent',
    'opponents_with_more_lore',
    'each_player',
    'opponent',
    'player',

    // zones and context
    'card_in_discard',
    'chosen_card_in_discard',
    'self',
    'self_player',
    'top_card_of_deck',
    'trigger_card',
    'trigger_source',
    'trigger_target',
    'event_target',
    // APP-612 trigger-context, batch 4 (2026-08-14)
    'triggering_character',
    'triggered_card',
    'cards_in_hand',
    'card_from_discard',
    'challenging_character',

    // numeric / comparison operands used in target position
    'count',
    'variable',
]);

/** True when `_resolveTargetsInternal` has a real branch for this target type. */
export function isTargetTypeImplemented(type: string | undefined): boolean {
    return !!type && IMPLEMENTED_TARGET_TYPES.has(type);
}
