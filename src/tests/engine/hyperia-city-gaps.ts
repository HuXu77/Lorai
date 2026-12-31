/**
 * What the cards imported on 2026-12-31 (set 14, Hyperia City, and quest Q3) still lose, by card.
 * Every guard asks this list before it fails, so new cards don't hide a loss on an old one.
 *
 * RATCHET: it may only shrink. `guards` names the guards that find the loss; once a guard no longer
 * does, it fails until the card (or that guard's name) is removed here. A card without guards was found by
 * reading or playing it: whoever fixes it removes it. Never add a card of an older set.
 */
export type Guard = 'unparseable' | 'unread ability' | 'inert action' | 'cost' | 'limit' | 'condition' | 'clause' | 'legacy condition' | 'ink drop' | 'adventurous' | 'effect';

export interface Gap { why: string; guards: Guard[] }

export const HYPERIA_CITY_GAPS: Record<string, Gap> = {
    // ink drops
    'Mickey Mouse - Best in Town': { why: 'at the end of your turn, if exerted, each player gets one', guards: ['ink drop', 'unparseable', 'unread ability'] },
    'Port Authority - Center Hub': { why: 'each player gets one and gains 1 lore when a character moves here', guards: ['ink drop', 'unparseable', 'unread ability', 'effect'] },
    'Madam Mim - Bauble Chaser': { why: '"while you have an ink drop" is ignored: always Evasive', guards: ['ink drop', 'clause'] },
    'Madam Mim - Resourceful Trickster': { why: 'always draws 2, ink drop removed or not; "whenever you remove an ink drop" is unread', guards: ['ink drop', 'condition', 'unread ability', 'effect'] },
    'Molly Cunningham - Remembers to Share': { why: 'you and another chosen player each get one', guards: ['ink drop', 'unparseable', 'unread ability'] },
    'Kit Cloudkicker - Irrepressible Bear': { why: 'you and another chosen player each get one', guards: ['ink drop', 'unparseable', 'unread ability'] },
    'Bobby Zimuruski - Soundboard Whiz': { why: 'gives items an ability that gets one', guards: ['ink drop', 'cost', 'unread ability'] },
    'Honey Lemon - Testing the Limits': { why: 'draws without the ink drop, and can banish an item of the opponent', guards: ['ink drop'] },
    'Another Tale to Spin': { why: 'draws, but nobody gets one', guards: ['ink drop'] },
    'This Is Business': { why: 'you choose instead of the opponent; the first option is empty, the second has no ink drops', guards: ['ink drop', 'effect'] },
    'Yama - Notorious Criminal': { why: 'get one for each challenge this turn', guards: ['ink drop', 'unparseable', 'cost', 'unread ability'] },
    'Wasabi - Called into Battle': { why: '"while you have an ink drop" is ignored: always +2 ¤; TWIN BLADES is unread', guards: ['ink drop', 'clause', 'unread ability', 'effect'] },
    'Pushing Boundaries': { why: 'nothing is read', guards: ['inert action', 'ink drop', 'unparseable', 'unread ability', 'effect'] },
    'Wasabi - Future Thinker': { why: '"if you removed an ink drop to play him"', guards: ['ink drop', 'unparseable', 'unread ability', 'effect'] },
    'Baymax - Amped Up': { why: 'shifts for nothing instead of 2 ink drops; SUPERCHARGE replaces getting one', guards: ['ink drop', 'condition'] },
    'Intense Research': { why: 'always 2 cards, ink drop removed or not', guards: ['ink drop', 'clause', 'effect'] },
    'Blinding Chem Ball': { why: 'cannot be used, and gets none when banished', guards: ['ink drop', 'cost', 'unread ability', 'effect'] },
    'Prototype Chem Ball': { why: 'cannot be used, and gets none when banished', guards: ['ink drop', 'cost', 'unread ability', 'effect'] },
    'Arthur - Merlin\'s Assistant': { why: 'he does not move to a location for free when played', guards: ['unread ability', 'effect'] },
    'Sir Kay - Determined to Win': { why: '"while you have an ink drop" is ignored: always Challenger +3', guards: ['ink drop', 'clause'] },
    'Baloo - Delivery Pilot': { why: '"unless you got an ink drop this turn"', guards: ['ink drop', 'unread ability', 'effect'] },
    'Jousting Match': { why: 'always 2 damage, ink drop removed or not', guards: ['ink drop', 'clause', 'effect'] },
    // Adventurous
    'Nick Wilde - Inquisitive Harbormaster': { why: 'giving Adventurous to a character is unread (as a printed keyword it works)', guards: ['adventurous', 'unread ability'] },
    // wording that is new, or read wrongly
    'Clawhauser - Safety Officer': { why: 'can be played without another character played this turn', guards: ['unread ability', 'effect'] },
    'Lionheart - Incumbent Mayor': { why: 'one character gets the lore instead of up to 2', guards: [] },
    'Miguel Rivera - Street Musician': { why: 'sings as Singer 3 even without a song in the discard', guards: [] },
    'Ancestral Guitar': { why: '"counts as having +2 cost to sing" is read as a keyword without meaning', guards: [] },
    'Speaker Stack': { why: '+1 ⛉ is lost', guards: [] },
    'Mamá Imelda\'s Blessing': { why: '"can\'t ⟳ to sing songs" is lost, and -1 ¤ ends with the turn', guards: ['effect'] },
    'Goliath - Transformed Warrior': { why: 'the once-a-turn discard cannot be used', guards: [] },
    'Hiro Hamada - Versatile Inventor': { why: 'pay 1 ⬡ to give Evasive', guards: ['unread ability', 'effect'] },
    'Don Karnage - Debonair Pirate': { why: 'Resist reduces the damage; each opposing damaged character keeps its ◊', guards: ['limit', 'unread ability', 'effect'] },
    'Belle - Exceptional Writer': { why: '"whenever you play a third action"', guards: ['unread ability', 'effect'] },
    'Minnie Mouse - Busy Go-Getter': { why: 'Resist on every turn, not only on the opponents\'', guards: [] },
    'Air Drop': { why: 'never 5 damage', guards: ['clause', 'effect'] },
    'Flippant Taunt': { why: 'gives your own characters Reckless', guards: ['clause', 'effect'] },
    'Chemical Reaction': { why: 'must banish, can take an item of the opponent, and the opponent discards nothing', guards: ['effect'] },
    'Leaning Tower of Cheese-a': { why: 'Ward for 4 items with one name', guards: ['unread ability', 'effect'] },
    'The Beanstalk - Onward and Upward': { why: '"get +1 ¤ and gain Evasive while here"', guards: ['unparseable', 'unread ability', 'effect'] },
    'HeiHei - At the Crosswalk': { why: 'the once-a-turn move cannot be used', guards: ['effect'] },
    'Ernesto de la Cruz - Ruthless Musician': { why: 'can banish a character without Singer', guards: [] },
    'Roxanne - Concert Lover': { why: 'asks twice who the other character is, and gives +1 ◊ without a move', guards: ['effect'] },
    'Lady Tremaine - Scornful Snob': { why: '"you may" is not asked; characters with Singer enter undamaged', guards: ['unread ability'] },
    'Mulan - Martial Arts Master': { why: 'the ability for the chosen character is read as her own, +2 ¤ is lost', guards: ['effect'] },
    'If She Doesn\'t Scare You': { why: 'nothing of yours has to be banished', guards: [] },
    'Lionheart - Cleaning Up the City': { why: 'does not heal a location', guards: [] },
    'Ariel - Collector of Oddities': { why: '+1 ◊ in all instead of for each different name', guards: [] },
    'Flash - Efficient Clerk': { why: 'lose and can\'t gain Rush', guards: ['unread ability', 'effect'] },
    'Chief Bogo - Police Commissioner': { why: 'the free move to a Hyperia City location is unread', guards: ['unread ability', 'effect'] },
    'People Gonna Come Here': { why: 'the singer does not move there', guards: ['clause'] },
    'Hyperia City Express': { why: 'Hyperia City locations get no ⛉', guards: ['unread ability', 'effect'] },
    // bugs that old cards have too
    'Priya Mangal - Immovable Fan': { why: '"until the start of your next turn" on a stat change ends with this turn', guards: [] },
};

/** The Great Hunny Rescue is a co-op quest against "the Vine", with a boss deck. The game has no such player. */
const QUEST = 'quest rules are not supported';
export const HUNNY_RESCUE_GAPS: Record<string, Gap> = {
    'Mickey Mouse - Rescued from the Entrance': { why: QUEST, guards: ['unread ability', 'effect'] },
    'Rapunzel - Rescued from the Darkness': { why: QUEST, guards: ['unread ability', 'effect'] },
    'Chamber Guardian - Vine Protector': { why: QUEST, guards: ['unread ability', 'effect'] },
    'Sulley - Rescued from the Garden': { why: QUEST, guards: ['unread ability', 'effect'] },
    'Maleficent - Rescued from the Staircase': { why: QUEST, guards: ['unread ability', 'effect'] },
    'The Vine Maw - Final Foe': { why: QUEST, guards: ['unread ability', 'effect'] },
    'Yzma - Made by the Vine': { why: QUEST, guards: ['unparseable', 'unread ability'] },
    'Kronk - Made by the Vine': { why: QUEST, guards: ['unread ability', 'effect'] },
    'Flynn Rider - Made by the Vine': { why: QUEST, guards: ['unread ability', 'effect'] },
    'Bramble Bully - Protecting the Stalk': { why: QUEST, guards: ['unparseable', 'limit', 'unread ability', 'effect'] },
    'Isabela Madrigal - Made by the Vine': { why: QUEST, guards: ['unparseable', 'limit', 'unread ability', 'effect'] },
    'Sulley - Made by the Vine': { why: QUEST, guards: ['unparseable', 'unread ability', 'effect'] },
    'Pete - Made by the Vine': { why: QUEST, guards: ['unread ability', 'effect'] },
    'Budding Stalk - Mass of Tendrils': { why: QUEST, guards: ['unparseable', 'unread ability'] },
    'Rapunzel - Made by the Vine': { why: QUEST, guards: ['unparseable', 'unread ability', 'effect'] },
    'Ming Lee - Made by the Vine': { why: QUEST, guards: ['legacy condition', 'unread ability', 'effect'] },
    'Vine Cluster - Aggressive Chomper': { why: QUEST, guards: ['unparseable', 'unread ability', 'effect'] },
    'Vine Sprout - Flicker': { why: QUEST, guards: ['unparseable', 'unread ability'] },
    '4*Town - Made by the Vine': { why: QUEST, guards: ['unparseable', 'unread ability', 'effect'] },
    'Accelerated Growth': { why: QUEST, guards: ['inert action', 'unparseable', 'unread ability'] },
    'Overwhelm': { why: QUEST, guards: ['inert action', 'unparseable', 'unread ability', 'effect'] },
    'Wild Growth': { why: QUEST, guards: ['inert action', 'unparseable', 'unread ability', 'effect'] },
    'Tightening Grip': { why: QUEST, guards: ['inert action', 'unparseable', 'unread ability', 'effect'] },
    'Uproot': { why: QUEST, guards: ['inert action', 'unparseable', 'unread ability', 'effect'] },
    'Regenerate': { why: QUEST, guards: ['inert action', 'unparseable', 'unread ability', 'effect'] },
    'Ink Vortex': { why: QUEST, guards: ['inert action', 'unparseable', 'limit', 'unread ability', 'effect'] },
    'Unseen Attack': { why: QUEST, guards: ['inert action', 'unparseable', 'unread ability', 'effect'] },
    'Cut Down': { why: QUEST, guards: ['inert action', 'unparseable', 'unread ability', 'effect'] },
    'Overgrown Defenses': { why: QUEST, guards: ['unread ability', 'effect'] },
    'Sprouting Seed': { why: QUEST, guards: ['unparseable', 'cost', 'unread ability'] },
    'Story Star Cage': { why: QUEST, guards: ['cost', 'unread ability', 'effect'] },
};

const GAPS: Record<string, Gap> = { ...HYPERIA_CITY_GAPS, ...HUNNY_RESCUE_GAPS };

export const isGap = (guard: Guard, fullName: string): boolean => !!GAPS[fullName]?.guards.includes(guard);

/** Cards listed for a guard that no longer finds anything wrong with them. */
export function fixedGaps(guard: Guard, stillWrong: Iterable<string>): string[] {
    const wrong = new Set(stillWrong);
    return Object.keys(GAPS).filter(name => isGap(guard, name) && !wrong.has(name));
}
