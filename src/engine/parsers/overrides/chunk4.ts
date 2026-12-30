import { GameEvent } from '../../abilities/events';
import { AbilityDefinition } from '../../abilities/types';

export const chunk4Overrides: Record<string, any[]> = {
  "One and Only": [
    {
      type: "resolution" as any,
      effects: [
        {
          type: "banish_same_name_as_chosen",
          target: { type: "chosen_character" },
          excludeChosen: true
        } as any
      ]
    }
  ],
  "Narrow Escape": [
    {
      type: "resolution" as any,
      effects: [
        {
          type: "return_to_hand",
          target: {
            type: "chosen_character_item_or_location",
            filter: { maxCost: 2 },
            count: 2,
            upTo: true
          } as any
        }
      ]
    }
  ],
  "Broken Pod": [
    {
      type: "activated",
      abilityName: "RENEWAL PROCESS",
      cost: { exert: true, ink: 1 },
      effects: [
        {
          type: "put_on_bottom",
          target: {
            type: "chosen_card_in_discard",
            filter: { player: "chosen" }
          }
        }
      ]
    }
  ],
  "Magical Hunny Staff": [
    {
      type: "activated",
      abilityName: "GIFT OF THE HIVE",
      cost: { ink: 1 },
      effects: [
        {
          type: "add_subtype",
          subtype: "Hunny",
          target: { type: "chosen_character", filter: { owner: "self" } },
          duration: "next_turn_start"
        } as any
      ]
    },
    {
      type: "activated",
      abilityName: "SPELL OF SWIFTNESS",
      cost: { exert: true, ink: 2 },
      effects: [
        {
          type: "grant_keyword",
          keyword: "Evasive",
          target: {
            type: "chosen_character",
            filter: { owner: "self", subtype: "Hunny" }
          },
          duration: "next_turn_start"
        }
      ]
    }
  ],
  "Ellie Fredricksen - Loving Wife": [
    {
      type: "triggered",
      abilityName: "ADVENTUROUS HEART",
      event: GameEvent.CARD_PLAYED,
      triggerFilter: { cardType: "location", owner: "self" },
      effects: [
        {
          type: "gain_lore",
          amount: 1
        }
      ]
    }
  ],
  "Buzz Lightyear - Grounded": [
    {
      type: "static",
      abilityName: "NOT A FLYING TOY",
      effects: [
        {
          type: "restriction",
          restriction: "cant_gain_keyword",
          params: { keyword: "Evasive" },
          target: { type: "self" }
        } as any
      ]
    }
  ],
  "Russell - Junior Wilderness Explorer": [
    {
      type: "triggered",
      abilityName: "ASSISTING THE ELDERLY BADGE",
      event: GameEvent.CARD_QUESTED,
      optional: true,
      effects: [
        {
          type: "move_to_location",
          target: {
            type: "self_and_chosen_other",
            filter: { owner: "self", cardType: "character" }
          },
          destination: { type: "chosen_location" } as any,
          free: true
        } as any
      ]
    }
  ],
  "Kevin - Flightless Bird": [
    {
      type: "triggered",
      abilityName: "BACK TO THE NEST",
      event: GameEvent.CARD_QUESTED,
      effects: [
        {
          type: "put_on_top",
          target: { type: "self" }
        } as any
      ]
    }
  ],
  "Peter Pan - Created by the Vine": [
    {
      type: "triggered",
      abilityName: "CLEVER TRICK",
      event: GameEvent.CARD_CHALLENGES,
      triggerFilter: { targetFilter: { owner: "self", subtype: "Floodborn" } },
      effects: [
        {
          type: "opponent_choose_and_discard",
          amount: 1
        } as any
      ]
    }
  ],
  "Mother Gothel - Evil as Ever": [
    {
      type: "triggered",
      abilityName: "MUMMY'S BACK",
      event: GameEvent.CARD_DISCARDED,
      eventConditions: [{ type: "during_your_turn" } as any, { type: "is_self" }],
      optional: true,
      effects: [
        {
          type: "play_from_discard",
          target: { type: "self" },
          free: false
        }
      ]
    }
  ],
  "Rapunzel - Escaping the Tower": [
    {
      type: "activated",
      abilityName: "THE CALL OF ADVENTURE",
      cost: { discard: 1 },
      effects: [
        {
          type: "modify_stats",
          target: { type: "self" },
          modifiers: { lore: 1 },
          duration: "next_turn_start"
        } as any,
        {
          type: "grant_keyword",
          target: { type: "self" },
          keyword: "Evasive",
          duration: "next_turn_start"
        }
      ]
    }
  ],
  "My Adventure Book": [
    {
      type: "activated",
      abilityName: "NEW MEMORIES",
      cost: { exert: true, ink: 1 },
      effects: [
        { type: "reveal_top_card", amount: 1 },
        {
          type: "conditional",
          condition: {
            type: "check_revealed_card",
            filter: {
              or: [
                { notCardType: "character" },
                { name: "Kevin" }
              ]
            }
          },
          effect: {
            type: "return_to_hand",
            target: { type: "top_card_of_deck" }
          },
          else: {
            type: "put_on_bottom",
            target: { type: "top_card_of_deck" }
          }
        } as any
      ]
    }
  ],
  "Paradise Falls - Exotic Destination": [
    {
      type: "static",
      abilityName: "QUITE A SIGHT",
      condition: { type: "has_character_here" },
      effects: [
        {
          type: "modify_stats",
          target: { type: "self" },
          modifiers: { lore: 3 }
        } as any
      ]
    }
  ],
  "Carl Fredricksen - On the Move": [
    {
      type: "triggered",
      abilityName: "MOVING PARTNER",
      event: GameEvent.CARD_PLAYED,
      triggerFilter: { cardType: "location", owner: "self" },
      optional: true,
      effects: [
        {
          type: "move_to_location",
          target: {
            type: "self_and_chosen_other",
            filter: { owner: "self", cardType: "character" }
          },
          destination: { type: "event_target" } as any,
          free: true
        } as any
      ]
    },
    {
      type: "triggered",
      abilityName: "ADVENTURE AWAITS",
      event: GameEvent.CARD_QUESTED,
      eventConditions: [{ type: "at_any_location" } as any],
      effects: [
        {
          type: "draw",
          amount: {
            type: "attribute_of_target",
            attribute: "lore",
            target: { type: "location_at_self" } as any
          }
        }
      ]
    }
  ],
  "Colonel Hathi - On the March": [
    {
      type: "triggered",
      abilityName: "HUP, TWO, THREE, FOUR",
      event: GameEvent.CARD_QUESTED,
      optional: true,
      effects: [
        {
          type: "move_to_location",
          target: { type: "self" },
          destination: { type: "chosen_location", filter: { owner: "self" } } as any,
          free: true
        } as any
      ]
    }
  ],
  "Belle - Always Reading": [
    {
      type: "static",
      abilityName: "DREAMING OF MORE",
      effects: [
        {
          type: "cost_reduction",
          amount: 1,
          filter: { shiftOnSelf: true } as any,
          target: { type: "self" } as any
        }
      ]
    }
  ],
  "Maid Marian - Created by the Vine": [
    {
      type: "triggered",
      abilityName: "INKFLOW",
      event: GameEvent.CARD_BANISHED,
      triggerFilter: { owner: "self", subtype: "Floodborn", cardType: "character" },
      optional: true,
      effects: [
        {
          type: "put_into_inkwell",
          target: { type: "top_card_of_deck" },
          facedown: true,
          exerted: true
        }
      ]
    }
  ],
  "Eeyore - Hunny Scholar": [
    {
      type: "triggered",
      abilityName: "HUNNY TACTICS",
      event: GameEvent.CARD_QUESTED,
      effects: [
        {
          type: "modify_stats",
          target: {
            type: "chosen_character",
            filter: { owner: "self", subtype: "Hunny" }
          },
          modifiers: { lore: 1 },
          duration: "next_turn_start"
        } as any,
        {
          type: "grant_keyword",
          target: {
            type: "same_target"
          },
          keyword: "Ward",
          duration: "next_turn_start"
        }
      ]
    }
  ],
  "Big Book of Hunny": [
    {
      type: "activated",
      abilityName: "INVOKE HUNNY",
      cost: { exert: true, ink: 2 },
      effects: [
        { type: "reveal_top_card", amount: 1 },
        {
          type: "conditional",
          condition: {
            type: "check_revealed_card",
            filter: { subtype: "Hunny" }
          },
          effect: {
            type: "return_to_hand",
            target: { type: "top_card_of_deck" }
          },
          else: {
            type: "put_on_bottom",
            target: { type: "top_card_of_deck" }
          }
        } as any
      ]
    }
  ]
};
