import { GameEvent } from '../../abilities/events';
import { AbilityDefinition } from '../../abilities/types';

export const chunk1Overrides: Record<string, any[]> = {
  "Grandmother Willow - Ancient Advisor": [
    {
      type: "static",
      effects: [
        {
          type: "cost_reduction",
          amount: 1,
          filter: { cardType: "character" },
          duration: "next_play_this_turn",
          condition: { type: "during_your_turn" }
        }
      ],
      rawText: "Once during your turn, you pay 1 ⬡ less for the next character you play this turn."
    }
  ],

  "Cobra Bubbles - Dedicated Official": [
    {
      type: "triggered",
      event: GameEvent.CARD_QUESTED,
      effects: [
        {
          type: "cant_challenge",
          target: { type: "chosen_opposing_character" },
          duration: "next_turn"
        },
        {
          type: "force_quest",
          target: { type: "same_target" },
          duration: "next_turn"
        }
      ],
      rawText: "Whenever this character quests, chosen opposing character can't challenge and must quest during their next turn if able."
    }
  ],

  "John Smith's Compass": [
    {
      type: "triggered",
      event: GameEvent.TURN_END,
      eventConditions: [
        { type: "event_occurred", event: "character_challenged", turn: "yours" }
      ],
      effects: [
        { type: "banish", target: { type: "self" } }
      ],
      rawText: "At the end of your turn, if a character of yours challenged this turn, banish this item."
    },
    {
      type: "triggered",
      event: GameEvent.TURN_END,
      eventConditions: [
        // Custom condition: no character of yours challenged this turn
        { type: "event_occurred", event: "no_character_challenged_this_turn" }
      ],
      effects: [
        { type: "reveal_top_card", amount: 1 },
        {
          type: "conditional",
          condition: {
            type: "check_revealed_card",
            filter: {
              or: [
                { cardType: "character", maxCost: 3 },
                { name: "Pocahontas" }
              ]
            }
          },
          effect: {
            type: "return_to_hand",
            target: { type: "top_card_of_deck" },
            optional: true
          },
          else: {
            type: "put_on_bottom",
            target: { type: "top_card_of_deck" }
          }
        }
      ],
      rawText: "At the end of your turn, if none of your characters challenged this turn, reveal the top card of your deck. If it's a character card with cost 3 or less or named Pocahontas, you may put it into your hand. Otherwise, put it on the bottom of your deck."
    }
  ],

  "Pocahontas - Following the Wind": [
    {
      type: "triggered",
      event: GameEvent.CARD_QUESTED,
      effects: [
        {
          type: "gain_lore",
          amount: {
            type: "attribute_of_target",
            attribute: "lore",
            target: { type: "chosen_character", filter: { exerted: true, excludeSelf: true } }
          }
        }
      ],
      rawText: "Whenever this character quests, gain lore equal to another chosen exerted character's ◊."
    }
  ],

  "Anna - Soothing Sister": [
    {
      type: "static",
      condition: { type: "event_occurred", event: "card_left_discard", turn: "this_turn" },
      effects: [
        {
          type: "grant_keyword",
          target: { type: "self" },
          keyword: "Shift",
          amount: 0
        }
      ],
      rawText: "If a card left a player's discard this turn, this character gains Shift 0 ⬡."
    },
    {
      type: "triggered",
      event: GameEvent.CARD_QUESTED,
      optional: true,
      effects: [
        {
          type: "optional_trigger",
          effect: {
            type: "sequence",
            effects: [
              {
                type: "gain_lore",
                amount: {
                  type: "attribute_of_target",
                  attribute: "lore",
                  target: { type: "chosen_card_in_discard", filter: { cardType: "character", owner: "self" } }
                }
              },
              {
                type: "put_on_bottom",
                target: { type: "same_target" }
              }
            ]
          }
        }
      ],
      rawText: "Whenever this character quests, you may gain lore equal to the ◊ of a character card in your discard. If you do, put that card on the bottom of your deck."
    }
  ],

  "Anna - Little Sister": [
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED,
      optional: true,
      effects: [
        {
          type: "optional_trigger",
          effect: {
            type: "put_on_bottom",
            target: { type: "chosen_card_in_discard" }
          }
        }
      ],
      rawText: "When you play this character, you may put a card from chosen player's discard on the bottom of their deck."
    }
  ],

  "Marshmallow - Cranky Climber": [
    {
      type: "triggered",
      event: GameEvent.CARD_QUESTED,
      effects: [
        // Custom restriction: limit opponent's readied characters at start of next turn to 1
        {
          type: "restriction",
          restriction: "cant_ready_more_than_count",
          target: { type: "all_opponents" },
          duration: "opponents_next_turn",
          params: { maxReadyCount: 1, appliesAt: "turn_start" }
        }
      ],
      rawText: "Whenever this character quests, each opponent can't ready more than 1 of their characters at the start of their next turn."
    }
  ],

  "The Frozen Vine - Monstrous Plant": [
    {
      type: "triggered",
      event: GameEvent.CARD_BANISHED,
      eventConditions: [
        { type: "is_self" },
        // Custom condition: had an exerted character at this location prior to banishment
        { type: "presence", filter: { characterAtLocation: true, exerted: true } }
      ],
      effects: [
        {
          type: "return_to_hand",
          target: { type: "self" }
        }
      ],
      rawText: "When this location is banished, if there was an exerted character here, return this card from your discard to your hand."
    }
  ],

  "Mulan - Resourceful Recruit": [
    {
      type: "triggered",
      event: GameEvent.CARD_QUESTED,
      effects: [
        // Custom expression handling: max cap of 6 on strength gain
        {
          type: "gain_lore",
          amount: {
            type: "attribute_of_self",
            attribute: "strength"
          },
          // Custom parameter: maximum limit on lore gained
          maxAmount: 6
        } as any
      ],
      rawText: "Whenever this character quests, gain lore equal to her ¤, to a maximum of 6 lore."
    }
  ],

  "Chernabog - Unnatural Force": [
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED,
      optional: true,
      effects: [
        {
          type: "optional_trigger",
          effect: {
            type: "sequence",
            effects: [
              {
                type: "shuffle_into_deck",
                target: { type: "chosen_opposing_character" }
              },
              {
                type: "opponent_choice",
                target: { type: "owner_of_chosen" },
                action: {
                  type: "play_from_discard",
                  filter: { cardType: "character" },
                  free: true
                }
              }
            ]
          }
        }
      ],
      rawText: "When you play this character, you may shuffle chosen opposing character into their player's deck. If you do, that player may play a character from their discard for free."
    }
  ],

  "Copper - Hound Pup": [
    {
      type: "triggered",
      event: GameEvent.CARD_PLAYED,
      effects: [
        {
          type: "reveal_hand",
          target: { type: "chosen_opponent" }
        }
      ],
      rawText: "When you play this character, chosen player reveals their hand."
    }
  ],

  "Game Preserve - Protected Land": [
    {
      type: "static",
      condition: { type: "presence", filter: { characterAtLocation: true, keyword: "Evasive" } },
      effects: [
        {
          type: "grant_keyword",
          target: { type: "self" },
          keyword: "Evasive"
        }
      ],
      rawText: "While there's a character with Evasive here, this location gains Evasive."
    }
  ],

  "Kristoff's Lute": [
    {
      type: "activated",
      cost: { exert: true, ink: 2 },
      effects: [
        { type: "reveal_top_card", amount: 1 },
        {
          type: "choose_one",
          options: [
            {
              label: "Play top card as if in hand",
              effects: [{ type: "play_revealed_card_for_free" }]
            },
            {
              label: "Put in discard",
              effects: [{ type: "discard", amount: 1, target: { type: "top_card_of_deck" } }]
            }
          ]
        }
      ],
      rawText: "⟳, 2 ⬡ — Reveal the top card of your deck. You may play it as if it were in your hand. Otherwise, put it in your discard."
    }
  ],

  "Graveyard of Christmas Future - Lonely Resting Place": [
    {
      type: "triggered",
      event: GameEvent.CARD_MOVED_TO_LOCATION,
      eventConditions: [
        { type: "is_self" }
      ],
      effects: [
        {
          type: "put_card_under",
          source: "top_deck",
          facedown: true,
          target: { type: "self" }
        }
      ],
      rawText: "Whenever you move a character here, put the top card of your deck under this location facedown."
    },
    {
      type: "triggered",
      event: GameEvent.TURN_START,
      condition: { type: "during_your_turn" },
      optional: true,
      effects: [
        {
          type: "optional_trigger",
          effect: {
            type: "sequence",
            effects: [
              // Custom effect: put all cards under self into hand
              {
                type: "return_to_hand",
                target: { type: "card_put_under_this_turn" }
              },
              {
                type: "banish",
                target: { type: "self" }
              }
            ]
          }
        }
      ],
      rawText: "At the start of your turn, you may put all cards from under this location into your hand. If you do, banish this location."
    }
  ],

  "Beast's Castle - Winter Gardens": [
    {
      type: "triggered",
      event: GameEvent.CARD_CHALLENGES,
      eventConditions: [
        { type: "at_location" }
      ],
      effects: [
        {
          type: "gain_lore",
          amount: 1
        }
      ],
      rawText: "Whenever a character here challenges another character, gain 1 lore."
    }
  ],

  "Roo - Little Helper": [
    {
      type: "activated",
      cost: { exert: true },
      effects: [
        {
          type: "put_card_under",
          source: "self",
          facedown: true,
          target: {
            type: "chosen_permanent",
            filter: { owner: "self", keyword: "Boost" }
          }
        }
      ],
      rawText: "⟳ — Put this character facedown under one of your characters or locations with Boost."
    }
  ],

  "Moana - Curious Explorer": [
    {
      type: "static",
      effects: [
        // Custom effect: allow inking from discard
        {
          type: "allow_ink_from_discard",
          target: { type: "player" }
        } as any
      ],
      rawText: "You can ink cards from your discard."
    }
  ],

  "Belle - Snowfield Strategist": [
    {
      type: "triggered",
      event: GameEvent.CARD_BANISHED,
      eventConditions: [
        { type: "target_has_subtype", subtype: "character" }
      ],
      optional: true,
      effects: [
        {
          type: "optional_trigger",
          effect: {
            type: "put_into_inkwell",
            target: { type: "trigger_card" },
            source: "discard",
            facedown: true,
            exerted: true
          }
        }
      ],
      rawText: "Whenever one of your characters is banished, you may put that card from your discard into your inkwell facedown and exerted."
    }
  ],

  "Mickey Mouse - Bob Cratchit": [
    {
      type: "triggered",
      event: GameEvent.CARD_QUESTED,
      effects: [
        {
          type: "put_card_under",
          source: "top_deck",
          facedown: true,
          target: { type: "self" }
        }
      ],
      rawText: "Whenever this character quests, put the top card of your deck facedown under him."
    },
    {
      type: "triggered",
      event: GameEvent.CHARACTER_BANISHED_IN_CHALLENGE,
      eventConditions: [
        { type: "is_self" }
      ],
      optional: true,
      effects: [
        {
          type: "optional_trigger",
          effect: {
            // Custom effect: move all cards from under self to target
            type: "move_cards_under",
            from: { type: "self" },
            to: {
              type: "chosen_character_or_location",
              filter: { owner: "self", excludeSelf: true }
            }
          } as any
        }
      ],
      rawText: "When this character is banished in a challenge, you may put all cards that were under him under another chosen character or location of yours."
    }
  ]
};
