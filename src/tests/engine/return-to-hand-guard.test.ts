import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';

/**
 * Guard for the single return-to-hand cure (APP-614).
 *
 * Returning a card to hand was hand-rolled at ~10 sites; none emitted `CARD_RETURNED_TO_HAND`,
 * so three "returned to hand" triggers were dead. All returns now route through
 * `returnCardToHand` (combat/return-to-hand.ts), the only place the event is emitted.
 *
 * SINGLE EMIT — `CARD_RETURNED_TO_HAND` is emitted from exactly one engine file. A second
 * emitter would re-fork "a card was returned to hand" and let the fromZone semantics drift.
 * (A ratchet on raw `moveCardToZone(…, Hand)` is intentionally NOT used here: deck → hand
 * draws/searches legitimately move to hand and must NOT route through the return helper.)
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

describe('return-to-hand is centralized in returnCardToHand', () => {
    it('emits CARD_RETURNED_TO_HAND from exactly one engine file (return-to-hand.ts)', () => {
        const emitters = walk(ENGINE).filter(f =>
            /emitEvent\(\s*GameEvent\.CARD_RETURNED_TO_HAND|emitEvent\(\s*['"]card_returned_to_hand['"]/.test(
                fs.readFileSync(f, 'utf8')
            )
        ).map(f => path.relative(ENGINE, f));

        expect(
            emitters,
            'CARD_RETURNED_TO_HAND must be emitted only from combat/return-to-hand.ts. Route the ' +
            'return through returnCardToHand (it carries fromZone) instead of emitting elsewhere.'
        ).toEqual(['combat/return-to-hand.ts']);
    });
});
