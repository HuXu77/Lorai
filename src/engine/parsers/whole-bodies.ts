import type { OutcomeCondition, OutcomeStep } from '../conditions/outcome';
import { parseCardFilter } from '../conditions/outcome';
import { GameEvent } from '../abilities/events';
import { parseCount } from '../conditions/for-each';
import type { GateCondition } from '../conditions';
import { describeExactly } from './pattern-matchers';

/**
 * Texts that are matched whole and written as a few effects that already exist, for cards whose
 * wording nothing else shares. outcome-parser.ts reads the trigger or the cost in front of them.
 *
 * A step tells the next one what it did through the resolution's outcomes (conditions/outcome.ts).
 * Choosing nothing (`upTo`) is how a player declines "you may choose …", with no extra yes/no prompt.
 */
export type Effect = any;
export type Condition = OutcomeCondition | { type: 'gate'; gate: GateCondition[] };
type Trigger = { event: GameEvent; triggerFilter: any };
export interface Body {
    pattern: RegExp;
    build: (m: RegExpMatchArray) => Effect[] | null;
    /** What starts it, where that is not simply the event its trigger names. */
    trigger?: Trigger | ((parsed: any) => Trigger);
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

/** "You may" about several effects, or one that doesn't ask by itself. */
const ifYouWant = (may: unknown, ...effects: Effect[]): Effect[] => may ? [{ type: 'sequence', optional: true, effects }] : effects;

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

/** "You may do this to a card of yours. If you do, …": choosing nothing declines. */
const mineUpTo = (type: string, filter: any = {}) => ({ type, filter: { ...filter, mine: true }, upTo: true });

const playFromDiscard = (filter: any, may: unknown): Effect => ({
    type: 'play_from_discard', free: true,
    target: { type: 'chosen_card_in_discard', filter, ...(may ? { upTo: true } : {}) },
});

/** Texts that say which cards they are about, with any description. On an ability or an action. */
export const CARD_BODIES: Body[] = [
    {
        pattern: /^you may put the top card of your deck facedown under one of your characters or locations with Boost\.(?: If you do, draw (a|\d+) cards?\.)?$/i,
        build: m => [
            { type: 'put_card_under', source: 'top_of_deck', facedown: true, target: mineUpTo('chosen_permanent', { type: ['character', 'location'], keyword: 'Boost' }) },
            ...(m[1] ? [when(outcome('chosen'), { type: 'draw', amount: Number(m[1]) || 1 })] : []),
        ],
    },
    {
        pattern: /^(?:you may pay (\d+) ⬡ to )?gain lore equal to the damage on chosen opposing character\.?$/i, // Go Go Tomago
        build: m => {
            const effect = { type: 'gain_lore', amount: { type: 'stat_of_target', stat: 'damage', of: { type: 'chosen_opposing_character' } } };
            return [m[1] ? { type: 'pay_to_resolve', cost: Number(m[1]), effect, optional: true } : effect];
        },
    },
    {
        pattern: /^gain lore equal to (?:his|her|their) ¤, to a maximum of (\d+) lore\.?$/i, // Mulan - Resourceful Recruit
        build: m => [{ type: 'gain_lore', amount: { type: 'stat_of_target', stat: 'strength', of: { type: 'self' }, max: Number(m[1]) } }],
    },
    {
        pattern: /^each opponent can['’]t ready more than (\d+) of their characters at the start of their next turn\.?$/i, // Marshmallow - Cranky Climber
        build: m => [{ type: 'restriction', restriction: 'ready_at_most', target: { type: 'all_opponents' }, duration: 'next_turn', params: { count: Number(m[1]) } }],
    },
    {
        pattern: /^banish all characters with ¤ equal to or less than the ¤ (?:he|she|they) had in play\.?$/i, // Wreck-It Ralph - Raging Wrecker
        build: () => [{ type: 'banish', target: { type: 'all_characters', filter: { upToStrengthInPlay: true } } }],
    },
    {
        pattern: /^chosen player reveals their hand\.?$/i, // Copper - Hound Pup
        build: () => [{ type: 'reveal_hand', target: { type: 'chosen_player' } }],
    },
    {
        pattern: /^count the number of characters you have in play\. You pay that amount of ⬡ less for the next character you play this turn\.?$/i, // Zero to Hero
        build: () => [{
            type: 'cost_reduction', amount: { type: 'per', each: 1, count: parseCount('character you have in play') },
            target: { type: 'next_card_played', filter: { cardType: 'character' } },
        }],
    },
    {
        // Hamish, Hubert & Harris; Anna - Heir to Arendelle
        pattern: /^(?:chosen opposing character can't|choose an opposing character\. The chosen character doesn't) ready at the start of their next turn\.?$/i,
        build: () => [{ type: 'restriction', restriction: 'cant_ready', target: { type: 'chosen_opposing_character' }, duration: 'next_turn' }],
    },
    {
        pattern: /^look at the top (\d+) cards of your deck\. (?:You may reveal (?=an? |any |up to )|Reveal (?=up to ))(an?|any number of|up to (\d+)) (.+?) and put (?:it|them) in(?:to)? your hand\. Put the rest on the bottom of your deck in any order\.?$/i,
        build: m => {
            const filter = describeExactly(m[4]);
            const moveAmount = m[3] ? Number(m[3]) : /^any/i.test(m[2]) ? Number(m[1]) : 1;
            return filter && [{
                type: 'look_and_move', amount: Number(m[1]), moveAmount, optional: true, reveal: true,
                filter, destination: 'hand', restDestination: 'bottom',
            }];
        },
    },
    {
        pattern: /^look at the top (\d+) cards of your deck\. You may reveal (an? .+?) and play it for free\. Put the rest (?:on the bottom of your deck in any order|in your (discard))\.?$/i,
        build: m => {
            const filter = describeExactly(m[2]);
            return filter && [{ type: 'look_and_play', amount: Number(m[1]), filter, restDestination: m[3] ?? 'bottom' }];
        },
    },
    {
        pattern: /^(you may )?return (?:up to (\d+) )?(.+?) from your discard (?:to|into) your hand\.?$/i,
        build: m => {
            const filter = /^chosen |^this /i.test(m[3]) ? null : describeExactly(m[3]);
            return filter && [{
                type: 'return_from_discard', destination: 'hand', optional: !!m[1],
                target: {
                    type: 'chosen_card_in_discard', filter: { ...filter, mine: true },
                    ...((m[1] || m[2]) && { count: Number(m[2] ?? 1), upTo: true }),
                },
            }];
        },
    },
    {
        // Might Solve a Mystery, The Family Madrigal
        pattern: /^look at the top (\d+) cards of your deck\. You may reveal up to (\d+) (.+?) and up to (\d+) (.+?) and put them into your hand\. Put the rest on the (top|bottom) of your deck in any order\.?$/i,
        build: m => {
            const picks = [{ filter: describeExactly(m[3]), amount: Number(m[2]) }, { filter: describeExactly(m[5]), amount: Number(m[4]) }];
            return picks.every(pick => pick.filter) ? [{
                type: 'look_and_move', amount: Number(m[1]), picks, optional: true, reveal: true,
                destination: 'hand', restDestination: m[6].toLowerCase(),
            }] : null;
        },
    },
    {
        // The Cold Never Bothered Me, Héctor Rivera - Worldwide Sensation
        pattern: /^look at the top (\d+) cards of your deck\. You may reveal (an? .+?) and put it into your hand\. Put the rest into your discard\.?$/i,
        build: m => {
            const filter = describeExactly(m[2]);
            return filter && [{
                type: 'look_and_move', amount: Number(m[1]), optional: true, reveal: true, filter, destination: 'hand', restDestination: 'discard',
            }];
        },
    },
    {
        // The Boss is on a Roll
        pattern: /^look at the top (\d+) cards of your deck\. Put any number of them on the top or the bottom of your deck in any order\.?$/i,
        build: m => [{
            type: 'look_and_move', amount: Number(m[1]), moveAmount: Number(m[1]), optional: true, destination: 'bottom', restDestination: 'top',
        }],
    },
    {
        // How Far I'll Go, What Else Can I Do?, Priscilla
        pattern: /^(you may )?look at the top 2 cards of your deck\. Put one into your hand and the other into your inkwell facedown and exerted\.?$/i,
        build: m => ifYouWant(m[1], { type: 'look_and_move', amount: 2, destination: 'hand', restDestination: 'inkwell' }),
    },
    {
        // Dr. Facilier - Remarkable Gentleman
        pattern: /^you may look at the top 2 cards of your deck\. Put one on the top of your deck and the other on the bottom\.?$/i,
        build: () => ifYouWant('you may ', { type: 'scry', amount: 2, mode: 'one_top_rest_bottom' }),
    },
    {
        // Cinderella - Unintentional Icon
        pattern: /^(you may )?look at the top 2 cards of your deck\. Put one on either the top or the bottom of your deck and the other into your inkwell facedown and exerted\.?$/i,
        build: m => ifYouWant(m[1],
            { type: 'look_and_move', amount: 2, destination: 'inkwell', restDestination: 'top' },
            { type: 'look_and_move_to_top_or_bottom', amount: 1, source: 'deck' }),
    },
    {
        // The Queen - Mirror Seeker, Pascal - Inquisitive Pet
        pattern: /^(you may )?look at the top (\d+) cards of your deck and put them back in any order\.?$/i,
        build: m => ifYouWant(m[1], { type: 'look_and_move', amount: Number(m[2]), picks: [], restDestination: 'top' }),
    },
    {
        // Hen Wen's Visions
        pattern: /^look at the top (\d+) cards of your deck\. Put (?:1|one) on the top of your deck and the rest on the bottom(?: of your deck)? in any order\.?$/i,
        build: m => [{ type: 'look_and_move', amount: Number(m[1]), destination: 'top', restDestination: 'bottom' }],
    },
    {
        // Sulley & Boo - Scare Buddies
        pattern: /^you may play those characters from your discard for free\.?$/i,
        build: () => [{
            type: 'play_that_card', target: { type: 'card_put_under_this_turn', filter: { cardType: 'character' } }, from: 'discard', optional: true,
        }],
    },
    {
        // Zipper - Big Helper
        pattern: /^you may add (?:his|her|their) ⛉ to another chosen character['’]s ¤ this turn\.?$/i,
        build: () => [{
            type: 'modify_stats', stat: 'strength', amount: { type: 'attribute_of_self', attribute: 'willpower' }, duration: 'turn',
            target: { type: 'chosen_character', filter: { excludeSelf: true }, upTo: true },
        }],
    },
    {
        // Everything Else Is Obsolete
        pattern: /^look at the top 3 cards of your deck\. Put one into your inkwell facedown and exerted, one on the top of your deck, and one on the bottom of your deck\.?$/i,
        build: () => [{
            type: 'look_and_move', amount: 3, picks: [{ amount: 1, destination: 'inkwell' }, { amount: 1, destination: 'top' }], restDestination: 'bottom',
        }],
    },
    {
        pattern: /^look at the top card of your deck\. Put that card on either the top or the bottom of your deck\.?$/i, // Duchess
        build: () => [{ type: 'look_and_move_to_top_or_bottom', amount: 1, source: 'deck' }],
    },
    {
        // Kida - Creative Thinker
        pattern: /^look at the top 2 cards of your deck\. Put one into your inkwell facedown and exerted and the other on the top of your deck\.?$/i,
        build: () => [{ type: 'look_and_move', amount: 2, destination: 'inkwell', restDestination: 'top' }],
    },
    {
        // Pete - Ghost of Christmas Future
        pattern: /^look at a number of cards from the top of your deck equal to the number of cards under (?:him|her)\. Put one into your hand and put the rest on the bottom of your deck in any order\.?$/i,
        build: () => [{
            type: 'look_and_move', amount: { type: 'per', each: 1, count: { of: 'cards_under' } }, destination: 'hand', restDestination: 'bottom',
        }],
    },
    {
        // Shepherd's Journal
        pattern: /^(you may )?look at the top card of your deck\. Put it on either the top of your deck or into your discard\.?$/i,
        build: m => [{ type: 'look_at_top_and_choose_placement', destinations: ['top', 'discard'], ...(m[1] && { optional: true }) }],
    },
    {
        // The Islands I Pulled From the Sea, Don't Be Nervous
        pattern: /^(you may )?search your deck for (.+?), reveal that card to all players, and put it into your hand\. Then, shuffle your deck\.?$/i,
        build: m => search(m, 'hand'),
    },
    {
        // Dash Parr - Super Fast
        pattern: /^you may reveal the top card of your deck\. If you do, you may play it\. Otherwise, put it into your discard\.?$/i,
        build: () => [{
            type: 'sequence', optional: true,
            effects: [
                { type: 'reveal_top_card' },
                { type: 'play_that_card', step: 'revealed', pay: true, optional: true },
                when(outcome('played', { none: true }), { type: 'put_that_card', step: 'revealed', destination: 'discard' }),
            ],
        }],
    },
    {
        pattern: /^(you may )?put the top (?:(\d+) cards|card) of your deck into your discard\.?$/i, // Dale, Remote Inklands
        build: m => [{ type: 'mill', amount: Number(m[2] ?? 1), ...(m[1] && { optional: true }) }],
    },
    {
        pattern: /^(you may )?exert all cards in your inkwell\.?$/i, // Sulley - Protective Monster
        build: m => [{ type: 'exert_inkwell', target: { type: 'all_inkwell_cards' }, ...(m[1] && { optional: true }) }],
    },
    {
        pattern: /^(you may )?put (?:(?:a|any) card|(all) cards) from your hand into your inkwell facedown( and exerted)?\.?$/i, // Tipo, Fishbone Quill, HeiHei
        build: m => [{
            type: 'put_into_inkwell', exerted: !!m[3],
            target: m[2] ? { type: 'all_cards', filter: { zone: 'hand', mine: true } }
                : { type: 'chosen_card', filter: { zone: 'hand', mine: true }, ...(m[1] && { upTo: true }) },
        }],
    },
    {
        // Ursula - Deal Maker, All Funned Out
        pattern: /^put chosen character of yours into your inkwell facedown and exerted\.?$/i,
        build: () => [{ type: 'put_into_inkwell', target: { type: 'chosen_character', filter: { mine: true } }, exerted: true }],
    },
    {
        // Jiminy Cricket - Ghost of Christmas Past
        pattern: /^you may put a card from your discard into your inkwell facedown and exerted\.?$/i,
        build: () => [{ type: 'put_into_inkwell', target: mineUpTo('chosen_card_in_discard'), exerted: true }],
    },
    {
        // Kida - Crystal Scion
        pattern: /^each player may put up to (\d+) cards from their discard into their inkwell facedown and exerted\.?$/i,
        build: m => [eachPlayer({
            type: 'put_into_inkwell', target: { ...mineUpTo('chosen_card_in_discard'), count: Number(m[1]) }, exerted: true,
        })],
    },
    {
        // Laugh Canister
        pattern: /^put the top card of your deck into your inkwell facedown and exerted\. Chosen opponent may put the top card of their deck into their inkwell facedown and exerted\.?$/i,
        build: () => [topCardToInkwell(true), opponentDoes({
            ...topCardToInkwell(true), optional: true, prompt: 'Put the top card of your deck into your inkwell facedown and exerted?',
        })],
    },
    {
        // Most Everyone's Mad Here
        pattern: /^gain lore equal to the damage on chosen character, then banish them\.?$/i,
        build: () => [
            { type: 'choose', target: { type: 'chosen_character' } },
            { type: 'gain_lore', amount: { type: 'outcome_stat', step: 'chosen', stat: 'damage' } },
            { type: 'banish', target: { type: 'same_target' } },
        ],
    },
    {
        // Magica De Spell - The Midas Touch
        pattern: /^gain lore equal to the cost of one of your items in play\.?$/i,
        build: () => [
            { type: 'choose', target: { type: 'chosen_item', filter: { mine: true } } },
            { type: 'gain_lore', amount: { type: 'outcome_stat', step: 'chosen', stat: 'cost' } },
        ],
    },
    {
        // Alice - Tea Alchemist
        pattern: /^exert chosen opposing character and all other opposing characters with the same name\.?$/i,
        build: () => [
            { type: 'exert', target: { type: 'chosen_opposing_character' } },
            { type: 'exert', target: { type: 'all_opposing_characters', filter: { sameNameAs: 'chosen' } } },
        ],
    },
    {
        // Magica De Spell - Thieving Sorceress
        pattern: /^return chosen item with cost equal to or less than this character's ¤ to its player's hand\.?$/i,
        build: () => [{ type: 'return_to_hand', target: { type: 'chosen_item', filter: { upToOwnStrength: true } } }],
    },
    {
        // Pocahontas - Following the Wind
        pattern: /^gain lore equal to another chosen exerted character's ◊\.?$/i,
        build: () => [
            { type: 'choose', target: { type: 'chosen_character', filter: { exerted: true, excludeSelf: true } } },
            { type: 'gain_lore', amount: { type: 'outcome_stat', step: 'chosen', stat: 'lore' } },
        ],
    },
    {
        pattern: /^each player may draw a card\.?$/i, // Amethyst Chromicon, Donald Duck - Perfect Gentleman
        build: () => [{ type: 'draw', amount: 1, target: { type: 'all_players' }, optional: true }],
    },
    {
        pattern: /^you may put that card into your inkwell facedown and exerted\.?$/i, // Motunui - Island Paradise
        build: () => [{ type: 'put_into_inkwell', target: { type: 'trigger_card' }, exerted: true, optional: true }],
    },
    {
        pattern: /^you may reveal an? (.+? card) in your hand to gain (\d+) lore\.?$/i, // Mirabel Madrigal - Curious Child
        build: m => {
            const filter = parseCardFilter(m[1]);
            return filter && [
                { type: 'choose', as: 'revealed', target: mineUpTo('chosen_card', { zone: 'hand', ...filter }) },
                when(outcome('revealed'), { type: 'gain_lore', amount: Number(m[2]) }),
            ];
        },
    },
    {
        // If I Didn't Have You. There is one other player.
        pattern: /^you and another chosen player each draw (\d+) cards\.?$/i,
        build: m => [{ type: 'draw', amount: Number(m[1]) }, opponentDoes({ type: 'draw', amount: Number(m[1]) })],
    },
    {
        pattern: /^put this card from your discard on the bottom of your deck\.?$/i, // Merlin - Envisioning the Future
        build: () => [{ type: 'put_that_card', step: 'self', from: 'discard', destination: 'bottom' }],
    },
    {
        pattern: /^you may draw a card from the bottom of your deck\.?$/i, // Merlin - Envisioning the Future
        build: () => [{ type: 'draw_from_bottom', optional: true }],
    },
    {
        // Bouncing Ducky - Sid's Toy
        pattern: /^put all (.+? cards) from your discard on the bottom of your deck in any order\.?$/i,
        build: m => {
            const filter = describeExactly(m[1]);
            return filter && [{ type: 'discard_to_deck_bottom', amount: 'all', filter: { ...filter, mine: true } }];
        },
    },
    {
        // Kristoff - Icy Explorer
        pattern: /^you may put a card from chosen player['’]s discard on the bottom of their deck\.?$/i,
        build: () => [{ type: 'discard_to_deck_bottom' }],
    },
    {
        // It Calls Me
        pattern: /^choose up to (\d+) cards from chosen opponent['’]s discard and shuffle them into their deck\.?$/i,
        build: m => [{ type: 'opponent_discard_to_deck_bottom', amount: Number(m[1]), upTo: true, shuffle: true }],
    },
    {
        // Blast from Your Past
        pattern: /^name a card\. Return all character cards with that name from your discard to your hand\.?$/i,
        build: () => [{ type: 'name_and_return' }],
    },
    {
        // Can't Hold It Back Anymore
        pattern: /^exert chosen opposing character\. Move all damage counters from all other characters to that character\.?$/i,
        build: () => [
            { type: 'exert', target: { type: 'chosen_opposing_character' } },
            {
                type: 'move_damage', amount: 'all', to: { type: 'outcome', step: 'chosen' },
                from: { type: 'all_characters', filter: { damaged: true } },
            },
        ],
    },
    {
        // Bibbidi Bobbidi Boo
        pattern: /^return chosen character of yours to your hand to play a character with the same cost or less for free\.?$/i,
        build: () => [
            { type: 'return_to_hand', target: { type: 'chosen_character', filter: { mine: true } } },
            { type: 'play_up_to_cost_of', step: 'returned', filter: { cardType: 'character' } },
        ],
    },
    {
        // Vine Pod
        pattern: /^banish chosen character of yours\. You may play a character with the same name as that character for free\.?$/i,
        build: () => [
            { type: 'banish', target: { type: 'chosen_character', filter: { mine: true } } },
            { type: 'play_up_to_cost_of', step: 'banished', sameName: true, filter: { cardType: 'character' }, may: true },
        ],
    },
    {
        // The Robot Queen
        pattern: /^you may pay (\d+) ⬡ and banish this item to deal (\d+) damage to chosen character\.?$/i,
        build: m => [{
            type: 'pay_to_resolve', cost: Number(m[1]), optional: true,
            effect: {
                type: 'sequence',
                effects: [
                    { type: 'banish', target: { type: 'self' } },
                    when(outcome('banished'), { type: 'damage', amount: Number(m[2]), target: { type: 'chosen_character' } }),
                ],
            },
        }],
    },
    {
        // Belle - Mechanic Extraordinaire
        pattern: /^you may put up to (\d+) item cards from your discard on the bottom of your deck to gain (\d+) lore for each item card moved this way\.?$/i,
        build: m => [
            { type: 'put_on_bottom', target: { ...mineUpTo('chosen_card_in_discard', { cardType: 'item' }), count: Number(m[1]) } },
            { type: 'gain_lore', amount: { type: 'per', each: Number(m[2]), count: { of: 'outcome', step: 'chosen' } } },
        ],
    },
    {
        // Aladdin & Genie - Mischievous Pals
        pattern: /^you may put any number of cards from your hand on the bottom of your deck in any order\. If you do, draw that number of cards plus (\d+)\.?$/i,
        build: m => [
            { type: 'put_from_hand_to_deck', amount: 'any', destination: 'bottom' },
            when(outcome('moved'),
                { type: 'draw', amount: { type: 'outcome_amount', step: 'moved' } }, { type: 'draw', amount: Number(m[1]) }),
        ],
    },
    {
        // Containment Unit
        pattern: /^choose a character\. They can['’]t challenge or quest while this item is in play\.?$/i,
        build: () => [
            { type: 'choose', target: { type: 'chosen_character' } },
            { type: 'restriction', restriction: 'cant_challenge_or_quest', target: { type: 'same_target' }, duration: 'while_source_in_play' },
        ],
    },
    {
        // Eeyore - In the Way. There is one opposing player.
        pattern: /^for each opposing player, you may choose a character of theirs\. They can['’]t ready at the start of their next turn\.?$/i,
        build: () => [{ type: 'cant_ready', target: { type: 'chosen_opposing_character', upTo: true }, duration: 'next_turn_start' }],
    },
    {
        // Kuzco - Impulsive Llama
        pattern: /^each opponent chooses one of their characters and puts that card on the bottom of their deck\. Then, each opponent may draw a card\.?$/i,
        build: () => [
            opponentDoes({ type: 'put_on_bottom', target: { type: 'chosen_own_character' } }),
            opponentDoes({ type: 'draw', amount: 1, optional: true }),
        ],
    },
    {
        // Goofy - Groundbreaking Chef
        pattern: /^you may remove up to (\d+) damage from each of your other characters\. Ready each character you removed damage from this way\.?$/i,
        build: m => [{
            type: 'sequence', optional: true,
            effects: [
                { type: 'heal', amount: Number(m[1]), target: { type: 'all_characters', filter: { mine: true, other: true, damaged: true } } },
                { type: 'ready', target: { type: 'outcome', step: 'healed' } },
            ],
        }],
    },
    {
        // Scrooge McDuck - Reformed Ebenezer
        pattern: /^you may put a card from the top of your deck facedown under each of your other characters\. If you do, those characters gain Ward until the start of your next turn\.?$/i,
        build: () => [{
            type: 'sequence', optional: true,
            effects: [
                { type: 'put_top_card_under', target: { type: 'all_characters', filter: { mine: true, other: true } } },
                { type: 'grant_keyword', keyword: 'Ward', target: { type: 'same_target' }, duration: 'until_next_turn_start' },
            ],
        }],
    },
    {
        // Ursula - Deceiver of All
        pattern: /^you may play that song again from your discard for free\. If you do, put that card on the bottom of your deck instead of into your discard\.?$/i,
        build: () => [
            { type: 'play_from_discard', target: { type: 'sung_song' }, free: true, optional: true, destination: 'bottom' },
        ],
    },
    {
        pattern: /^(you may )?play (an? .+?) from your discard for free\.?$/i,
        build: m => {
            const filter = describeExactly(m[2]);
            return filter && [playFromDiscard(filter, m[1])];
        },
    },
    {
        // Prince John - Gold Lover, Fergus - Outpost Builder
        pattern: /^(you may )?play (an? .+?) from your hand or discard( with .+?)? for free(, exerted)?\.?$/i,
        build: m => {
            const filter = describeExactly(m[2] + (m[3] ?? ''));
            return filter && [{ type: 'play_from_hand_or_discard', filter, optional: !!m[1], exerted: !!m[4] }];
        },
    },
    {
        pattern: /^you may play (an? card with .+?) for free\.?$/i, // Woody & Buzz Lightyear - Best Buddies
        build: m => {
            const filter = describeExactly(m[1]);
            return filter && [{ type: 'play_for_free', optional: true, target: { type: 'card_from_hand', filter } }];
        },
    },
];

/** The same texts in the middle of an ability: in a mode of "choose one", or with a sentence after it. */
export function parseCardBody(text: string): Effect[] | null {
    for (const { pattern, build } of CARD_BODIES) {
        const m = text.replace(/^then,? /i, '').match(pattern);
        if (m) return build(m);
    }
    return null;
}

/** What follows a trigger or a cost. */
export const ABILITY_BODIES: Body[] = [
    {
        // Darkwing Duck - Dashing Gadgeteer
        pattern: /^you may put (an? .+?) from your discard on the bottom of your deck\. If you do, you may play (an? .+?) from your discard for free\.?$/i,
        build: m => {
            const [moved, played] = [describeExactly(m[1]), describeExactly(m[2])];
            return moved && played && [
                { type: 'discard_to_deck_bottom', filter: { ...moved, mine: true } },
                when(outcome('moved'), playFromDiscard(played, true)),
            ];
        },
    },
    {
        // Syndrome - Out for Revenge
        pattern: /^return (an? .+?) from your discard to your hand\. Then, you may play or shift (an? .+?) for free\.?$/i,
        build: m => {
            const [returned, played] = [describeExactly(m[1]), describeExactly(m[2])];
            return returned && played && [
                { type: 'return_from_discard', destination: 'hand', target: { type: 'chosen_card_in_discard', filter: { ...returned, mine: true } } },
                { type: 'play_for_free', optional: true, shift: 'may', target: { type: 'card_from_hand', filter: played } },
            ];
        },
    },
    {
        // Morgana Macawber - Reformed Spellcaster. Her other characters are whoever is not chosen.
        pattern: /^you may choose an opposing character and move (\d+) damage from each other character to them\.?$/i,
        build: m => [{
            type: 'move_damage', amount: Number(m[1]), from: { type: 'all_characters', filter: { damaged: true } },
            to: { type: 'chosen_opposing_character', upTo: true },
        }],
    },
    {
        // Retro Evolution Device
        pattern: /^play (an? .+?) with cost up to (\d+) more than the banished character for free\.?$/i,
        build: m => {
            const filter = describeExactly(m[1]);
            return filter && [{ type: 'play_up_to_cost_of', step: 'banished', more: Number(m[2]), filter }];
        },
    },
    {
        // Ursula - Voice Stealer
        pattern: /^exert chosen opposing ready character\. Then, you may play (an? .+?) with cost equal to or less than the exerted character's cost for free\.?$/i,
        build: m => {
            const filter = describeExactly(m[1]);
            return filter && [
                { type: 'exert', target: { type: 'chosen_opposing_character', filter: { ready: true } } },
                { type: 'play_up_to_cost_of', step: 'chosen', filter, may: true },
            ];
        },
    },
    {
        // Boo - Energetic Child: before any damage is dealt, so not at CARD_CHALLENGES
        trigger: parsed => ({ event: GameEvent.CARD_CHALLENGED, triggerFilter: { ...parsed.triggerFilter?.target, target: 'challenger' } }),
        pattern: /^banish that character\.?$/i,
        build: () => [{ type: 'banish', target: { type: 'trigger_target' } }],
    },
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
        // Christopher Robin - Hunny Sage
        pattern: /^(you may )?search your deck for (.+?), reveal it, and put it in(?:to)? your hand\. If you do, shuffle your deck\.?$/i,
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
        // Mad Hatter - Eccentric Host, Bruno Madrigal - Seeing the Future
        pattern: /^you may look at the top card of chosen player['’]s deck\. Put it on (?:top of their deck or into their (discard)|either the top or the bottom of their deck)\.?$/i,
        build: m => [{
            type: 'look_at_top_and_choose_placement', target: { type: 'chosen_player' },
            destinations: ['top', m[1] ? 'discard' : 'bottom'], optional: true,
        }],
    },
    {
        // The Fates - Only One Eye: seen, and left where it is
        pattern: /^look at the top card of each opponent['’]s deck\.?$/i,
        build: () => [{ type: 'look_at_top_and_choose_placement', target: { type: 'all_opponents' }, destinations: ['top'] }],
    },
    {
        // Diablo - Faithful Pet, Aurelian Gyrosensor, Daisy Duck - Sapphire Champion
        pattern: /^(you may )?look at the top card of your deck\. Put it on either the top or the bottom of your deck\.?$/i,
        build: m => [{ type: 'look_at_top_and_choose_placement', destinations: ['top', 'bottom'], ...(m[1] && { optional: true }) }],
    },
    {
        // Yokai - Scientific Supervillain. Strength below 0 counts as 0.
        pattern: /^draw a card for each opposing character with 0 ¤\.?$/i,
        build: () => [{ type: 'draw', amount: { type: 'per', each: 1, count: parseCount('opposing character with 0 ¤ or less') } }],
    },
    {
        pattern: /^look at chosen opponent['’]s hand\.?$/i, // Madam Mim - Nosy Neighbor
        build: () => [{ type: 'reveal_hand', target: { type: 'chosen_opponent' } }],
    },
    {
        // Minnie Mouse - Urban Visionary
        pattern: /^you may look at the cards in your inkwell and then you may return one to your hand\. If you do either, exert all cards in your inkwell\.?$/i,
        build: () => ifYouWant(true, { type: 'return_from_inkwell', chosen: true }, { type: 'exert_inkwell', target: { type: 'all_inkwell_cards' } }),
    },
    {
        // Rapunzel - Outgoing Artist
        pattern: /^you may choose another character and reveal a character card in your hand\. If they have the same name, draw a card\.?$/i,
        build: () => [
            { type: 'choose', target: { type: 'chosen_character', filter: { excludeSelf: true }, upTo: true } },
            when(outcome('chosen'),
                { type: 'choose', as: 'revealed', target: mineUpTo('chosen_card', { zone: 'hand', cardType: 'character' }) },
                when(outcome('revealed', { sameNameAs: 'chosen' }), { type: 'draw', amount: 1 })),
        ],
    },
    {
        // Merlin's Wand
        pattern: /^you pay (\d+) ⬡ less for the next card you play with that name this turn\.?$/i,
        build: m => [{ type: 'cost_reduction', amount: Number(m[1]), target: { type: 'next_card_played', filter: { sameNameAs: 'revealed' } } }],
    },
    {
        // Aurora - Delightful Musician
        pattern: /^return an? (\w+ card) you played this turn( with cost \d+ or less)? from your discard to your hand\.?$/i,
        build: m => [{
            type: 'return_from_discard', destination: 'hand',
            target: { type: 'chosen_card_in_discard', filter: { ...describeExactly(m[1] + (m[2] ?? '')), mine: true, playedThisTurn: true } },
        }],
    },
    {
        pattern: /^you may play this card from your discard for free\.?$/i, // The Torn Corner
        build: () => [{ type: 'play_from_discard', target: { type: 'self' }, free: true, optional: true }],
    },
    {
        // Thomas O'Malley - Savvy Vagabond
        pattern: /^each player reveals the top card of their deck\. Put the card with the highest cost revealed this way, or each card tied for highest cost, into its player['’]s hand\. Put the rest on the bottom of their players['’] decks\.?$/i,
        build: () => [
            { type: 'reveal_top_card', everyone: true },
            { type: 'put_that_card', step: 'revealed', which: 'highest_cost', destination: 'hand' },
            { type: 'put_that_card', step: 'revealed', which: 'rest', destination: 'bottom' },
        ],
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
        // Madame Medusa - Deceiving Partner
        pattern: /^you may deal (\d+) damage to another chosen character of yours to return chosen (character with .+?) to their player['’]s hand\.?$/i,
        build: m => {
            const filter = describeExactly(m[2]);
            return filter && [
                { type: 'damage', amount: Number(m[1]), target: { type: 'chosen_other_character', filter: { mine: true }, upTo: true } },
                when(outcome('chosen'), { type: 'return_to_hand', target: { type: 'chosen_character', filter } }),
            ];
        },
    },
    {
        // Dumbo - Ninth Wonder of the Universe
        pattern: /^draw a card and gain (\d+) lore\.?$/i,
        build: m => [{ type: 'draw', amount: 1 }, { type: 'gain_lore', amount: Number(m[1]) }],
    },
    {
        // Obscurosphere
        pattern: /^your characters gain (\w+) until the start of your next turn\.?$/i,
        build: m => [{
            type: 'grant_keyword', keyword: m[1], duration: 'until_next_turn_start', target: { type: 'all_characters', filter: { mine: true } },
        }],
    },
    {
        // Detective's Badge
        pattern: /^chosen character gains Resist \+(\d+) and the (\w+) classification until the start of your next turn\.?$/i,
        build: m => [
            { type: 'grant_keyword', keyword: 'Resist', amount: Number(m[1]), duration: 'until_next_turn_start', target: { type: 'chosen_character' } },
            { type: 'add_subtype', subtype: m[2], duration: 'next_turn_start', target: { type: 'same_target' } },
        ],
    },
    {
        // DunBroch Family Tapestry
        pattern: /^each player shuffles all (\w+) cards from their discard into their deck\.?$/i,
        build: m => [eachPlayer({ type: 'shuffle_from_discard', filter: { cardType: m[1].toLowerCase() } })],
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
        // Lady Tremaine - Sinister Socialite, Max Goof - Chart Topper
        pattern: /^you may play (an? .+?) from your discard for free, then put (?:it|that action card) on the bottom of your deck instead of into your discard\.?$/i,
        build: m => {
            const filter = describeExactly(m[1]);
            return filter && [{ ...playFromDiscard(filter, true), destination: 'bottom' }];
        },
    },
    {
        // Pedro Madrigal - Family Patriarch
        pattern: /^you may remove up to (\d+) damage from (?:him|her|this character)\.?$/i,
        build: m => [{ type: 'heal', amount: Number(m[1]), target: { type: 'self' }, optional: true }],
    },
    {
        // Pocahontas - Peacekeeper
        pattern: /^characters can['’]t challenge until the start of your next turn\.?$/i,
        build: () => [{
            type: 'restriction', restriction: 'cant_challenge', target: { type: 'all_characters' }, duration: 'next_turn_start',
            includesLater: 'all',
        }],
    },
    {
        // Kenai - Protective Brother
        pattern: /^you may ready another chosen character of yours and remove all damage from them\.?$/i,
        build: () => [
            { type: 'ready', target: mineUpTo('chosen_character', { excludeSelf: true }) },
            { type: 'heal', amount: 99, target: { type: 'same_target' } },
        ],
    },
    {
        // Simba - Pride Protector
        pattern: /^you may ready your other characters\.?$/i,
        build: () => [{ type: 'ready', target: { type: 'all_characters', filter: { mine: true, other: true } }, optional: true }],
    },
    {
        // Cinderella - Dream Come True
        pattern: /^you may put a card from your hand into your inkwell facedown to draw a card\.?$/i,
        build: () => [
            { type: 'put_into_inkwell', target: mineUpTo('chosen_card', { zone: 'hand' }) },
            when(outcome('chosen'), { type: 'draw', amount: 1 }),
        ],
    },
    {
        // Sid Phillips - Toy Surgeon
        pattern: /^you may banish another chosen character of yours\. If you do, each opponent chooses and banishes one of their characters\.?$/i,
        build: () => [
            { type: 'banish', target: mineUpTo('chosen_character', { excludeSelf: true }) },
            when(outcome('banished'), opponentDoes({ type: 'banish', target: { type: 'chosen_own_character' } })),
        ],
    },
    {
        // Source of the Vine
        pattern: /^you gain (\d+) lore unless their player pays (\d+) ⬡\.?$/i,
        build: m => [{
            type: 'unless', ownerOf: { type: 'trigger_card' }, ink: Number(m[2]), effect: { type: 'gain_lore', amount: Number(m[1]) },
        }],
    },
    {
        // Mr. Litwak - Arcade Owner, Abby Park - Over the Top
        pattern: /^you may ready this character\. (?:If you do, )?(?:he|she|they) can['’]t quest or challenge for the rest of this turn\.?$/i,
        build: () => [
            { type: 'ready', target: { type: 'self' }, optional: true },
            { type: 'restriction', restriction: 'cant_challenge_or_quest', target: { type: 'self' }, duration: 'turn' },
        ],
    },
    {
        // Alien - True Believer
        pattern: /^return another character card named ([A-Z]\w+) from your discard to your hand\.?$/,
        build: m => [{
            type: 'return_from_discard', destination: 'hand',
            target: { type: 'card_in_discard', filter: { cardType: 'character', name: m[1], mine: true, excludeSelf: true } },
        }],
    },
    {
        // Fergus - Outpost Builder. The hand is offered first.
        pattern: /^you may play a location from your hand or discard with cost (\d+) or less for free\.?$/i,
        build: m => {
            const filter = { cardType: 'location', maxCost: Number(m[1]) };
            return [
                { type: 'play_for_free', optional: true, target: { type: 'card_from_hand', filter } },
                when(outcome('played', { none: true }),
                    { type: 'play_from_discard', free: true, target: { type: 'chosen_card_in_discard', filter, upTo: true } }),
            ];
        },
    },
    {
        // Rapunzel & Flynn Rider - Unlikely Pair
        pattern: /^you may play that character from your discard\.?$/i,
        build: () => [{ type: 'play_from_discard', target: { type: 'trigger_card' }, optional: true }],
    },
    {
        // Bambi - Ethereal Fawn, Russell - Finding Adventure
        pattern: /^reveal (?:a number of cards from the top of your deck equal to the number of cards under (?:him|her)|the top (\d+) cards of your deck)\. Put (?:all )?revealed character cards into your hand\. Put the rest on the bottom of your deck in any order\.?$/i,
        build: m => [{
            type: 'look_and_move', amount: m[1] ? Number(m[1]) : { type: 'per', each: 1, count: { of: 'cards_under' } }, moveAmount: 'all', reveal: true,
            filter: { cardType: 'character' }, destination: 'hand', restDestination: 'bottom',
        }],
    },
];

/** Whole texts of actions. */
export const ACTION_BODIES: Body[] = [
    {
        // Shed Your Weary Load
        pattern: /^chosen opponent reveals their hand and discards each non-character card revealed this way\.?$/i,
        build: () => [{ type: 'opponent_reveal_and_discard', filter: { cardType: 'non_character' }, amount: 'all' }],
    },
    {
        // Un Poco Loco
        pattern: /^choose (\d+) characters of yours\. If one of them is cost (\d+) or less, return both to your hand\.?$/i,
        build: m => [
            { type: 'choose', target: { type: 'chosen_character', filter: { mine: true }, count: Number(m[1]) } },
            when(outcome('chosen', { filter: { maxCost: Number(m[2]) } }), { type: 'return_to_hand', target: { type: 'same_target' } }),
        ],
    },
    {
        // Remember Me
        pattern: /^for the rest of this turn, you may play characters from your discard\. If you do, they enter play exerted and you can['’]t play characters with the same name as characters you played this way this turn\.?$/i,
        build: () => [{ type: 'play_from_discard_permission', filter: { cardType: 'character' }, entersExerted: true, oncePerName: true }],
    },
    {
        // Do You Want to Build A Snowman? "You" is whoever plays it: the opponent's opponent.
        pattern: /^chosen opponent chooses (YES!) or (NO!): • YES! You gain (\d+) lore\. • NO! They choose a character of theirs and put that card on the bottom of their deck\.?$/i,
        build: m => [opponentDoes({
            type: 'choose_one',
            options: [
                { text: `${m[1]} Your opponent gains ${m[3]} lore.`, effects: [opponentDoes({ type: 'gain_lore', amount: Number(m[3]) })] },
                {
                    text: `${m[2]} Put a character of yours on the bottom of your deck.`,
                    effects: [{ type: 'put_on_bottom', target: { type: 'chosen_own_character' } }],
                },
            ],
        })],
    },
    {
        // Colors of the Wind
        pattern: /^each player reveals the top card of their deck\. Draw a card for each (different ink (?:type of|symbol on) cards revealed this way)\.?$/i,
        build: m => [
            { type: 'reveal_top_card', everyone: true },
            { type: 'draw', amount: { type: 'per', each: 1, count: parseCount(m[1]) } },
        ],
    },
    {
        pattern: /^each player puts the top (\d+) cards of their deck into their inkwell facedown and exerted\.?$/i, // Friend Like Me
        build: m => [eachPlayer({ type: 'put_into_inkwell', target: 'top_of_deck', amount: Number(m[1]), exerted: true })],
    },
    {
        // Fantastical and Magical
        pattern: /^for each character that sang this song, draw a card and gain (\d+) lore\.?$/i,
        build: m => [{
            type: 'for_each', variable: 'singer', in: { type: 'singing_characters' },
            effect: { type: 'sequence', effects: [{ type: 'draw', amount: 1 }, { type: 'gain_lore', amount: Number(m[1]) }] },
        }],
    },
    {
        // Heads Held High, Ever as Before
        pattern: /^remove up to (\d+) damage from any number of chosen characters\.?(?: All opposing characters get -(\d+) ¤ this turn\.?)?$/i,
        build: m => [
            { type: 'heal', amount: Number(m[1]), target: { type: 'chosen_character', filter: { damaged: true }, count: 99, upTo: true } },
            ...(m[2] ? [{ type: 'modify_stats', stat: 'strength', amount: -Number(m[2]), target: { type: 'all_opposing_characters' }, duration: 'turn' }] : []),
        ],
    },
    {
        // I'm Never Not by Your Side
        pattern: /^remove up to (\d+) damage total from any number of your characters\. You gain 1 lore for each 1 damage removed this way\.?$/i,
        build: m => [
            { type: 'heal_total', amount: Number(m[1]), filter: { mine: true } },
            { type: 'gain_lore', amount: { type: 'per', each: 1, count: parseCount('1 damage removed this way') } },
        ],
    },
    {
        // I've Got a Dream
        pattern: /^ready chosen character of yours at a location\. They can['’]t quest for the rest of this turn\. Gain lore equal to that location['’]s ◊\.?$/i,
        build: () => [
            { type: 'ready', target: { type: 'chosen_character', filter: { mine: true, at_location: true } } },
            { type: 'restriction', restriction: 'cant_quest', target: { type: 'same_target' }, duration: 'turn' },
            { type: 'gain_lore', amount: { type: 'outcome_stat', step: 'chosen', stat: 'lore', of: 'location' } },
        ],
    },
    {
        // Keep the Ancient Ways
        pattern: /^opponents can['’]t play actions or items until the start of your next turn\.?$/i,
        build: () => ['cant_play_actions', 'cant_play_items'].map(restriction =>
            ({ type: 'restriction', restriction, target: { type: 'all_opponents' }, duration: 'until_source_next_start' })),
    },
    {
        // We'll Save Our Village
        pattern: /^your characters and locations gain Resist \+(\d+) until the start of your next turn\.?$/i,
        build: m => ['all_characters', 'your_locations'].map(type => ({
            type: 'grant_keyword', keyword: 'Resist', amount: Number(m[1]), target: { type, filter: { mine: true } }, duration: 'until_next_turn_start',
        })),
    },
    {
        // Everybody's Got a Weakness
        pattern: /^move (\d+) damage counter from each damaged character you have in play to chosen opposing character\. Draw a card for each damage counter moved this way\.?$/i,
        build: m => [
            {
                type: 'move_damage', amount: Number(m[1]), from: { type: 'all_characters', filter: { mine: true, damaged: true } },
                to: { type: 'chosen_opposing_character' },
            },
            { type: 'draw', amount: { type: 'per', each: 1, count: { of: 'outcome', step: 'damage_moved' } } },
        ],
    },
    {
        // Nothing We Won't Do
        pattern: /^ready all your characters\. For the rest of this turn, they take no damage from challenges and can['’]t quest\.?$/i,
        build: () => [
            { type: 'ready', target: { type: 'your_characters' } },
            ...['no_damage_from_challenges', 'cant_quest']
                .map(restriction => ({ type: 'restriction', restriction, target: { type: 'same_target' }, duration: 'turn' })),
        ],
    },
    {
        // Bestow a Gift, Making Magic
        pattern: /^move (\d+) damage counter from chosen character to chosen opposing character\.( Draw a card\.)?$/i,
        build: m => [
            { type: 'move_damage', amount: Number(m[1]), from: { type: 'chosen_character' }, to: { type: 'chosen_opposing_character' } },
            ...(m[2] ? [{ type: 'draw', amount: 1 }] : []),
        ],
    },
    {
        // Heal What Has Been Hurt, Healing Touch
        pattern: /^remove up to (\d+) damage from chosen character\. Draw a card\.$/i,
        build: m => [{ type: 'heal', amount: Number(m[1]), target: { type: 'chosen_character' } }, { type: 'draw', amount: 1 }],
    },
    {
        // Try Everything
        pattern: /^remove up to (\d+) damage from chosen character and ready them\. They can't quest or challenge for the rest of this turn\.$/i,
        build: m => [
            { type: 'heal', amount: Number(m[1]), target: { type: 'chosen_character' } },
            { type: 'ready', target: { type: 'same_target' } },
            { type: 'restriction', restriction: 'cant_challenge_or_quest', target: { type: 'same_target' }, duration: 'turn' },
        ],
    },
    {
        // Come Out and Fight!
        pattern: /^put all cards from under chosen character, item, or location on the bottom of their player['’]s deck in a random order\. Draw a card\.?$/i,
        build: () => [
            { type: 'choose', target: { type: 'chosen_character_item_or_location' } },
            { type: 'put_on_bottom', target: { type: 'card_put_under_this_turn', of: 'chosen', shuffled: true } },
            { type: 'draw', amount: 1 },
        ],
    },
    {
        // Double Trouble
        pattern: /^deal (\d+) damage each to up to (\d+) chosen characters\.?$/i,
        build: m => [{
            type: 'damage', amount: Number(m[1]), target: { type: 'chosen_character', count: Number(m[2]), upTo: true },
        }],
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
