import { GameEvent } from '../../abilities/events';
import { AbilityDefinition } from '../../abilities/types';

export const chunk2Overrides: Record<string, any[]> = {
  // 1. Visiting Christmas Past
  "Visiting Christmas Past": [
    {
      type: "resolution",
      effects: [
        {
          type: "put_cards_under_to_inkwell",
          source: "under_characters_and_locations",
          amount: "any",
          destination: "inkwell",
          facedown: true,
          exerted: true,
          target: { type: "player" }
        } as any
      ]
    }
  ],

  // 2. Launchpad - Hideout Defender
  "Launchpad - Hideout Defender": [
    {
      type: "static",
      abilityName: "STAND GUARD",
      effects: [
        {
          type: "grant_keyword",
          keyword: "Resist",
          amount: 1,
          target: { type: "all_friendly_locations" } as any
        }
      ]
    }
  ],

  // 3. Angela - Night Warrior
  "Angela - Night Warrior": [
    {
      type: "triggered",
      abilityName: "SHADOW POWER",
      event: GameEvent.CARD_PLAYED,
      optional: true,
      effects: [
        {
          type: "grant_keyword",
          keyword: "Challenger",
          amount: 2,
          duration: "next_turn_start",
          target: { type: "chosen_character" }
        },
        {
          type: "grant_keyword",
          keyword: "Resist",
          amount: 2,
          duration: "next_turn_start",
          target: { type: "chosen_character" }
        }
      ]
    },
    {
      type: "static",
      abilityName: "ETERNAL NIGHT",
      effects: [
        {
          type: "lose_ability",
          abilityName: "Stone by Day",
          target: { type: "all_friendly_characters", filter: { subtype: "Gargoyle" } }
        } as any
      ]
    }
  ],

  // 4. Lilo - Bundled Up
  "Lilo - Bundled Up": [
    {
      type: "triggered",
      abilityName: "EXTRA LAYERS",
      event: GameEvent.CARD_DAMAGED,
      eventConditions: [
        { type: "during_opponent_turn_first_time" } as any
      ],
      effects: [
        {
          type: "prevent_next_damage",
          target: { type: "self" },
          amount: "all"
        } as any
      ]
    }
  ],

  // 5. Monterey Jack - Watchful Ranger
  "Monterey Jack - Watchful Ranger": [
    {
      type: "triggered",
      abilityName: "BIRD'S-EYE VIEW",
      event: GameEvent.CARD_PLAYED,
      optional: true,
      effects: [
        {
          type: "reveal_top_card",
          amount: 1
        },
        {
          type: "look_and_move",
          amount: 1,
          filter: { cardType: "character" },
          destination: "hand",
          restDestination: "bottom",
          optional: true
        }
      ]
    }
  ],

  // 6. Dolores Madrigal - Hears Everything
  "Dolores Madrigal - Hears Everything": [
    {
      type: "triggered",
      abilityName: "NO SECRETS",
      event: GameEvent.CARD_PLAYED,
      effects: [
        {
          type: "look_at_hand",
          target: { type: "chosen_opponent" }
        } as any
      ]
    }
  ],

  // 7. Ariel - Curious Traveler
  "Ariel - Curious Traveler": [
    {
      type: "triggered",
      abilityName: "FAMILIAR GROUND",
      event: GameEvent.CARD_QUESTED,
      eventConditions: [
        { type: "event_occurred", event: "played_another_character_this_turn" }
      ],
      effects: [
        {
          type: "cant_challenge",
          target: { type: "chosen_opposing_character" },
          duration: "next_turn_start"
        } as any,
        {
          type: "force_quest",
          target: { type: "chosen_opposing_character" },
          duration: "next_turn_start"
        }
      ]
    }
  ],

  // 8. Dale - Ready for His Shot
  "Dale - Ready for His Shot": [
    {
      type: "static",
      abilityName: "SPIKE SUIT",
      effects: [
        {
          type: "deal_damage_with_willpower_instead_of_strength",
          target: { type: "all_friendly_characters" },
          condition: "in_challenge"
        } as any
      ]
    }
  ],

  // 9. Ranger Team-Up
  "Ranger Team-Up": [
    {
      type: "resolution" as any,
      effects: [
        {
          type: "modify_stats",
          target: { type: "chosen_character" },
          stat: "strength",
          amount: { type: "attribute_of_target", attribute: "willpower", target: { type: "same_target" } },
          duration: "until_end_of_turn"
        } as any
      ]
    }
  ],

  // 10. Andy's Room - Home Base
  "Andy's Room - Home Base": [
    {
      type: "static",
      abilityName: "ANDY'S FAVORITE",
      condition: {
        type: "count_check",
        amount: 1,
        filter: { atLocation: "self" },
        operator: "eq"
      },
      effects: [
        {
          type: "modify_stats",
          target: { type: "all_characters", filter: { at_location: "self" } },
          modifiers: { willpower: 2, lore: 1 }
        } as any
      ]
    }
  ],

  // 11. Hamish, Hubert & Harris - Making Mischief
  "Hamish, Hubert & Harris - Making Mischief": [
    {
      type: "static",
      abilityName: "STAY QUIET",
      effects: [
        {
          type: "enters_play_exerted",
          optional: true
        } as any
      ]
    },
    {
      type: "triggered",
      abilityName: "CLEVER TRAP",
      event: GameEvent.TURN_END,
      eventConditions: [
        { type: "self_exerted" } as any
      ],
      effects: [
        {
          type: "cant_ready",
          target: { type: "chosen_opposing_character" },
          duration: "next_turn_start"
        } as any
      ]
    }
  ],

  // 12. Mor'du - Savage Cursed Prince
  "Mor'du - Savage Cursed Prince": [
    {
      type: "triggered",
      abilityName: "FEROCIOUS ROAR",
      event: GameEvent.CARD_PLAYED,
      effects: [
        {
          type: "exert",
          target: { type: "all_friendly_characters", filter: { notName: "Mor'du" } } as any
        }
      ]
    },
    {
      type: "static",
      abilityName: "ROOTED BY FEAR",
      effects: [
        {
          type: "cant_ready",
          target: { type: "all_friendly_characters", filter: { notName: "Mor'du" } },
          duration: "turn_start"
        } as any
      ]
    }
  ],

  // 13. Buzz Lightyear - On the Way
  "Buzz Lightyear - On the Way": [
    {
      type: "triggered",
      abilityName: "SECRET MISSION",
      event: GameEvent.CARD_PLAYED,
      triggerFilter: { cardType: "non_character", maxCostPaid: 2 },
      effects: [
        {
          type: "draw",
          amount: 1
        },
        {
          type: "choose_and_discard",
          amount: 1
        } as any
      ]
    },
    {
      type: "triggered",
      abilityName: "WORLD'S GREATEST TOY",
      event: GameEvent.CARD_PLAYED,
      triggerFilter: { cardType: "character", maxCostPaid: 2 },
      effects: [
        {
          type: "damage",
          amount: 1,
          target: { type: "chosen_opposing_character", filter: { damaged: true } } as any
        }
      ]
    }
  ],

  // 14. Joshua Sweet - Field Surgeon
  "Joshua Sweet - Field Surgeon": [
    {
      type: "triggered",
      abilityName: "NO PATIENCE",
      event: GameEvent.CARD_CHALLENGES, // Using challenges instead of challenged just as a generic trigger for now
      effects: [
        {
          type: "opponent_choose_and_discard",
          amount: 1
        } as any
      ]
    }
  ],

  // 15. The Family Scattered
  "The Family Scattered": [
    {
      type: "resolution" as any,
      effects: [
        {
          type: "opponent_distribute_characters",
          target: { type: "chosen_opponent" },
          amount: 3,
          destinations: ["hand", "bottom_deck", "top_deck"]
        } as any
      ]
    }
  ],

  // 16. Buzz's Arm
  "Buzz's Arm": [
    {
      type: "static",
      abilityName: "MISSING PIECE",
      condition: {
        type: "event_occurred",
        event: "character_banished",
        filter: { name: "Buzz Lightyear" }
      },
      effects: [
        {
          type: "conditional_play_for_free",
          condition: { type: "is_self" }
        } as any
      ]
    },
    {
      type: "activated",
      abilityName: "SOME ASSEMBLY REQUIRED",
      cost: { exert: true },
      effects: [
        {
          type: "cost_reduction",
          amount: 1,
          filter: { cardTypes: ["action", "item"] } as any,
          duration: "next_play_this_turn"
        }
      ]
    }
  ],

  // 17. Preston Whitmore - Expedition Financier
  "Preston Whitmore - Expedition Financier": [
    {
      type: "triggered",
      abilityName: "PRICE OF PROGRESS",
      event: GameEvent.CARD_PLAYED,
      optional: true,
      effects: [
        {
          type: "mill",
          amount: 2,
          target: { type: "player" }
        } as any
      ]
    }
  ],

  // 18. Roller Bob - Sid's Toy
  "Roller Bob - Sid's Toy": [
    {
      type: "triggered",
      abilityName: "TIME TO MOVE",
      event: GameEvent.CARD_PLAYED,
      optional: true,
      effects: [
        {
          type: "pay_to_resolve",
          cost: {
            type: "cards_from_discard_to_bottom_deck",
            amount: 2,
            filter: { cardType: "character" }
          },
          effect: {
            type: "grant_keyword",
            keyword: "Rush",
            target: { type: "self" },
            duration: "until_end_of_turn"
          }
        } as any
      ]
    }
  ],

  // 19. Hercules - Young Rescuer
  "Hercules - Young Rescuer": [
    {
      type: "triggered",
      abilityName: "HEROIC SACRIFICE",
      event: GameEvent.CARD_PLAYED,
      optional: true,
      effects: [
        {
          type: "pay_to_resolve",
          cost: { type: "discard_hand" },
          ifYouDo: true,
          optional: true,
          effect: {
            type: "return_from_discard",
            target: { type: "chosen_card_in_discard", filter: { mine: true } },
            destination: "hand"
          }
        } as any
      ]
    }
  ]
};
