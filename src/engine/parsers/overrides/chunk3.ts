import { GameEvent } from '../../abilities/events';
import { AbilityDefinition } from '../../abilities/types';

export const chunk3Overrides: Record<string, any[]> = {
  "The Leviathan - Guardian of Atlantis": [
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED,
      abilityName: "IT'S A MACHINE!",
      optional: true,
      condition: {
        type: "count_check",
        amount: 2,
        filter: { event: "cards_put_into_discard_this_turn" },
        operator: "gte"
      },
      effects: [
        {
          type: "banish",
          target: {
            type: "chosen_opposing_character",
            filter: { maxTotalStrength: 10 }
          } as any
        }
      ]
    }
  ],

  "Bruno Madrigal - Seeing the Future": [
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED,
      abilityName: "CHANGE THE OUTCOME",
      optional: true,
      effects: [
        {
          type: "look_at_top_and_choose_placement",
          target: { type: "player" }
        } as any
      ]
    }
  ],

  "Escape Plan": [
    {
      type: "static",
      condition: {
        type: "count_check",
        amount: 2,
        filter: { event: "cards_put_into_discard_this_turn" },
        operator: "gte"
      },
      effects: [
        {
          type: "restriction",
          restriction: "cant_play_unless_discard_count",
          params: { minDiscardCount: 2 }
        } as any
      ],
      rawText: "You can't play this action unless 2 or more cards were put into your discard this turn."
    },
    {
      type: "resolution" as any,
      effects: [
        {
          type: "each_player_chooses_action",
          action: {
            type: "put_into_inkwell",
            target: { type: "all_friendly_characters" },
            amount: 2,
            facedown: true,
            exerted: true
          }
        } as any
      ]
    }
  ],

  "Lord Macintosh - Wiry and High-Strung": [
    {
      type: "triggered",
      event: GameEvent.CARD_ENTERS_PLAY, // Using CARD_ENTERS_PLAY generic event
      abilityName: "TOUGH IT OUT",
      optional: true,
      // "This character MAY enter play exerted to give…" — the choice lives on exert_self so the
      // executor prompts (ability-level `optional` alone is not read by the executor). Declining
      // returns false and the loop skips the grant. See docs/e2e-bug-log.md APP-614.
      effects: [
        { type: "exert_self", optional: true } as any,
        {
          type: "grant_keyword",
          keyword: "Resist",
          amount: 2,
          target: { type: "chosen_character" },
          duration: "next_turn_start"
        }
      ]
    }
  ],

  "Mr. Incredible - Taking Out the Trash": [
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED,
      abilityName: "KA-POW!",
      optional: true,
      effects: [
        {
          type: "damage",
          amount: 2,
          target: {
            type: "chosen_opposing_character",
            filter: { subtypes: ["Robot", "Villain"] }
          } as any
        }
      ]
    }
  ],

  "Lord Dingwall - Bullheaded": [
    {
      type: "triggered",
      event: GameEvent.CARD_ENTERS_PLAY,
      abilityName: "FIGHTIN' TALK",
      optional: true,
      // See TOUGH IT OUT above: the choice lives on exert_self so the executor prompts.
      effects: [
        { type: "exert_self", optional: true } as any,
        {
          type: "grant_keyword",
          keyword: "Challenger",
          amount: 3,
          target: { type: "chosen_character" },
          duration: "until_end_of_turn"
        }
      ]
    }
  ],

  "Fat Cat - Criminal Businessman": [
    {
      type: "static",
      abilityName: "WORTHY INVESTMENT",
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

  "Pocahontas - Guiding the Tribe": [
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED,
      abilityName: "STAY CLOSE",
      optional: true,
      effects: [
        {
          type: "play_for_free",
          filter: { cardType: "character", maxCost: 1 }
        } as any
      ]
    }
  ],

  "Woody - Town Sheriff": [
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED,
      abilityName: "MOVE ALONG",
      effects: [
        {
          type: "cant_challenge",
          target: { type: "chosen_opposing_character" },
          duration: "next_turn_start"
        } as any,
        {
          type: "force_quest",
          target: { type: "same_target" },
          duration: "next_turn_start"
        } as any
      ]
    }
  ],

  "Mike Wazowski - Heroic Climber": [
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED, // Just one of the events for now
      abilityName: "FIND A FRIEND",
      effects: [
        {
          type: "each_player_chooses_action",
          action: {
            type: "reveal_and_conditional",
            filter: { cardType: "character" },
            destination: "hand",
            elseDestination: "bottom",
            optional: true,
            target: { type: "top_card_of_deck" }
          }
        } as any
      ]
    }
  ],

  "The Horned King - Merciless Master": [
    {
      type: "static",
      abilityName: "CAULDRON'S POWER",
      condition: { type: "self_exerted" },
      effects: [
        {
          type: "play_from_discard_permission" as any,
          filter: { cardType: "character" },
          entersExerted: true
        }
      ]
    }
  ],

  "Mirabel Madrigal - Family Guardian": [
    {
      type: "triggered",
      event: GameEvent.CARD_HEALED, // Note: CARD_HEALED doesn't exist natively, will need custom engine support
      abilityName: "MIRACULOUS PROTECTION",
      optional: true,
      triggerFilter: { targetOwner: "self" },
      effects: [
        { type: "ready", target: { type: "event_target" } } as any,
        { type: "cant_quest", target: { type: "event_target" }, duration: "until_end_of_turn" } as any,
        { type: "cant_challenge", target: { type: "event_target" }, duration: "until_end_of_turn" } as any
      ]
    }
  ],

  "Powhatan's Staff": [
    {
      type: "activated",
      cost: { exert: true, ink: 1 },
      abilityName: "STEP FORWARD",
      effects: [
        {
          type: "next_character_modifier" as any,
          entersExerted: true,
          grantKeyword: "Bodyguard",
          duration: "next_turn_start"
        }
      ]
    }
  ],

  "Abu - Wise Sultan": [
    {
      type: "triggered",
      event: GameEvent.CARD_QUESTED,
      abilityName: "RULER FOR A DAY",
      effects: [
        { type: "banish", target: { type: "self" } }
      ]
    }
  ],

  "Meilin Lee - Superficially Obedient": [
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED,
      triggerFilter: { isShiftOnSelf: true },
      abilityName: "NEWFOUND CONFIDENCE",
      effects: [
        {
          type: "grant_keyword",
          keyword: "Evasive",
          target: { type: "self" },
          duration: "next_turn_start"
        }
      ]
    }
  ],

  "Ming Lee - Overprotective Parent": [
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED,
      triggerFilter: { isShiftOnSelf: true },
      abilityName: "YOU'RE GROUNDED",
      effects: [
        {
          type: "cant_ready",
          target: {
            type: "chosen_opposing_character",
            filter: { exerted: true }
          },
          duration: "next_turn_start"
        } as any
      ]
    }
  ],

  "Hera - Created by the Vine": [
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED,
      triggerFilter: { cardType: "character", subtype: "Floodborn", owner: "self" },
      abilityName: "MYSTICAL BOON",
      effects: [
        { type: "gain_lore", amount: 1 }
      ]
    }
  ],

  "Morph - Little Imitator": [
    {
      type: "static",
      abilityName: "ADVANCED MIMICRY",
      effects: [
        {
          type: "wildcard_shift_target" as any
        }
      ]
    }
  ],

  "Christopher Robin - Hunny Sage": [
    {
      type: "static",
      abilityName: "GATHER THE PARTY",
      condition: { type: "deck_building" },
      effects: [
        {
          type: "deck_building_ignore_ink_restriction" as any,
          filter: { subtype: "Hunny", cardType: "character" }
        }
      ]
    },
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED,
      abilityName: "MAGICAL SUMMONS",
      optional: true,
      effects: [
        {
          type: "search_deck",
          filter: { subtype: "Hunny" },
          destination: "hand",
          reveal: true,
          shuffle: true
        } as any
      ]
    }
  ]
};
