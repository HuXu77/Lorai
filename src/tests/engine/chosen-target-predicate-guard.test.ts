import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';

/**
 * Guard for the chosen-target resolution unification (APP-619, executor/getValidTargets).
 *
 * "What does a chosen* target select, and is a given card a legal pick?" used to be decided
 * independently in the options list, the preset path (event-supplied target) and the mock
 * path (test choice) — with divergent Ward checks (`hasAbilityKeyword` vs
 * `keywords.includes('Ward')`) and divergent ownership/kind handling. That is the APP-610 class.
 *
 * They now share ONE source of truth:
 *   - `chosenTargetScope(type)`   — owner + card kinds a chosen* type selects,
 *   - `selectCandidateCards(scope)` — the reusable board-card query behind the options list,
 *   - `passesChosenTargetFilter`  — the validate-one predicate (preset/mock), whose kind and
 *                                    ownership BOTH derive from `chosenTargetScope`.
 *
 * This guard locks that structure. Each assertion is proven able to fail: re-inline a Ward
 * check, hand-roll the options loop, or hard-code kinds off the scope, and it goes red.
 */

const EXECUTOR = path.resolve(__dirname, '../../engine/abilities/executor.ts');

/** Source with `//` and `/* *\/`-style comment bodies stripped, so we only see real code. */
function codeOnly(src: string): string {
    return src
        .split('\n')
        .map(line => {
            const t = line.trimStart();
            if (t.startsWith('*') || t.startsWith('//') || t.startsWith('/*')) return '';
            return line;
        })
        .join('\n');
}

describe('Chosen-target resolution has one source of truth', () => {
    const src = fs.readFileSync(EXECUTOR, 'utf8');
    const code = codeOnly(src);

    it('defines the scope source, the candidate query and the validate-one predicate once each', () => {
        const once = (re: RegExp, name: string) =>
            expect((src.match(re) || []).length, `${name} should be defined exactly once`).toBe(1);
        once(/private\s+chosenTargetScope\s*\(/g, 'chosenTargetScope');
        once(/private\s+selectCandidateCards\s*\(/g, 'selectCandidateCards');
        once(/private\s+passesChosenTargetFilter\s*\(/g, 'passesChosenTargetFilter');
    });

    it('the validate-one predicate derives its kinds from the scope, not its own copy', () => {
        // Slice the DEFINITION of chosenTargetTypeMatches (not a call site) and require it to
        // call chosenTargetScope rather than re-listing kinds.
        const defStart = code.indexOf('private chosenTargetTypeMatches(');
        expect(defStart, 'chosenTargetTypeMatches definition not found').toBeGreaterThan(-1);
        const defEnd = code.indexOf('\n    private ', defStart + 1);
        const body = code.slice(defStart, defEnd);
        expect(
            /this\.chosenTargetScope\(/.test(body),
            'chosenTargetTypeMatches must derive kinds from chosenTargetScope so the ' +
            'validate-one and select-many paths cannot disagree.'
        ).toBe(true);
    });

    it('the options list selects through the shared candidate query', () => {
        const gvtStart = code.indexOf('private getValidTargets(');
        const gvtEnd = code.indexOf('private ', gvtStart + 1);
        const gvt = code.slice(gvtStart, gvtEnd);
        expect(
            /this\.selectCandidateCards\(/.test(gvt),
            'getValidTargets must build its play-zone options from selectCandidateCards, ' +
            'not a hand-rolled per-player loop.'
        ).toBe(true);
    });

    it('both the preset and mock paths delegate to the validate-one predicate', () => {
        const calls = (code.match(/this\.passesChosenTargetFilter\(/g) || []).length;
        expect(
            calls,
            'The preset path and the mock path must each validate via passesChosenTargetFilter.'
        ).toBeGreaterThanOrEqual(2);
    });

    it('no chosen-target path re-inlines the old divergent Ward check', () => {
        const offenders = code
            .split('\n')
            .map((l, i) => ({ l, i: i + 1 }))
            .filter(({ l }) => /\.includes\((['"])Ward\1\)/.test(l))
            .map(({ i }) => `  executor.ts:${i}`);

        expect(
            offenders,
            'A raw `keywords.includes("Ward")` reappeared in executor.ts. Ward for chosen ' +
            'targets must go through opponentCannotChoose / hasAbilityKeyword (which covers ' +
            'baseKeywords/keywordAbilities too):\n' + offenders.join('\n')
        ).toEqual([]);
    });
});
