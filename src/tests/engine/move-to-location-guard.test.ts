import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';

/**
 * Guard for the single move-to-location cure (APP-614).
 *
 * Moving a character to a location was a bare `character.locationId = …` at three sites, none
 * emitting `CARD_MOVED_TO_LOCATION`, so five "moves to a location" cards were dead. Moves now
 * route through `moveCharacterToLocation` (game-actions/move-to-location.ts), the only place the
 * event is emitted.
 *
 *   1. SINGLE EMIT — `CARD_MOVED_TO_LOCATION` is emitted from exactly one engine file.
 *   2. RATCHET — direct `character.locationId = …` assignments outside that helper may only
 *      shrink. The residual site is the buggy legacy `ready-exert-family` path (it sets
 *      `.location`, not `.locationId`, and is unreached — move_to_location routes to the
 *      location family); a NEW hand-rolled move must go through moveCharacterToLocation.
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

describe('move-to-location is centralized in moveCharacterToLocation', () => {
    it('emits CARD_MOVED_TO_LOCATION from exactly one engine file (move-to-location.ts)', () => {
        const emitters = walk(ENGINE).filter(f =>
            /emitEvent\(\s*GameEvent\.CARD_MOVED_TO_LOCATION|emitEvent\(\s*['"]card_moved_to_location['"]/.test(
                fs.readFileSync(f, 'utf8')
            )
        ).map(f => path.relative(ENGINE, f));

        expect(
            emitters,
            'CARD_MOVED_TO_LOCATION must be emitted only from game-actions/move-to-location.ts.'
        ).toEqual(['game-actions/move-to-location.ts']);
    });

    // Assigning locationId is how a character is placed at a location. `=(?!=)` excludes the
    // `===`/`==` comparisons (e.g. "already at this location?" checks), which are not moves.
    const ASSIGN = /\.locationId\s*=(?!=)/g;
    const BASELINE = 0;

    it(`has at most ${BASELINE} hand-rolled locationId assignments outside move-to-location.ts (may only shrink)`, () => {
        let count = 0;
        const hits: string[] = [];
        for (const f of walk(ENGINE)) {
            if (f.endsWith(path.join('game-actions', 'move-to-location.ts'))) continue;
            const matches = stripComments(fs.readFileSync(f, 'utf8')).match(ASSIGN) || [];
            if (matches.length) hits.push(`${path.relative(ENGINE, f)} (${matches.length})`);
            count += matches.length;
        }
        expect(
            count,
            `${count} hand-rolled locationId assignments outside move-to-location.ts; ratchet is ` +
            `${BASELINE}.\n${hits.join('\n')}\nRoute the move through moveCharacterToLocation.`
        ).toBeLessThanOrEqual(BASELINE);
    });
});
