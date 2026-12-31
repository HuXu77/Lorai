import type { OutcomeCondition, OutcomeStep } from '../conditions/outcome';
import { parseCardFilter } from '../conditions/outcome';
import { parseCount } from '../conditions/for-each';
import type { GateCondition } from '../conditions';

/**
 * Texts that are matched whole and written as a few effects that already exist, for cards whose
 * wording nothing else shares. outcome-parser.ts reads the trigger or the cost in front of them.
 *
 * A step tells the next one what it did through the resolution's outcomes (conditions/outcome.ts).
 * Choosing nothing (`upTo`) is how a player declines "you may choose …", with no extra yes/no prompt.
 */
export type Effect = any;
export type Condition = OutcomeCondition | { type: 'gate'; gate: GateCondition[] };
export interface Body { pattern: RegExp; build: (m: RegExpMatchArray) => Effect[] | null }

export const outcome = (step: OutcomeStep, rest: Partial<OutcomeCondition> = {}): OutcomeCondition =>
    ({ type: 'outcome', step, ...rest });
export const when = (condition: Condition, ...effects: Effect[]): Effect =>
    ({ type: 'conditional', condition, effect: effects.length === 1 ? effects[0] : { type: 'sequence', effects } });

const eachPlayer = (...effects: Effect[]): Effect => ({
    type: 'each_player_chooses_action',
    action: effects.length === 1 ? effects[0] : { type: 'sequence', effects },
});
const opponentDoes = (...effects: Effect[]): Effect =>
    ({ type: 'opponent_does', effect: effects.length === 1 ? effects[0] : { type: 'sequence', effects } });
const topCardToInkwell = (exerted: boolean): Effect =>
    ({ type: 'put_into_inkwell', target: { type: 'top_card_of_deck' }, exerted });

/** "any card", "a card named Wrong Lever!", "an item card or a Robot character card". */
function searchFilter(text: string): any | null {
    if (/^any card$/i.test(text)) return {};
    const filters = text.split(/ or (?=an? )/).map(part => parseCardFilter(part.replace(/^an? /i, '')));
    if (filters.some(filter => !filter)) return null;
    return filters.length === 1 ? filters[0] : { type: 'or', filters };
}

const search = (m: RegExpMatchArray, destination: string): Effect[] | null => {
    const filter = searchFilter(m[2]);
    return filter && [{
        type: 'search_deck', filter, amount: 1, destination, shuffle: true,
        reveal: /reveal/i.test(m[0]), ...(m[1] && { optional: true }),
    }];
};

/** What follows a trigger or a cost. */
export const ABILITY_BODIES: Body[] = [
    {
        // Magic Broom - Bucket Brigade
        pattern: /^you may shuffle a card from any discard into its player['’]s deck\.?$/i,
        build: () => [{ type: 'shuffle_from_discard', target: { type: 'card_in_discard', upTo: true } }],
    },
    {
        // HeiHei - Bumbling Rooster; Kashekim - Wise King without "exerted"
        pattern: /^you may put the top card of your deck into your inkwell facedown( and exerted)?\.?$/i,
        build: m => [{ ...topCardToInkwell(!!m[1]), optional: true }],
    },
    {
        // Lucky - The 15th Puppy
        pattern: /^reveal the top (\d+) cards of your deck\. You may put each character card with cost (\d+) or less into your hand\. Put the rest on the bottom of your deck in any order\.?$/i,
        build: m => [{
            type: 'look_and_move', amount: Number(m[1]), moveAmount: Number(m[1]), optional: true, reveal: true,
            filter: { cardType: 'character', maxCost: Number(m[2]) }, destination: 'hand', restDestination: 'bottom',
        }],
    },
    {
        // The Queen - Diviner. The item goes to the hand first, because cards are played from there.
        pattern: /^look at the top (\d+) cards of your deck\. You may reveal an item card and put it into your hand\. If that item costs (\d+) or less, you may play it for free instead and it enters play exerted\. Put the rest on the bottom of your deck in any order\.?$/i,
        build: m => [
            {
                type: 'look_and_move', amount: Number(m[1]), optional: true, reveal: true,
                filter: { cardType: 'item' }, destination: 'hand', restDestination: 'bottom',
            },
            when(outcome('moved', { filter: { maxCost: Number(m[2]) } }),
                { type: 'play_that_card', step: 'moved', optional: true, exerted: true }),
        ],
    },
    {
        // Mufasa - Ruler of Pride Rock
        pattern: /^exert all cards in your inkwell, then return (\d+) cards at random from your inkwell to your hand\.?$/i,
        build: m => [
            { type: 'exert_inkwell', target: { type: 'all_inkwell_cards' } },
            { type: 'return_from_inkwell', amount: Number(m[1]) },
        ],
    },
    {
        // Merlin - Intellectual Visionary
        pattern: /^(you may )?search your deck for (.+?), put that card into your hand, then shuffle your deck\.?$/i,
        build: m => search(m, 'hand'),
    },
    {
        // Yzma - On Edge
        pattern: /^(you may )?search your deck for (.+?) and reveal (?:it|that card) to all players\. Put that card into your hand and shuffle your deck\.?$/i,
        build: m => search(m, 'hand'),
    },
    {
        // Hiro Hamada - Robotics Prodigy, Alma Madrigal - Family Matriarch, Minnie Mouse - Drum Major
        pattern: /^(you may )?search your deck for (.+?) and reveal (?:it|that card) to all players\. Shuffle your deck and put that card on top of it\.?$/i,
        build: m => search(m, 'top_of_deck'),
    },
    {
        // Mad Hatter - Eccentric Host
        pattern: /^you may look at the top card of chosen player['’]s deck\. Put it on top of their deck or into their discard\.?$/i,
        build: () => [{
            type: 'look_at_top_and_choose_placement', target: { type: 'chosen_player' },
            destinations: ['top', 'discard'], optional: true,
        }],
    },
    {
        // Yokai - Scientific Supervillain. Strength below 0 counts as 0.
        pattern: /^draw a card for each opposing character with 0 ¤\.?$/i,
        build: () => [{ type: 'draw', amount: { type: 'per', each: 1, count: parseCount('opposing character with 0 ¤ or less') } }],
    },
    {
        // Fred - Giant-Sized
        pattern: /^reveal cards from the top of your deck until you reveal an? (.+?)\. Put that card into your hand and shuffle the rest into your deck\.?$/i,
        build: m => {
            const filter = parseCardFilter(m[1]);
            return filter && [{ type: 'reveal_until', filter }];
        },
    },
    {
        // Television Set. Declining to take the card counts as "Otherwise", as for Fairy Godmother.
        pattern: /^look at the top card of your deck\. If it['’]s an? (.+?), you may reveal it and put it into your hand\. Otherwise, put it on the bottom of your deck\.?$/i,
        build: m => {
            const filter = parseCardFilter(m[1]);
            return filter && [
                { type: 'look_at_top_card' },
                when(outcome('revealed', { filter }), { type: 'put_that_card', step: 'revealed', destination: 'hand', optional: true }),
                when(outcome('moved', { none: true }), { type: 'put_that_card', step: 'revealed', destination: 'bottom' }),
            ];
        },
    },
    {
        // Lady Tremaine - Sinister Socialite
        pattern: /^you may play an action with cost (\d+) or less from your discard for free, then put that action card on the bottom of your deck instead of into your discard\.?$/i,
        build: m => [
            {
                type: 'play_from_discard', free: true,
                target: { type: 'chosen_card_in_discard', filter: { cardType: 'action', maxCost: Number(m[1]) }, upTo: true },
            },
            { type: 'put_that_card', step: 'played', from: 'discard', destination: 'bottom' },
        ],
    },
];

/** Whole texts of actions. */
export const ACTION_BODIES: Body[] = [
    {
        // Falling Down the Rabbit Hole
        pattern: /^each player chooses one of their characters and puts them into their inkwell facedown and exerted\.?$/i,
        build: () => [eachPlayer({ type: 'put_into_inkwell', target: { type: 'chosen_own_character' }, exerted: true })],
    },
    {
        pattern: /^each player may reveal a character card from their hand and play it for free\.?$/i, // The Return of Hercules
        build: () => [eachPlayer({
            type: 'play_for_free', optional: true, target: { type: 'card_from_hand', filter: { cardType: 'character' } },
        })],
    },
    {
        // Ink Geyser. Every inkwell is exerted before any card is returned.
        pattern: /^each player exerts all the cards in their inkwell\. Then each player with more than (\d+) cards in their inkwell returns cards at random from their inkwell to their hand until they have \1 cards in their inkwell\.?$/i,
        build: m => [
            eachPlayer({ type: 'exert_inkwell', target: { type: 'all_inkwell_cards' } }),
            eachPlayer({ type: 'return_from_inkwell', downTo: Number(m[1]) }),
        ],
    },
    {
        // Water Has Memory
        pattern: /^look at the top (\d+) cards of chosen player['’]s deck\. Put one on the top of their deck and the rest on the bottom of their deck in any order\.?$/i,
        build: m => [{
            type: 'look_and_move', deckOf: { type: 'chosen_player' }, amount: Number(m[1]),
            destination: 'top', restDestination: 'bottom',
        }],
    },
    {
        pattern: /^put chosen character with Bodyguard or item into their player['’]s inkwell facedown and exerted\.?$/i, // Wipe Out!
        build: () => [{
            type: 'put_into_inkwell', exerted: true,
            target: {
                type: 'chosen_card',
                filter: { type: 'or', filters: [{ type: ['item'] }, { type: ['character'], keyword: 'Bodyguard' }], zone: 'play' },
            },
        }],
    },
    {
        // Sudden Scare
        pattern: /^put chosen opposing character into their player['’]s inkwell facedown\. That player puts the top card of their deck into their inkwell facedown\.?$/i,
        build: () => [
            { type: 'put_into_inkwell', target: { type: 'chosen_opposing_character' } },
            { type: 'for_owner_of', step: 'chosen', effect: topCardToInkwell(false) },
        ],
    },
];
