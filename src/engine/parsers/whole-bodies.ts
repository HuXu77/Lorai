import type { OutcomeCondition, OutcomeStep } from '../conditions/outcome';
import { parseCardFilter } from '../conditions/outcome';
import { GameEvent } from '../abilities/events';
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
export interface Body {
    pattern: RegExp;
    build: (m: RegExpMatchArray) => Effect[] | null;
    /** What starts it, where that is not simply the event its trigger names. */
    trigger?: { event: GameEvent; triggerFilter: any };
}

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
        // Mike Wazowski - Heroic Climber
        pattern: /^each player reveals the top card of their deck\. If it['’]s an? (.+?), they may put it into their hand\. Otherwise, put it on the bottom of their deck\.?$/i,
        build: m => {
            const filter = parseCardFilter(m[1]);
            return filter && [eachPlayer(
                { type: 'reveal_top_card' },
                when(outcome('revealed', { filter }), { type: 'put_that_card', step: 'revealed', destination: 'hand', optional: true }),
                when(outcome('moved', { none: true }), { type: 'put_that_card', step: 'revealed', destination: 'bottom' }),
            )];
        },
    },
    {
        // Madame Medusa - Diamond Lover
        pattern: /^you may deal (\d+) damage to another chosen character of yours to put the top (\d+) cards of chosen player['’]s deck into their discard\.?$/i,
        build: m => [
            { type: 'damage', amount: Number(m[1]), target: { type: 'chosen_other_character', filter: { mine: true }, upTo: true } },
            when(outcome('chosen'), { type: 'mill', amount: Number(m[2]), target: { type: 'chosen_player' } }),
        ],
    },
    {
        // Stratos - Tornado Titan
        pattern: /^gain lore equal to the number of (.+ character)s you have in play\.?$/i,
        build: m => {
            const count = parseCount(`${m[1]} you have in play`);
            return count && [{ type: 'gain_lore', amount: { type: 'per', each: 1, count } }];
        },
    },
    {
        // Zeus - Mr. Lightning Bolts. CARD_CHALLENGES comes after the damage, too late for his strength.
        trigger: { event: GameEvent.CARD_CHALLENGED, triggerFilter: { target: 'challenger', type: 'character' } },
        pattern: /^he gets \+¤ equal to the ¤ of chosen character this turn\.?$/i,
        build: () => [
            { type: 'choose', target: { type: 'chosen_character' } },
            {
                type: 'modify_stats', stat: 'strength', amount: { type: 'outcome_stat', step: 'chosen', stat: 'strength' },
                target: { type: 'self' }, duration: 'turn',
            },
        ],
    },
    {
        // Yokai - Enigmatic Inventor
        pattern: /^you may return one of your items to your hand to pay (\d+) ⬡ less for the next item you play this turn\.?$/i,
        build: m => [
            { type: 'return_to_hand', target: { type: 'chosen_item', filter: { mine: true }, upTo: true } },
            when(outcome('returned'), {
                type: 'cost_reduction', amount: Number(m[1]), target: { type: 'next_card_played', filter: { cardType: 'item' } },
            }),
        ],
    },
    {
        // The Magic Feather, Bunch of Balloons
        pattern: /^choose a (character|location) of yours\. While this item is in play, that \1 gains Evasive\.?(?: \(.*\))?$/i,
        build: m => [
            { type: 'choose', target: { type: `chosen_${m[1].toLowerCase()}`, filter: { mine: true } } },
            { type: 'grant_keyword', keyword: 'Evasive', target: { type: 'same_target' }, duration: 'while_source_in_play' },
        ],
    },
    {
        // Elsa's Ice Palace - Place of Solitude
        pattern: /^choose an exerted character\. While this location is in play, that character can['’]t ready at the start of their turn\.?$/i,
        build: () => [
            { type: 'choose', target: { type: 'chosen_character', filter: { exerted: true } } },
            { type: 'cant_ready', target: { type: 'same_target' }, duration: 'while_source_in_play' },
        ],
    },
    {
        // Hades - Looking for a Deal
        pattern: /^you may choose an opposing character\. If you do, draw (\d+) cards unless that character['’]s player puts that card on the bottom of their deck\.?$/i,
        build: m => [
            { type: 'choose', target: { type: 'chosen_opposing_character', upTo: true } },
            when(outcome('chosen'), {
                type: 'unless', ownerOf: { type: 'same_target' },
                question: `Put the chosen character on the bottom of your deck? If you don't, your opponent draws ${m[1]} cards.`,
                avoidBy: { type: 'put_on_bottom', target: { type: 'same_target' } },
                effect: { type: 'draw', amount: Number(m[1]) },
            }),
        ],
    },
    {
        // Rapunzel - Ready for Adventure
        pattern: /^until the start of your next turn, the next time they would be dealt damage they take no damage instead\.?$/i,
        build: () => [{
            type: 'prevent_next_damage', amount: 'all', target: { type: 'trigger_target' }, duration: 'next_turn_start',
        }],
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
        // Double Trouble
        pattern: /^deal (\d+) damage each to up to (\d+) chosen characters\.?$/i,
        build: m => [{
            type: 'damage', amount: Number(m[1]), target: { type: 'chosen_character', count: Number(m[2]), upTo: true },
        }],
    },
    {
        // Disastrous Sandstorm
        pattern: /^each (?:Illumineer|opponent) chooses and banishes one of their items or locations\.?$/i,
        build: () => [opponentDoes({ type: 'banish', target: { type: 'chosen_item_or_location', filter: { mine: true } } })],
    },
    {
        // Ursula's Plan
        pattern: /^each opponent chooses and exerts one of their characters\. Those characters can['’]t ready at the start of their next turn\.?$/i,
        build: () => [opponentDoes(
            { type: 'exert', target: { type: 'chosen_own_character' } },
            { type: 'cant_ready', target: { type: 'same_target' } },
        )],
    },
    {
        // The Family Scattered. Choosing the three one place at a time comes to the same.
        pattern: /^chosen opponent chooses 3 of their characters and returns one of those cards to their hand, puts one on the bottom of their deck, and puts one on the top of their deck\.?$/i,
        build: () => [opponentDoes(...['return_to_hand', 'put_on_bottom', 'put_on_top']
            .map(type => ({ type, target: { type: 'chosen_own_character' } })))],
    },
    {
        // One and Only
        pattern: /^choose a character\. Banish all other characters with the same name as that character\.?$/i,
        build: () => [
            { type: 'choose', target: { type: 'chosen_character' } },
            { type: 'banish', target: { type: 'all_characters', filter: { sameNameAs: 'chosen' } } },
        ],
    },
    {
        // Next Stop, Olympus
        pattern: /^ready chosen character\. They can['’]t quest for the rest of this turn\. The next time they challenge an?(?:other)? character this turn, gain (\d+) lore\.?$/i,
        build: m => [
            { type: 'ready', target: { type: 'chosen_character' } },
            { type: 'restriction', restriction: 'cant_quest', target: { type: 'same_target' }, duration: 'turn' },
            {
                type: 'grant_triggered_ability', target: { type: 'same_target' }, duration: 'turn',
                ability: {
                    event: GameEvent.CARD_CHALLENGES, triggerFilter: { target: 'self' }, oncePerTurn: true,
                    effects: [{ type: 'gain_lore', amount: Number(m[1]) }],
                    rawText: 'Whenever this character challenges another character, gain lore.',
                },
            },
        ],
    },
    {
        // Performance Review
        pattern: /^⟳ chosen ready character of yours to draw cards equal to that character['’]s ◊\.?$/i,
        build: () => [
            { type: 'exert', target: { type: 'chosen_character', filter: { mine: true, ready: true } } },
            { type: 'draw', amount: { type: 'outcome_stat', step: 'chosen', stat: 'lore' } },
        ],
    },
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
