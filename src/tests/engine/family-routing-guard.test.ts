import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';
import { EFFECT_FAMILY } from '../../engine/abilities/executor';

/**
 * Guards for the family-migration consolidation (architecture-review §5).
 *
 * `execute()` used to carry ~185 case labels that were pure boilerplate routing to a family
 * handler. Those now live in the declarative `EFFECT_FAMILY` table, and the switch keeps only
 * genuine inline logic. This guard locks three things:
 *
 *   1. RATCHET — the switch's case-label count may only shrink. Migrating an inline effect into
 *      a family removes a case and adds a table row, so this number trends down; it must never
 *      grow. A new inline case above the baseline is a hard failure (lower the baseline when
 *      you migrate, don't raise it).
 *   2. No effect type is handled in BOTH the table and the switch — that would silently route
 *      to a family and skip the intended inline logic (or vice-versa).
 *   3. Every family the table names is actually registered on the executor, so a typo'd family
 *      is caught here instead of failing loudly at runtime for some untested card.
 *
 * Each assertion is proven able to fail (see the task's verification notes): add an inline
 * `case` to executor.ts, or a bogus table row, and the matching check goes red.
 */

const EXECUTOR = path.resolve(__dirname, '../../engine/abilities/executor.ts');
const src = fs.readFileSync(EXECUTOR, 'utf8');

// Ratchet baseline. LOWER this (never raise) as inline effects migrate into families.
// 128 → 125: put_on_top / put_on_bottom / mill → deck_manipulation family (§5).
// 125 → 122: set_strength / set_willpower / add_counter → stat family (§5).
// 122 → 120: exert_self / ready_self → ready_exert family (§5).
// 120 → 118: mill_until / look_at_top → deck_manipulation family (§5).
// 118 → 117: move_damage → damage family (§5).
// 117 → 116: modify_stats_by_count → stat family (§5).
// 116 → 115: prevent_next_damage → prevention family (§5).
// 115 → 114: cant_ready → ready_exert family (§5).
// 114 → 111: create_copy / counter_ability / flashback → specialized family (§5).
// 111 → 109: sacrifice / vanish → zone family (§5).
// 109 → 107: tutor_specific / reveal_and_draw → deck_manipulation family (§5).
// 107 → 104: cascade / each_player_chooses_action / play_additional_card → utility family (§5).
// 104 → 101: create_token / area_effect / ward → specialized family (§5).
// 101 → 99: gain_control / reveal_hand → specialized family (§5).
// 99 → 98: put_top_card_under → zone family (§5).
// 98 → 97: discard_chosen → choice family (§5).
// 97 → 96: discard_to_hand_size → deck_manipulation family (§5).
//
// 2026-08-14: RE-SCOPED to the execute() dispatch switch only. The count used to scan the whole
// file, which conflated the §5 effect-dispatch switch with unrelated switches (the ~60-case
// target resolver, modal-label generation). Adding a target-resolver case for APP-612 (A7) is
// not a §5 regression, so it must not perturb this ratchet. Whole-file was 96; the dispatch
// switch alone is 34 — the number that actually measures the §5 migration.
// 34 → 32 (2026-08-17): lose_lore / lore_loss → draw_lore family (logic moved, not delegated).
// 32 → 30 (2026-08-17): additional_ink / ink_from_hand → utility family (logic moved).
// 30 → 28 (2026-08-17): enters_with_damage → utility; keyword (Boost) → zone family (logic moved).
// 28 → 26 (2026-08-17): boost / put_card_under → zone family (logic moved; dead exert_self/ready_self
// doc comments swept up too).
// 26 → 23 (2026-08-17): gain_lore → draw_lore, discard → choice, exert → ready_exert. These needed
// executor-private helpers (conditionEvaluator / resolvePlayerTargets / checkOptional), all reachable
// via this.executor from the family handlers. Logic moved verbatim.
const CASE_LABEL_BASELINE = 23;

function dispatchSwitchSource(): string {
    const start = src.indexOf('async execute(effect: EffectAST');
    const end = src.indexOf('// For placeholder effect types not yet in EffectAST');
    return src.slice(start, end);
}

describe('execute() dispatch case-label ratchet', () => {
    it(`the execute() dispatch switch has at most ${CASE_LABEL_BASELINE} case labels (may only shrink)`, () => {
        const count = (dispatchSwitchSource().match(/^\s*case '/gm) || []).length;
        expect(
            count,
            `execute()'s dispatch switch has ${count} case labels; the ratchet is ${CASE_LABEL_BASELINE}. ` +
            `If you migrated effects into families this should DROP — lower the baseline. ` +
            `If it grew, you added inline dispatch that should be a family + an EFFECT_FAMILY row.`
        ).toBeLessThanOrEqual(CASE_LABEL_BASELINE);
    });
});

describe('EFFECT_FAMILY routing table integrity', () => {
    it('no routed effect type is also a case in the execute() dispatch switch', () => {
        // Scope to execute()'s dispatch switch only — other switches (modal-label generation,
        // the target resolver) legitimately name some of the same strings as *their* cases.
        const start = src.indexOf('async execute(effect: EffectAST');
        const end = src.indexOf('// For placeholder effect types not yet in EffectAST');
        expect(start, 'execute() not found').toBeGreaterThan(-1);
        expect(end, 'execute() switch default not found').toBeGreaterThan(start);
        const dispatch = src.slice(start, end);

        const offenders = Object.keys(EFFECT_FAMILY).filter(type => {
            const re = new RegExp(`^\\s*case '${type.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}':`, 'm');
            return re.test(dispatch);
        });
        expect(
            offenders,
            `These types are in EFFECT_FAMILY AND still have a case in the execute() dispatch ` +
            `switch — the table routes them first, so the case is dead: ${offenders.join(', ')}`
        ).toEqual([]);
    });

    it('names only families that the executor registers', () => {
        // The families registered in the constructor (mirror of familyHandlers.set(...) calls).
        const registered = new Set([
            'cost', 'damage', 'zone', 'prevention', 'choice', 'ready_exert', 'deck_manipulation',
            'opponent_interaction', 'location', 'challenge', 'draw_lore', 'static_effect',
            'utility', 'specialized', 'stat', 'outcome', 'damage_counter',
        ]);
        const unknown = [...new Set(Object.values(EFFECT_FAMILY))].filter(f => !registered.has(f));
        expect(unknown, `EFFECT_FAMILY routes to unregistered families: ${unknown.join(', ')}`).toEqual([]);
    });

    it('every registered family name actually appears in the constructor', () => {
        // Keeps the `registered` set above honest against executor.ts.
        const registered = ['cost', 'damage', 'zone', 'prevention', 'choice', 'ready_exert',
            'deck_manipulation', 'opponent_interaction', 'location', 'challenge', 'draw_lore',
            'static_effect', 'utility', 'specialized', 'stat', 'outcome', 'damage_counter'];
        const missing = registered.filter(f => !src.includes(`familyHandlers.set('${f}'`));
        expect(missing, `Guard's family list names families not set in executor.ts: ${missing.join(', ')}`).toEqual([]);
    });
});
