import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';

/**
 * Guard for the chosen-target validity unification (APP-619, executor/getValidTargets).
 *
 * "Is this card a legal chosen target?" used to be decided in THREE places, independently:
 *   - `getValidTargets`  (builds the options list)     — Ward via `hasAbilityKeyword`
 *   - the preset path     (event-supplied target)      — Ward via `keywords.includes('Ward')`
 *   - the mock path       (test-supplied choice)        — Ward via `keywords.includes('Ward')`
 * The three could disagree: a card offered by the options list could be rejected by the
 * preset path, and the preset/mock Ward check missed Ward carried in `keywordAbilities`.
 * That divergence is the APP-610 class.
 *
 * They now share ONE predicate, `passesChosenTargetFilter`. This guard locks that:
 *   1. the predicate exists,
 *   2. all three paths delegate to it (>= 3 call sites), and
 *   3. no chosen-target path re-inlines the old divergent `keywords.includes('Ward')` check.
 *
 * Proven able to fail: re-inline `keywords.includes('Ward')` in executor.ts, or delete a
 * delegation, and this goes red.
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

describe('Chosen-target validity has one predicate', () => {
    const src = fs.readFileSync(EXECUTOR, 'utf8');
    const code = codeOnly(src);

    it('defines passesChosenTargetFilter exactly once', () => {
        const defs = (src.match(/private\s+passesChosenTargetFilter\s*\(/g) || []).length;
        expect(defs, 'passesChosenTargetFilter should be defined exactly once').toBe(1);
    });

    it('all three chosen-target paths delegate to it', () => {
        const calls = (code.match(/this\.passesChosenTargetFilter\(/g) || []).length;
        expect(
            calls,
            'The options list, the preset path, and the mock path must each call ' +
            'passesChosenTargetFilter — found fewer than 3 delegations.'
        ).toBeGreaterThanOrEqual(3);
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
            'targets must go through passesChosenTargetFilter (which uses hasAbilityKeyword, ' +
            'covering baseKeywords/keywordAbilities too):\n' + offenders.join('\n')
        ).toEqual([]);
    });
});
