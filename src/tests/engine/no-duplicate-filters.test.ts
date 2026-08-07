import * as fs from 'fs';
import * as path from 'path';

/**
 * Guard: card-filter matching lives in exactly ONE place.
 *
 * There used to be three implementations — `executor.checkFilter`,
 * `ability-system.cardMatchesFilter`, `filters.matchesCardFilter` — whose supported keys
 * overlapped on `cardType` and `subtype` and nothing else. Stat filters worked only on the
 * static path, ownership filters only on the effect path, and a filter combining both was
 * silently wrong on both. That produced APP-613 (a subtype-limited buff hitting the
 * opponent's board) and APP-616-a (a "3 ¤ or less" banish that ignored the strength limit).
 *
 * The failure mode is specific and worth naming: a filter key that one path does not
 * implement is IGNORED, which makes the filter match MORE cards than intended. Silently
 * wider, never narrower — so it reads as "working" right up until someone checks.
 *
 * This test fails if a second implementation reappears. If you need new matching behaviour,
 * add a key to `card-filter.ts` and a case to `card-filter.test.ts`.
 */

const ROOT = path.resolve(__dirname, '../../..');
const CANONICAL = 'src/engine/abilities/card-filter.ts';

/** Files allowed to name a filter-matching function, because they only delegate. */
const ALLOWED_DELEGATES = new Set([
    CANONICAL,
    'src/engine/abilities/filters.ts',              // deprecated alias
    'src/engine/abilities/executor.ts',             // checkFilter wrapper
    'src/engine/abilities/ability-system.ts',       // cardMatchesFilter wrapper
    'src/engine/abilities/families/damage-family.ts', // matchesFilter wrapper
]);

/** A declaration that looks like a filter matcher. */
const DECL = /(?:function|private|public|protected|const)\s+(\w*(?:[Mm]atches?|[Cc]heck)\w*[Ff]ilter\w*)\s*[=(]/g;

function sourceFiles(): string[] {
    const out: string[] = [];
    const walk = (d: string) => {
        if (!fs.existsSync(d)) return;
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            const f = path.join(d, e.name);
            if (e.isDirectory()) walk(f);
            else if (/\.tsx?$/.test(f)) out.push(f);
        }
    };
    ['src/engine', 'src/components', 'src/utils', 'src/app'].forEach(r => walk(path.join(ROOT, r)));
    return out;
}

describe('Card filtering has exactly one implementation', () => {
    it('the canonical predicate exists and is substantial', () => {
        const src = fs.readFileSync(path.join(ROOT, CANONICAL), 'utf8');
        expect(src).toContain('export function matchesFilter');
        // Pin that it really is the full predicate — a stub would make the guard vacuous.
        for (const key of ['mine', 'opposing', 'subtypes', 'maxCost', 'minStrength', 'excludeIds', 'keyword']) {
            expect(src, `card-filter.ts should handle '${key}'`).toContain(key);
        }
    });

    it('no file outside the allowed delegates declares its own filter matcher', () => {
        const offenders: string[] = [];

        for (const file of sourceFiles()) {
            const rel = path.relative(ROOT, file);
            if (ALLOWED_DELEGATES.has(rel)) continue;

            const src = fs.readFileSync(file, 'utf8');
            for (const m of src.matchAll(DECL)) {
                offenders.push(`  ${rel} — declares ${m[1]}()`);
            }
        }

        expect(
            offenders,
            'A second card-filter implementation has appeared. Two matchers ALWAYS drift, and ' +
            'the drift is invisible: the path that does not implement a key silently ignores ' +
            'it, matching more cards than intended. Add the behaviour to card-filter.ts ' +
            'instead:\n' + offenders.join('\n')
        ).toEqual([]);
    });

    it('the delegating wrappers really delegate (they must not re-implement)', () => {
        for (const rel of ['src/engine/abilities/executor.ts',
                           'src/engine/abilities/ability-system.ts',
                           'src/engine/abilities/filters.ts',
                           'src/engine/abilities/families/damage-family.ts']) {
            const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
            expect(src, `${rel} should import the canonical predicate`).toMatch(/from '\.\.?\/card-filter'/);
            expect(src, `${rel} should call matchesFilter`).toContain('matchesFilter(');
        }
    });
});
