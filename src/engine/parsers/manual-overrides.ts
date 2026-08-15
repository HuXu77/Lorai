import { GameEvent } from '../abilities/events';
import { chunk1Overrides } from './overrides/chunk1';
import { chunk2Overrides } from './overrides/chunk2';
import { chunk3Overrides } from './overrides/chunk3';
import { chunk4Overrides } from './overrides/chunk4';

/**
 * A dictionary mapping specific card fullNames to their manually constructed
 * AbilityDefinitions. This allows us to bypass the standard text parsing engine 
 * for highly complex or uniquely worded cards while reusing the exact same 
 * execution paths in the engine.
 */
export const ManualOverrides: Record<string, any[]> = {
    // -------------------------------------------------------------------------
    // BATCH 1: Standard Effects (Existing AST compatibility)
    // -------------------------------------------------------------------------
    "Mulan - Created by the Vine": [{
        type: "triggered",
        abilityName: "DEMOLISH",
        event: GameEvent.CARD_PLAYED,
        condition: { type: "is_self_or_has_subtype", subtype: "Floodborn" },
        effects: [{ type: "banish", target: { type: "chosen_item" } }]
    }],
    "Raging Storm": [{
        type: "activated",
        effects: [{ type: "banish", target: { type: "all_characters" } }]
    }],
    "Cower Before Me!": [{
        type: "activated",
        effects: [{ type: "cant_challenge", target: { type: "chosen_opposing_character", count: 2, upTo: true }, duration: "until_next_turn_start" }]
    }],
    "The Claw": [{
        type: "activated",
        abilityName: "THE CLAW CHOOSES",
        cost: { exert: true, ink: 2, banish: true },
        effects: [{ type: "return_to_hand", target: { type: "chosen_opposing_character" } }]
    }],
    "Metamorphosis": [{
        type: "activated",
        effects: [{ type: "play_from_discard", target: { type: "chosen_card_in_discard", filter: { cardType: "character" } }, free: true }]
    }],

    // APP-701 (inert songs): "Search your deck for a location card, reveal that card to all
    // players, and put it into your hand. Then, shuffle your deck." Only the sing clause parsed
    // before; the real effect maps directly onto search_deck (filter location → hand → shuffle).
    "The Islands I Pulled from the Sea": [{
        type: "activated",
        abilityName: "The Islands I Pulled from the Sea",
        effects: [{ type: "search_deck", filter: { cardType: "location" }, amount: 1, destination: "hand", shuffle: true }]
    }],

    // APP-701 (inert songs): "Shuffle chosen card from your discard into your deck. Reveal the
    // top card of your deck. If it has the same name as the chosen card, you may play the revealed
    // card for free. Otherwise, put it into your hand." Bespoke — the name linkage between the
    // chosen discard card and the revealed card can't be composed from existing effects.
    "We Know the Way": [{
        type: "activated",
        abilityName: "We Know the Way",
        effects: [{ type: "we_know_the_way" }]
    }],

    // -------------------------------------------------------------------------
    // BATCH 2: Custom Effects (Requires AST/Engine additions)
    // -------------------------------------------------------------------------
    "Power Surge": [{
        type: "activated",
        effects: [{ type: "mill_to_inkwell", amount: 2, facedown: true, exerted: true, target: { type: "all_players" } }]
    }],
    "Roz - Always Watching": [{
        type: "static",
        effects: [{ type: "reveal_top_deck_always", target: { type: "all_opponents" } }]
    }],

    ...chunk1Overrides,
    ...chunk2Overrides,
    ...chunk3Overrides,
    ...chunk4Overrides
};
