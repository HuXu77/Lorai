import { TriggerPattern } from '../types';
import { generateAbilityId, GameEvent } from '../../parser-utils';
import { parseStaticEffects } from '../../static-effect-parser';
import { describeExactly } from '../../pattern-matchers';

export const CARD_MANIPULATION_PATTERNS: TriggerPattern[] = [
    // Draw for each Character (Tramp)
    {
        pattern: /^(?:.+?\s+)?when you play this character, you may draw a card for each (.+?) you have in play, then choose and discard that many cards/i,
        handler: (match, card, text) => {
            const filterText = match[1].toLowerCase();
            const filter: any = { mine: true };
            if (filterText.includes('other')) filter.other = true;
            if (filterText.includes('character')) filter.cardType = 'character';

            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'draw_and_discard_by_count',
                    countSource: {
                        type: 'cards_in_play',
                        filter
                    },
                    optional: true
                }],
                rawText: text
            } as any;
        }
    },
    // Reveal Hand (Diablo)
    {
        pattern: /^when you play this character, you may look at each opponent's hand/i,
        handler: (match, card, text) => {
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'reveal_hand',
                    target: {
                        type: 'player',
                        value: 'opponent'
                    },
                    duration: 'turn',
                    optional: true
                }],
                rawText: text
            } as any;
        }
    },
    // Return from Discard to Hand (Lady)
    {
        pattern: /^when you play this (?:character|item), you may return up to (\d+) (.+?) cards? with cost (\d+) or less(?: each)? from your discard to your hand/i,
        handler: (match, card, text) => {
            const amount = parseInt(match[1]);
            const cardType = match[2].toLowerCase().replace(/\s+/g, '_');
            const maxCost = parseInt(match[3]);

            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'return_from_discard',
                    // amount is now part of target count
                    target: {
                        type: 'chosen_card_in_discard',
                        count: amount,
                        upTo: true,
                        filter: {
                            cardType,
                            maxCost
                        }
                    },
                    destination: 'hand', // Explicit destination
                    optional: true
                }],
                rawText: text
            } as any;
        }
    },
    // Max Goof - Rebellious Teen: Pay to return song
    {
        pattern: /^when you play this character, you may pay (\d+) (?:⬡|ink) to return a (.+?) card with cost (\d+) or less from your discard to your hand/i,
        handler: (match, card, text) => {
            const cost = parseInt(match[1]);
            const cardSubtype = match[2].toLowerCase();
            const maxCost = parseInt(match[3]);

            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                cost: { ink: cost },
                effects: [{
                    type: 'return_from_discard',
                    amount: 1,
                    target: {
                        zone: 'discard',
                        destination: 'hand',
                        filter: {
                            subtype: cardSubtype,
                            maxCost
                        }
                    },
                    optional: true
                }],
                rawText: text
            } as any;
        }
    },
    // Put into Inkwell (Kuzco)
    {
        pattern: /when you play this character, you may put chosen (item or location|item|location|character) into its player's inkwell/i,
        handler: (match, card, text) => {
            const target: any = { type: 'chosen_card', filter: { zone: 'play' } };
            if (match[1].includes('item or location')) {
                target.filter.type = ['item', 'location'];
            } else if (match[1].includes('item')) {
                target.filter.type = 'item';
            } else if (match[1].includes('location')) {
                target.filter.type = 'location';
            } else if (match[1].includes('character')) {
                target.filter.type = 'character';
            }

            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'put_into_inkwell',
                    target,
                    exerted: /inkwell facedown and exerted/i.test(text),
                    optional: true
                }],
                rawText: text
            } as any;
        }
    },
    // Play for Free (Naveen / Jim Hawkins)
    {
        pattern: /when you play this character, you may play a (song|card|location) with cost (\d+) or less for free/i,
        handler: (match, card, text) => {
            const targetType = match[1].toLowerCase();
            const cost = parseInt(match[2]);
            const filter: any = { maxCost: cost };
            if (targetType === 'song') {
                filter.subtype = 'Song';
                filter.cardType = 'action';
            } else if (targetType === 'location') {
                filter.cardType = 'location';
            }
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'play_for_free',
                    filter: filter,
                    optional: true
                }],
                rawText: text,
                duration: 'permanent'
            } as any;
        }
    },
    // Jafar - Spectral Sorcerer (Mechanical Snake)
    {
        pattern: /when jafar plays this character, he plays all items named (.+?) from his discard for free/i,
        handler: (match, card, text) => {
            const cardName = match[1];
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'play_from_discard',
                    target: {
                        type: 'all_cards',
                        filter: {
                            name: cardName,
                            cardType: 'item',
                            zone: 'discard'
                        }
                    },
                    free: true
                }],
                rawText: text
            } as any;
        }
    },
    // Opponent Choice Discard (Daisy Duck, Lucifer)
    {
        pattern: /^(?:when you play this character, )?each opponent chooses and discards (?:a|either 2 cards or 1 action) card/i,
        handler: (match, card, text) => {
            // Handle Lucifer specific logic inside handler if matched via regex
            if (text.match(/either 2 cards or 1 action card/i)) {
                return {
                    id: generateAbilityId(),
                    cardId: card.id.toString(),
                    type: 'triggered',
                    event: GameEvent.CARD_PLAYED,
                    effects: [{
                        type: 'opponent_discard_choice',
                        choices: [
                            { amount: 2, type: 'card' },
                            { amount: 1, type: 'action' }
                        ]
                    }],
                    rawText: text
                } as any;
            }

            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'opponent_choice_discard',
                    target: { type: 'all_opponents' },
                    amount: 1
                }],
                rawText: text
            } as any;
        }
    },
    // Chosen Opponent Discard (Chip)
    {
        pattern: /^when you play this character, chosen opponent chooses and discards a card/i,
        handler: (match, card, text) => {
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'opponent_choice_discard',
                    target: { type: 'chosen_opponent' },
                    amount: 1
                }],
                rawText: text
            } as any;
        }
    },
    // Opponent Reveal & Discard (Ursula/Mowgli)
    {
        pattern: /^When you play this (?:character|card), chosen opponent reveals their hand and discards (?:a |an )?(non-character|song|action|item|character|location)(?: card)?(?: of (your|their) choice)?/i,
        handler: (match, card, text) => {
            const cardTypeFilter = match[1].toLowerCase();
            const chooser = match[2]?.toLowerCase() === 'their' ? 'opponent' : 'you';
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                triggerFilter: { target: 'self' },
                effects: [{
                    type: 'opponent_reveal_and_discard',
                    target: { type: 'chosen_opponent' },
                    filter: cardTypeFilter === 'non-character'
                        ? { not: { cardType: 'character' } }
                        : { cardType: cardTypeFilter },
                    chooser
                }],
                rawText: text
            } as any;
        }
    },
    // Mill (Bruno)
    {
        pattern: /each opposing player puts the top (\d+) cards of their deck into their discard/i,
        handler: (match, card, text) => {
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'mill',
                    amount: parseInt(match[1]),
                    target: { type: 'all_opponents' }
                }],
                rawText: text
            } as any;
        }
    },
    // Stitch - Experiment 626: Mill to Inkwell
    {
        pattern: /when you play this character, each opponent puts the top card of their deck into their inkwell facedown(?: and exerted)?/i,
        handler: (match, card, text) => {
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'mill_to_inkwell',
                    target: { type: 'all_opponents' },
                    amount: 1,
                    facedown: true,
                    exerted: true
                }],
                rawText: text
            } as any;
        }
    },
    // Merlin - Self-Appointed Mentor: Reveal top card
    {
        pattern: /you may reveal the top card of your deck\. if it's a (.+) card, put it into your hand\. otherwise, put it on the bottom of your deck/i,
        handler: (match, card, text) => {
            const cardType = match[1].toLowerCase();
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'reveal_and_draw',
                    amount: 1,
                    filter: { cardType }
                }],
                rawText: text
            } as any;
        }
    },
    // Shuffle All From Discard (Chernabog)
    {
        pattern: /shuffle all (.+) cards from your discard into your deck/i,
        handler: (match, card, text) => {
            const typeOrSubtype = match[1].toLowerCase();
            const filter: any = {};

            if (['character', 'item', 'action', 'song'].includes(typeOrSubtype)) {
                filter.cardType = typeOrSubtype;
            } else {
                filter.subtype = typeOrSubtype;
            }

            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'shuffle_from_discard',
                    destination: 'deck',
                    filter
                }],
                rawText: text
            } as any;
        }
    },
    // Vinz Santorini: Shuffle card from discard into deck
    {
        pattern: /when you play this character, you may shuffle a card from chosen player's discard into their deck/i,
        handler: (match, card, text) => {
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'shuffle_into_deck',
                    target: {
                        type: 'chosen_card_in_discard',
                        filter: {}
                    },
                    optional: true
                }],
                rawText: text
            } as any;
        }
    },
    // Shift -> Play for free (Stitch - Rock Star)
    {
        pattern: /^when you play this character, you may play a character with cost (\d+) or less for free/i,
        handler: (match, card, text) => {
            const cost = parseInt(match[1]);
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'play_for_free',
                    filter: { type: 'character', maxCost: cost },
                    optional: true
                }],
                rawText: text
            } as any;
        }
    },
    // Stitch - Rock Star, Tinker Bell - Insistent Fairy
    {
        pattern: /^whenever you play a (character with .+? or (?:less|more)), you may exert (?:it|them) to (?:draw a card|gain (\d+) lore)/i,
        handler: (match, card, text) => {
            const { cardType, ...filter } = describeExactly(match[1]) ?? {};
            return cardType && {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                triggerFilter: { type: cardType, ...filter, mine: true },
                effects: [{
                    type: 'cost_to_effect',
                    cost: { type: 'exert_trigger_card' },
                    effect: match[2] ? { type: 'gain_lore', amount: Number(match[2]) } : { type: 'draw', amount: 1 }
                }],
                rawText: text
            } as any;
        }
    },
    // Yzma - Scary Beyond All Reason: Shuffle char into deck, draw 2
    {
        pattern: /when you play this character, shuffle another chosen character card into their player's deck\. that player draws (\d+) cards/i,
        handler: (match, card, text) => {
            const drawAmount = parseInt(match[1]);
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'shuffle_into_deck',
                    target: {
                        type: 'chosen_other_character'
                    },
                    draw: drawAmount
                }],
                rawText: text
            } as any;
        }
    },
    // Pascal - Inquisitive Pet / Yzma (Look at top X, put back in any order)
    {
        pattern: /when you play this character, look at the top (\d+) cards of your deck and put them back in any order/i,
        handler: (match, card, text) => {
            const amount = parseInt(match[1]);
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{
                    type: 'scry',
                    amount: amount,
                    shouldLog: true,
                    reorder: true // Implied by 'put them back in any order'
                }],
                rawText: text
            } as any;
        }
    },
    // The Headless Horseman - Cursed Rider: "When you play this character, each player draws 3 cards, then discards 3 cards at random. Choose an opposing character and deal 2 damage to them for each action card discarded this way."
    {
        pattern: /when you play this character, each player draws (\d+) cards?, then discards (\d+) cards? at random\. choose an opposing character and deal (\d+) damage to them for each action card discarded this way/i,
        handler: (match, card, text) => {
            const drawAmount = parseInt(match[1]);
            const discardAmount = parseInt(match[2]);
            const damagePerAction = parseInt(match[3]);

            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [
                    {
                        type: 'draw',
                        amount: drawAmount,
                        target: { type: 'all_players' }
                    },
                    {
                        type: 'discard_random',
                        amount: discardAmount,
                        target: { type: 'all_players' }
                    },
                    {
                        type: 'damage',
                        amount: {
                            type: 'outcome_count',
                            step: 'discarded',
                            filter: { type: ['action'] },
                            multiplier: damagePerAction
                        },
                        target: {
                            type: 'chosen_character',
                            filter: { opponent: true }
                        }
                    }
                ],
                rawText: text
            } as any;
        }
    },
    // Judy Hopps - On the Case: "When you play this character, if you have another Detective character in play, you may put chosen item into its player's inkwell facedown and exerted."
    {
        pattern: /when you play this character, if you have another (.+?) character in play, you may put chosen item into its player's inkwell facedown and exerted/i,
        handler: (match, card, text) => {
            const requiredSubtype = match[1];
            return {
                id: generateAbilityId(),
                cardId: card.id.toString(),
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                condition: {
                    type: 'have_character_in_play',
                    filter: { subtype: requiredSubtype, other: true }
                },
                effects: [{
                    type: 'put_into_inkwell',
                    target: {
                        type: 'chosen_item'
                    },
                    facedown: true,
                    exerted: true,
                    optional: true
                }],
                rawText: text
            } as any;
        }
    },
];
