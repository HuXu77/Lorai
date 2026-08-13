import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';

/**
 * Guard for the single put-card-under cure (APP-614).
 *
 * Placing a card under a host was hand-rolled at five sites, none emitting `CARD_PUT_UNDER`,
 * and split across two representations (`host.cardsUnder` vs `host.meta.cardsUnder`). All
 * placement now routes through `putCardUnder` (effects/put-card-under.ts), the only emitter,
 * which keeps both representations as one array.
 *
 *   1. SINGLE EMIT — `CARD_PUT_UNDER` is emitted from exactly one engine file.
 *   2. RATCHET — hand-rolled `.cardsUnder.push(` outside that helper may only shrink. A new
 *      placement must go through putCardUnder (so the event fires and the two arrays stay in
 *      sync). Comments are stripped so the dead legacy switch in actions.ts is not counted.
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

function stripComments(src: string): string {
    return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

describe('put-card-under is centralized in putCardUnder', () => {
    it('emits CARD_PUT_UNDER from exactly one engine file (put-card-under.ts)', () => {
        const emitters = walk(ENGINE).filter(f =>
            /emitEvent\(\s*GameEvent\.CARD_PUT_UNDER|emitEvent\(\s*['"]card_put_under['"]/.test(
                fs.readFileSync(f, 'utf8')
            )
        ).map(f => path.relative(ENGINE, f));

        expect(
            emitters,
            'CARD_PUT_UNDER must be emitted only from effects/put-card-under.ts.'
        ).toEqual(['effects/put-card-under.ts']);
    });

    const PUSH = /\.cardsUnder\.push\(/g;
    const BASELINE = 0;

    it(`has at most ${BASELINE} hand-rolled cardsUnder.push outside put-card-under.ts (may only shrink)`, () => {
        let count = 0;
        const hits: string[] = [];
        for (const f of walk(ENGINE)) {
            if (f.endsWith(path.join('effects', 'put-card-under.ts'))) continue;
            const matches = stripComments(fs.readFileSync(f, 'utf8')).match(PUSH) || [];
            if (matches.length) hits.push(`${path.relative(ENGINE, f)} (${matches.length})`);
            count += matches.length;
        }
        expect(
            count,
            `${count} hand-rolled cardsUnder.push outside put-card-under.ts; ratchet is ${BASELINE}.\n` +
            `${hits.join('\n')}\nRoute the placement through putCardUnder.`
        ).toBeLessThanOrEqual(BASELINE);
    });
});
