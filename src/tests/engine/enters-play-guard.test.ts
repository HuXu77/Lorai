import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';

/**
 * Guard for CARD_ENTERS_PLAY (APP-614, the last revived dead event).
 *
 * A permanent entering play emits `CARD_ENTERS_PLAY` (self-gated in the bus) so "may enter play
 * exerted to…" triggers fire. It is emitted only from the play pipeline; a second emitter would
 * mean two competing notions of "entered play". Both emit sites live in play-card-action.ts
 * (normal/free play and Shift).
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

describe('CARD_ENTERS_PLAY is emitted only from the play pipeline', () => {
    it('emits CARD_ENTERS_PLAY from exactly one engine file (play-card-action.ts)', () => {
        const emitters = walk(ENGINE).filter(f =>
            /emitEvent\(\s*GameEvent\.CARD_ENTERS_PLAY|emitEvent\(\s*['"]card_enters_play['"]/.test(
                fs.readFileSync(f, 'utf8')
            )
        ).map(f => path.relative(ENGINE, f));

        expect(
            emitters,
            'CARD_ENTERS_PLAY must be emitted only from game-actions/play-card-action.ts.'
        ).toEqual(['game-actions/play-card-action.ts']);
    });
});
