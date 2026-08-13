import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';

/**
 * Guard for the single-heal cure (APP-614 / architecture-review §7-class de-duplication).
 *
 * Removing damage was hand-rolled at eight sites, each with its own clamp, and none emitting
 * `CARD_HEALED` — which is why the six "whenever you remove damage" cards were dead. All heals
 * now route through `healCharacter` in combat/healing.ts, the one place that emits the event.
 *
 *   1. SINGLE EMIT — `CARD_HEALED` is emitted from exactly one engine file (healing.ts). A
 *      second emit site would mean two competing definitions of "a heal happened" again.
 *   2. RATCHET — hand-rolled damage-REDUCTION idioms outside healing.ts may only shrink.
 *      The residual sites are damage-MOVE ("move N damage from A to B"), a distinct mechanic;
 *      a new `card.damage -= n` for a heal must go through healCharacter instead. Comments are
 *      stripped first so the dead commented-out legacy switch in actions.ts is not counted.
 */

const ENGINE = path.resolve(__dirname, '../../engine');

function walk(dir: string): string[] {
    const out: string[] = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...walk(full));
        else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') && !e.name.endsWith('.spec.ts')) {
            out.push(full);
        }
    }
    return out;
}

/** Remove block and line comments so dead commented-out code is not counted. */
function stripComments(src: string): string {
    return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

describe('healing is centralized in healCharacter', () => {
    it('emits CARD_HEALED from exactly one engine file (healing.ts)', () => {
        const emitters = walk(ENGINE).filter(f =>
            /emitEvent\(\s*GameEvent\.CARD_HEALED|emitEvent\(\s*['"]card_healed['"]/.test(
                fs.readFileSync(f, 'utf8')
            )
        ).map(f => path.relative(ENGINE, f));

        expect(
            emitters,
            'CARD_HEALED must be emitted only from combat/healing.ts. A second emitter re-forks ' +
            'the definition of "a heal happened" — route the heal through healCharacter instead.'
        ).toEqual(['combat/healing.ts']);
    });

    // Damage-reduction idioms: `x.damage -= n`, `x.damage = <ident> - n`, `x.damage = Math.max(0,`.
    const REDUCE = /\.damage\s*-=|\.damage\s*=\s*Math\.max\(\s*0\s*,|\.damage\s*=\s*[A-Za-z_][\w.]*\s*-\s*/g;
    // Only damage-MOVE sites remain (executor + resolve): "move N damage from A to B".
    const BASELINE = 2;

    it(`has at most ${BASELINE} hand-rolled damage-reduction sites outside healing.ts (may only shrink)`, () => {
        let count = 0;
        const hits: string[] = [];
        for (const f of walk(ENGINE)) {
            if (f.endsWith(path.join('combat', 'healing.ts'))) continue;
            const matches = stripComments(fs.readFileSync(f, 'utf8')).match(REDUCE) || [];
            if (matches.length) hits.push(`${path.relative(ENGINE, f)} (${matches.length})`);
            count += matches.length;
        }
        expect(
            count,
            `${count} hand-rolled damage reductions outside healing.ts; ratchet is ${BASELINE}.\n` +
            hits.join('\n') +
            `\nA new heal must call healCharacter (so CARD_HEALED fires). If this is a damage-MOVE, ` +
            `raise the baseline with a note.`
        ).toBeLessThanOrEqual(BASELINE);
    });
});
