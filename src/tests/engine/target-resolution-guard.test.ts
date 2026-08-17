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
    // APP-612 fully cleared 2026-08-17 (batch 25). Every target type a real card produces now has a
    // resolver branch. This ratchet stays as a guard: a NEW unimplemented target type is a hard
    // failure, and re-adding a line here (raising the counts) is the only way the set can grow.
]);

// Ratchet counters. Lower these as target types get implemented; never raise them.
// 50/81 → 42/71 (2026-08-14): APP-612 batch 1 — 8 group aliases (locations/items + my/other
// character groups) wired to selectCandidateCards; see target-alias-batch1.test.ts.
// 42/71 → 38/67 (2026-08-14): APP-612 batch 2 — this_character (→self), other_locations,
// all_inkwell_cards/all_ink (your inkwell); see target-alias-batch2.test.ts.
// 38/67 → 36/65 (2026-08-14): APP-612 batch 3 — chosen_own_character (→ your chosen char),
// chosen_other_character (→ chosen char excluding source); see target-alias-batch3.test.ts.
// 36/65 → 34/63 (2026-08-14): APP-612 batch 4 — triggering_character (event subject),
// triggered_card (the challenge-banished card); see target-alias-batch4.test.ts.
// 34/63 → 30/61 (2026-08-14): APP-612 batch 5 — location-relative: characters_here /
// characters_at_location / chosen_character_at_self (chars at the source location) and
// location_at_self (the location the source is at); see target-alias-batch5.test.ts.
// 30/61 → 28/58 (2026-08-14): APP-612 batch 6 — cost-superlatives: opposing_character
// (lowest/highest-cost) and highest_cost (per opponent); see target-alias-batch6.test.ts.
// 28/58 → 25/54 (2026-08-14): APP-612 batch 7 — challenging_player (the challenger's owner),
// challenged_character (the defender), opposing_players (all opponents); see batch7.
// 25/54 → 21/47 (2026-08-14): APP-612 batch 8 — owner_of_chosen/target_owner/
// controller_of_banished (owner of the chosen card) and revealed_card; see batch8.
// 21/47 → 19/45 (2026-08-14): APP-612 batch 9 — singing_characters (the singer/event subject),
// players_with_most_cards (max hand size); see target-alias-batch9.test.ts.
// 19/45 → 18/44 (2026-08-14): APP-612 batch 10 — chosen_item_from_discard (Tamatoa), routed
// through the existing discard-pick machinery with an item + your-discard gate; see batch10.
// 18/44 → 16/39 (2026-08-14): APP-612 batch 11 — affected_characters / exerted_characters (the
// characters the preceding effect just acted on, via context.targets); see batch11.
// 16/39 → 15/34 (2026-08-14): APP-612 batch 12 — all_cards (cards in filter.zone; defaults to
// your cards, explicit owner:'opponent' overrides; 'location' zone = the location kind); batch12.
// 15/34 → 14/26 (2026-08-15): APP-612 batch 13 — next_card_played, a cost-modifier MARKER (not a
// card target): "the next character you play costs N less" (Lantern, Pluto, Heart of Atlantis, …).
// cost-family now normalises it to a one-shot, type-filtered reduction; see batch13.
// 14/26 → 13/25 (2026-08-15): APP-612 batch 14 — play, a static play-cost MARKER ("pay N less to
// play <cardType>", Belle's House / Map of Treasure Planet). getModifiedCost now derives the
// filter/amount from the marker target (was reducing ALL card types) and honours Belle's House's
// location_has_character condition; see batch14. (Map stays counted via its move_to_location marker.)
// 13/25 → 11/19 (2026-08-15): APP-612 batch 15 — move-cost MARKERS move_to_location (Map, Raksha)
// and player_move_cost (Sorcerer's Tower, Jolly Roger, Sherwood Forest, RLS Legacy). getModifiedMoveCost
// now honours the character filter (Jolly Roger no longer frees non-Pirates), "your characters"
// ownership, the RLS `conditional`/`has_character_here` wrapper and amount sign, and reduces move
// cost from move_to_location markers on any controlled card (Map is an Item); see batch15. (Raksha's
// once_per_turn cap is a documented, separately-tracked limitation — the reduction itself applies.)
// 11/19 → 10/17 (2026-08-17): APP-612 batch 17 — bare `character`: interactive pick from your
// discard for play_from_discard (Pride Lands - Jungle Oasis); play_for_free (Aladdin) self-selects
// from hand and ignores the resolver. See play-from-discard-character.test.ts.
// 10/17 → 9/16 (2026-08-17): APP-612 batch 18 — chosen_character_at_location ("chosen character
// here gets…", Training Grounds): interactive pick among the characters at the source location.
// 9/16 → 8/15 (2026-08-17): APP-612 batch 19 — each_player_chooses ("each Illumineer banishes one
// of their characters/items/locations", Metal Scorpion): resolves to each player's least-valuable
// card of each kind, which the wrapping `banish` effect then banishes. See each-player-chooses.test.ts.
// 8/15 → 6/11 (2026-08-17): APP-612 batch 20 — opponent_chosen (Tamatoa, Fortunate Hit, Disastrous
// Sandstorm) + opponent_chosen_character (Be King). Implemented the opponents_choose_action handler
// (each/together opponent banishes one of their cards) and taught opponent_choice_action to honour
// a nested cardType filter; these targets are markers the handlers pick inline. See opponent-choice-banish.test.ts.
// 6/11 → 4/9 (2026-08-17): APP-612 batch 21 — opponent_character (Daisy Duck: opponent returns one
// of their characters to hand) and each_opponent_chooses_one_card_to_keep (Cataclysmic Cyclone: each
// opponent keeps one permanent, loses the rest). Implemented opponent_choice_return and
// global_banish_except_chosen; targets are markers the handlers act on inline. See opponent-choice-return-keep.test.ts.
// 4/9 → 3/6 (2026-08-17): APP-612 batch 22 — self_and_chosen_other ("this character and one of your
// other characters", Tuk Tuk / Russell / Carl): resolves to the source plus one chosen OTHER
// character of yours (delegated to chosen_other_character). See self-and-chosen-other.test.ts.
// 3/6 → 2/4 (2026-08-17): APP-612 batch 23 — chosen_characters ("N chosen characters", Gumbo Pot
// heals 2 / Voyage moves 2): plural chosen_character, count threaded onto target.count from the
// effect (heal.count / move.amount) by the consuming handlers. See chosen-characters.test.ts.
// 2/4 → 1/3 (2026-08-17): APP-612 batch 24 — card_put_under_this_turn ("put all cards from under
// this location into your hand", Graveyard of Christmas Future). Despite the name it is NOT
// turn-scoped; resolves to the cards under the source host, and detachCard now removes returned
// cards from any host's cardsUnder so they don't dangle. See card-put-under.test.ts.
// 1/3 → 0/0 (2026-08-17): APP-612 batch 25 — card_from_hand. Just in Time / Bad-Anon already
// self-select via play_for_free (b16); the last blocker, Hades - Double Dealer, needed a real
// feature: use-ability now banishes a CHOSEN other character for the cost (was self-banish) and
// records it, and a new play_card effect plays a hand card matching the same_as_banished sentinel
// for free. card_from_hand is a marker (play effects self-select). APP-612 IS FULLY CLEARED.
// See hades-play-card.test.ts. This ratchet now guards against regressions only.
const MAX_UNIMPLEMENTED_TYPES = 0;
const MAX_AFFECTED_CARDS = 0;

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
