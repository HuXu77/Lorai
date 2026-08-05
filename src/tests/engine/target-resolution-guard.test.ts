import * as fs from 'fs';
import * as path from 'path';
import { parseToAbilityDefinition } from '../../engine/ability-parser';
import { IMPLEMENTED_TARGET_TYPES, isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * Guard against abilities that silently do nothing.
 *
 * `EffectExecutor._resolveTargetsInternal` used to end in `default: return []`. Any target
 * type without a case resolved to zero targets and the ability quietly did nothing — while
 * looking completely healthy to logs, tests and the coverage matrix. That is how
 * `chosen_from_discard` (declared in effect-ast.ts but never implemented) and
 * `chosen_character ` (broken by one stray space in a template literal) went unnoticed.
 *
 * The executor now reports these loudly at runtime. This test is the build-time half:
 *
 *  - Anything NEW that the resolver cannot handle fails immediately. That is the point.
 *  - The known-broken list below is a RATCHET. It may shrink, never grow. Fix a target
 *    type, delete its line, lower the counts.
 *  - It also catches drift between the switch and IMPLEMENTED_TARGET_TYPES in either
 *    direction, so the two cannot quietly disagree.
 */

// ⚠️ RATCHET — these target types are parsed onto real cards but have no resolver branch,
// so those abilities currently DO NOTHING. This list must only ever get shorter.
// Tracked as APP-612. Ordered by blast radius.
const KNOWN_UNIMPLEMENTED_TARGET_TYPES: ReadonlySet<string> = new Set([
    'your_characters', // 35 card(s), e.g. Aurora - Dreaming Guardian
    'self_player', // 20 card(s), e.g. The Queen - Wicked and Vain
    'chosen_card', // 14 card(s), e.g. Let It Go
    'other_characters', // 14 card(s), e.g. Mickey Mouse - Musketeer
    'specific_card', // 12 card(s), e.g. Part of Your World
    'next_card_played', // 8 card(s), e.g. Lantern
    'trigger_source', // 8 card(s), e.g. Madam Mim - Rival of Merlin
    'challenging_character', // 6 card(s), e.g. Cheshire Cat - Not All There
    'all_cards', // 5 card(s), e.g. HeiHei - Expanded Consciousness
    'affected_characters', // 4 card(s), e.g. Fan the Flames
    'player_move_cost', // 4 card(s), e.g. The Sorcerer's Tower - Wondrous Workspace
    'all', // 4 card(s), e.g. On Your Feet! Now!
    'card_from_hand', // 3 card(s), e.g. Just in Time
    'self_and_chosen_other', // 3 card(s), e.g. Tuk Tuk - Lively Partner
    'opponent_chosen', // 3 card(s), e.g. Tamatoa - Grabby Crab
    'revealed_card', // 3 card(s), e.g. Queen's Sensor Core
    'chosen_player', // 3 card(s), e.g. Mad Hatter - Eccentric Host
    'challenging_player', // 2 card(s), e.g. Flynn Rider - Charming Rogue
    'card_from_discard', // 2 card(s), e.g. Dragon Gem
    'chosen_other_character', // 2 card(s), e.g. Yzma - Scary Beyond All Reason
    'chosen_characters', // 2 card(s), e.g. Gumbo Pot
    'play', // 2 card(s), e.g. Belle's House - Maurice's Workshop
    'move_to_location', // 2 card(s), e.g. Map of Treasure Planet
    'trigger_target', // 2 card(s), e.g. Ursula's Lair - Eye of the Storm
    'cards_in_hand', // 2 card(s), e.g. Hidden Inkcaster
    'event_target', // 2 card(s), e.g. Triton - Young Prince
    'opposing_character', // 2 card(s), e.g. Gaston - Egotistical Bully
    'my_characters', // 2 card(s), e.g. Kenai - Big Brother
    'character', // 2 card(s), e.g. Pride Lands - Jungle Oasis
    'all_inkwell_cards', // 2 card(s), e.g. Mufasa - Ruler of Pride Rock
    'opponents', // 2 card(s), e.g. Donald Duck - Flustered Sorcerer
    'opposing_characters', // 2 card(s), e.g. Pete - Space Pirate
    'all_opponents_characters', // 2 card(s), e.g. Sandblast
    'owner_of_chosen', // 2 card(s), e.g. Hades - Looking for a Deal
    'all_friendly_locations', // 2 card(s), e.g. Launchpad - Hideout Defender
    'challenged_character', // 1 card(s), e.g. Prince Phillip - Dragonslayer
    'chosen_own_character', // 1 card(s), e.g. Falling Down the Rabbit Hole
    'players_with_most_cards', // 1 card(s), e.g. Friar Tuck - Priest of Nottingham
    'all_locations', // 1 card(s), e.g. Vault Door
    'characters_at_location', // 1 card(s), e.g. Atlantica - Concert Hall
    'exerted_characters', // 1 card(s), e.g. Ursula's Plan
    'opponent_chosen_character', // 1 card(s), e.g. Be King Undisputed
    'chosen_character_at_location', // 1 card(s), e.g. Training Grounds - Impossible Pillar
    'all_items', // 1 card(s), e.g. Aurora - Lore Guardian
    'controller_of_banished', // 1 card(s), e.g. Glean
    'other_locations', // 1 card(s), e.g. The Wall - Border Fortress
    'this_character', // 1 card(s), e.g. Hercules - Manipulated Hero
    'highest_cost', // 1 card(s), e.g. Choppy Waters
    'opposing_players', // 1 card(s), e.g. Ursula's Contract
    'your_locations', // 1 card(s), e.g. Fix-It Felix, Jr. - Niceland Steward
    'all_my_characters', // 1 card(s), e.g. Kuzco - Selfish Emperor
    'all_ink', // 1 card(s), e.g. Mufasa - Ruler of Pride Rock
    'characters_here', // 1 card(s), e.g. Bad-Anon - Villain Support Center
    'all_other_characters', // 1 card(s), e.g. Jasmine - Royal Commodore
    'triggering_character', // 1 card(s), e.g. Te Kā - Elemental Terror
    'triggered_card', // 1 card(s), e.g. Yzma - Above It All
    'opponent_character', // 1 card(s), e.g. Daisy Duck - Multitalented Pirate
    'chosen_item_from_discard', // 1 card(s), e.g. Tamatoa - Happy as a Clam
    'singing_characters', // 1 card(s), e.g. Alma Madrigal - Accepting Grandmother
    'all_opposing_items', // 1 card(s), e.g. Figaro - Tuxedo Cat
    'each_player_chooses', // 1 card(s), e.g. Metal Scorpion - Deadly Statue
    'each_opponent_chooses_one_card_to_keep', // 1 card(s), e.g. Cataclysmic Cyclone
    'target_owner', // 1 card(s), e.g. Sudden Scare
    'card_put_under_this_turn', // 1 card(s), e.g. Graveyard of Christmas Future - Lonely Resting Place
    'chosen_character_at_self', // 1 card(s), e.g. Andy's Room - Home Base
    'location_at_self', // 1 card(s), e.g. Carl Fredricksen - On the Move
]);

// Ratchet counters. Lower these as target types get implemented; never raise them.
const MAX_UNIMPLEMENTED_TYPES = 66;
const MAX_AFFECTED_CARDS = 206;

const ROOT = path.resolve(__dirname, '../../..');

function collectTargetTypes(): Map<string, Set<string>> {
    const db = JSON.parse(fs.readFileSync(path.join(ROOT, 'allCards.json'), 'utf8'));
    const seen = new Map<string, Set<string>>();

    const walk = (node: any, cardName: string) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { node.forEach(n => walk(n, cardName)); return; }
        if (node.target && typeof node.target === 'object' && typeof node.target.type === 'string') {
            const t = node.target.type;
            if (!seen.has(t)) seen.set(t, new Set());
            seen.get(t)!.add(cardName);
        }
        for (const k of Object.keys(node)) walk(node[k], cardName);
    };

    const byName = new Map<string, any>();
    for (const c of db.cards) if (c.fullName && !byName.has(c.fullName)) byName.set(c.fullName, c);
    for (const card of byName.values()) {
        if (!(card.abilities?.length || card.fullTextSections?.length)) continue;
        // Parse failures are tracked by parser-coverage-guard.test.ts, not here.
        try { walk(parseToAbilityDefinition(card as any), card.fullName); } catch { /* covered elsewhere */ }
    }
    return seen;
}

describe('Target resolution — no ability may silently resolve to nothing', () => {
    const seen = collectTargetTypes();

    it('reports no NEW unimplemented target types', () => {
        const offenders = [...seen.entries()]
            .filter(([t]) => !isTargetTypeImplemented(t) && !KNOWN_UNIMPLEMENTED_TARGET_TYPES.has(t))
            .map(([t, cards]) => `  '${t}' — ${cards.size} card(s), e.g. ${[...cards][0]}`);

        expect(
            offenders,
            `New target type(s) with no branch in _resolveTargetsInternal. These abilities ` +
            `SILENTLY DO NOTHING. Implement the target, or (only if genuinely deferred) add it ` +
            `to KNOWN_UNIMPLEMENTED_TARGET_TYPES and raise the ratchet with a written reason:\n` +
            offenders.join('\n')
        ).toEqual([]);
    });

    it('holds or improves the ratchet', () => {
        const unimplemented = [...seen.entries()].filter(([t]) => !isTargetTypeImplemented(t));
        const affected = new Set<string>();
        unimplemented.forEach(([, cards]) => cards.forEach(c => affected.add(c)));

        expect(unimplemented.length, 'distinct unimplemented target types').toBeLessThanOrEqual(MAX_UNIMPLEMENTED_TYPES);
        expect(affected.size, 'cards with a silently-inert ability').toBeLessThanOrEqual(MAX_AFFECTED_CARDS);
    });

    it('ratchet list contains no types that are now implemented (keep it honest)', () => {
        const stale = [...KNOWN_UNIMPLEMENTED_TARGET_TYPES].filter(t => IMPLEMENTED_TARGET_TYPES.has(t));
        expect(stale, 'implemented — delete these from KNOWN_UNIMPLEMENTED_TARGET_TYPES').toEqual([]);
    });

    it('IMPLEMENTED_TARGET_TYPES matches the switch in executor.ts', () => {
        const src = fs.readFileSync(path.join(ROOT, 'src/engine/abilities/executor.ts'), 'utf8');
        // `same_target` is short-circuited in resolveTargets() before the switch.
        const missingCase = [...IMPLEMENTED_TARGET_TYPES]
            .filter(t => t !== 'same_target')
            .filter(t => !src.includes(`case '${t}':`));

        expect(
            missingCase,
            'declared implemented but no `case` found in executor.ts — the two have drifted'
        ).toEqual([]);
    });
});
