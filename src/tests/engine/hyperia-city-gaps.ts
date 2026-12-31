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

export const HYPERIA_CITY_GAPS: Record<string, Gap> = {};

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
