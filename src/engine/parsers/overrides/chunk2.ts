import { GameEvent } from '../../abilities/events';
import { AbilityDefinition } from '../../abilities/types';

export const chunk2Overrides: Record<string, any[]> = {
  // 1. Visiting Christmas Past
  "Visiting Christmas Past": [
    {
      type: "resolution",
      effects: [
        {
          type: "put_into_inkwell",
          exerted: true,
          target: { type: "chosen_card_under", count: "any" }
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
      effects: [
        {
          type: "grant_keyword",
          keyword: "Challenger",
          amount: 2,
          duration: "next_turn_start",
          target: { type: "chosen_character", upTo: true }
        },
        {
          type: "grant_keyword",
          keyword: "Resist",
          amount: 2,
          duration: "next_turn_start",
          target: { type: "same_target" }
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
          duration: "next_turn"
        } as any,
        {
          type: "force_quest",
          target: { type: "same_target" },
          duration: "next_turn"
        }
      ]
    }
  ],

  // 8. Dale - Ready for His Shot
  // 9. Ranger Team-Up
  "Ranger Team-Up": [
    {
      type: "resolution" as any,
      effects: [
        {
          type: "modify_stats",
          target: { type: "chosen_character" },
          stat: "strength",
          amount: { type: "stat_of_target", stat: "willpower" },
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
        filter: { cardType: "character", at_location: "self" },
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

  // 16. Buzz's Arm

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
