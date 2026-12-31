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
        pattern: /^look at the top (\d+) cards of your deck\. You may reveal (an?|any number of|up to (\d+)) (.+?) and put (?:it|them) in(?:to)? your hand\. Put the rest on the bottom of your deck in any order\.?$/i,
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
        pattern: /^(you may )?return (?:up to (\d+) )?(.+?) from your discard to your hand\.?$/i,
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
        // Syndrome - Out for Revenge. Known gap: the character can be played, not shifted.
        pattern: /^return (an? .+?) from your discard to your hand\. Then, you may play or shift (an? .+?) for free\.?$/i,
        build: m => {
            const [returned, played] = [describeExactly(m[1]), describeExactly(m[2])];
            return returned && played && [
                { type: 'return_from_discard', destination: 'hand', target: { type: 'chosen_card_in_discard', filter: { ...returned, mine: true } } },
                { type: 'play_for_free', optional: true, target: { type: 'card_from_hand', filter: played } },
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
            includesLater: true,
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
        // Ursula - Deal Maker
        pattern: /^put chosen character of yours into your inkwell facedown and exerted\.?$/i,
        build: () => [{ type: 'put_into_inkwell', target: { type: 'chosen_character', filter: { mine: true } }, exerted: true }],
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
        // Goofy - Set for Adventure
        pattern: /^you may move one of your other characters to that location for free\. If you do, draw a card\.?$/i,
        build: () => [
            {
                type: 'move_to_location', free: true, destination: { type: 'location_at_self' },
                target: mineUpTo('chosen_character', { excludeSelf: true }),
            },
            when(outcome('chosen'), { type: 'draw', amount: 1 }),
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
        // Bambi - Ethereal Fawn
        pattern: /^reveal a number of cards from the top of your deck equal to the number of cards under (?:him|her)\. Put all revealed character cards into your hand\. Put the rest on the bottom of your deck in any order\.?$/i,
        build: () => [{
            type: 'look_and_move', amount: { type: 'per', each: 1, count: { of: 'cards_under' } }, moveAmount: 'all', reveal: true,
            filter: { cardType: 'character' }, destination: 'hand', restDestination: 'bottom',
        }],
    },
    {
        // Morty Fieldmouse - Tiny Tim
        pattern: /^put the top card of your deck facedown under this character\.?$/i,
        build: () => [{ type: 'put_card_under', source: 'top_of_deck', facedown: true, target: { type: 'self' } }],
    },
];

/** Whole texts of actions. */
export const ACTION_BODIES: Body[] = [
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
