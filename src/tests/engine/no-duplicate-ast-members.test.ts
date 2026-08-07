import * as fs from 'fs';
import * as path from 'path';

/**
 * Guard: no `type` name may be declared twice within the same AST union.
 *
 * TypeScript accepts duplicate union members silently. `{type:'x', a: string}` and
 * `{type:'x', b: number}` in the same union means "either shape is acceptable" — so the
 * compiler has no single shape to check a value against, and narrowing on `type === 'x'`
 * yields the union of every variant.
 *
 * `EffectAST` had **97 duplicated names across 100 redundant lines**, 75 of them with
 * genuinely different shapes. `return_from_discard` was declared three times:
 *
 *   { type: 'return_from_discard', filter?: {...}, optional?: boolean }
 *   { type: 'return_from_discard', target: TargetAST, destination: 'hand' | 'deck' }
 *   { type: 'return_from_discard', target: TargetAST, destination?: string }
 *
 * That is how `play_from_discard` ended up with three declared shapes while a handler read a
 * property only one of them declared, and how the dead `chosen_from_discard` TARGET survived
 * unnoticed — the type system could not object to any of it. (APP-617)
 *
 * If you need a variant, widen the single declaration; do not add a second one.
 */

const ROOT = path.resolve(__dirname, '../../..');
const AST_FILE = 'src/engine/abilities/effect-ast.ts';

interface Union { name: string; start: number; end: number; }

function unionsOf(lines: string[]): Union[] {
    const heads: { name: string; line: number }[] = [];
    lines.forEach((l, i) => {
        const m = /^export type (\w+) =/.exec(l);
        if (m) heads.push({ name: m[1], line: i });
    });
    return heads.map((h, i) => ({
        name: h.name,
        start: h.line,
        end: i + 1 < heads.length ? heads[i + 1].line : lines.length,
    }));
}

describe('AST unions declare each type name exactly once', () => {
    const lines = fs.readFileSync(path.join(ROOT, AST_FILE), 'utf8').split('\n');
    const unions = unionsOf(lines);

    it('sanity: the file really contains the expected unions', () => {
        // A parse that silently found nothing would make every assertion below vacuous.
        const names = unions.map(u => u.name);
        expect(names).toContain('EffectAST');
        expect(names).toContain('TargetAST');
        expect(names).toContain('ConditionAST');
        expect(unions.length).toBeGreaterThanOrEqual(3);
    });

    it('no union declares the same type name twice', () => {
        const offenders: string[] = [];

        for (const u of unions) {
            const seen = new Map<string, number[]>();
            for (let i = u.start; i < u.end; i++) {
                const m = /\|\s*\{\s*type:\s*'([a-z_0-9]+)'/.exec(lines[i]);
                if (!m) continue;
                const at = seen.get(m[1]) ?? [];
                at.push(i + 1);
                seen.set(m[1], at);
            }
            for (const [name, at] of seen) {
                if (at.length > 1) {
                    offenders.push(`  ${u.name}.'${name}' declared ${at.length}× on lines ${at.join(', ')}`);
                }
            }
        }

        expect(
            offenders,
            'Duplicate union members. TypeScript accepts these silently and then has no single ' +
            'shape to check against, so a handler can read a property that only one variant ' +
            'declares and nothing objects. Widen the existing declaration instead of adding ' +
            'another:\n' + offenders.join('\n')
        ).toEqual([]);
    });

    it('the EffectAST union is still substantial (a gutted file would pass vacuously)', () => {
        const effect = unions.find(u => u.name === 'EffectAST')!;
        let members = 0;
        for (let i = effect.start; i < effect.end; i++) {
            if (/\|\s*\{\s*type:\s*'[a-z_0-9]+'/.test(lines[i])) members++;
        }
        expect(members, 'EffectAST should still declare hundreds of effect types').toBeGreaterThan(200);
    });
});
