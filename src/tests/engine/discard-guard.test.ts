import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';

/**
 * Every discard goes through engine/effects/discard.ts: it is the only place that asks whether the
 * player discards at all (Kronk - Laid Back), and that announces the discard.
 *
 * A hand-rolled discard was a bare `moveCardToZone(…, ZoneType.Discard)`, usually with no event. The
 * cards that go to the discard from somewhere else (banished, milled, played) do need that call, so
 * each file that has one is listed with how many and why. Lower a count when one goes; for a new one,
 * make sure the card does not come from a hand.
 */
const ENGINE = path.resolve(__dirname, '../../engine');

const NOT_DISCARDS: Record<string, [number, string]> = {
    'effects/discard.ts': [1, 'the one discard'],
    'game-actions/play-card-action.ts': [1, 'an action that is played'],
    'combat/banishment.ts': [1, 'banished'],
    'abilities/executor.ts': [1, 'banished'],
    'abilities/families/challenge-family.ts': [2, 'banished'],
    'abilities/families/ready-exert-family.ts': [2, 'banished'],
    'abilities/families/zone-family.ts': [1, 'banished'],
    'abilities/families/deck-manipulation-family.ts': [3, 'milled twice; a play that is undone'],
    'abilities/families/specialized-effects-family.ts': [1, 'revealed from the deck'],
};

function walk(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return walk(full);
        return entry.name.endsWith('.ts') && !/\.(test|spec)\.ts$/.test(entry.name) ? [full] : [];
    });
}

const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const moves = (src: string) => (stripComments(src).match(/moveCard(?:ToZone)?\([^;]*?ZoneType\.Discard/g) ?? []).length;
const emits = (src: string) => /emit(?:Event)?\(\s*(?:GameEvent\.CARD_DISCARDED|['"]card_discarded)/.test(stripComments(src));

const sources = walk(ENGINE).map(file => [path.relative(ENGINE, file), fs.readFileSync(file, 'utf8')]);

describe('Discarding from hand happens in one place', () => {
    it('no other file moves a card to the discard, beyond the known moves that are not discards', () => {
        const found = Object.fromEntries(sources.map(([file, src]) => [file, moves(src)]).filter(([, count]) => count));
        const allowed = Object.fromEntries(Object.entries(NOT_DISCARDS).map(([file, [count]]) => [file, count]));
        expect(found, 'use discardCards / chooseAndDiscard from effects/discard.ts').toEqual(allowed);
    });

    it('CARD_DISCARDED is emitted only there', () => {
        expect(sources.filter(([, src]) => emits(src)).map(([file]) => file)).toEqual(['effects/discard.ts']);
    });

    it('can fail', () => {
        expect(moves('opponent.hand.forEach(c => { moveCardToZone(opponent, c, ZoneType.Discard); });')).toBe(1);
        expect(moves('moveCardToZone(p, c, ZoneType.Hand); trackZoneChange(c, ZoneType.Hand, ZoneType.Discard);')).toBe(0);
        expect(moves('// moveCardToZone(p, c, ZoneType.Discard)')).toBe(0);
        expect(emits("this.turnManager.eventBus?.emit(GameEvent.CARD_DISCARDED, {})")).toBe(true);
    });
});
