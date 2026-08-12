import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';

/**
 * Guard: `card.zone` is always the `ZoneType` enum, never a bare string (architecture-review §6).
 *
 * The engine split into two camps — some code wrote/compared `card.zone` as the enum
 * (`ZoneType.Play` === 'Play'), some as a lowercase string ('play'). A comparison across the
 * split silently failed: `card.zone !== ZoneType.Play` was TRUE for a card written `'play'`, so
 * "is this in play?" answered wrong. `banishCard` gated on exactly this and refused to banish.
 *
 * All zone literals were normalized to the enum. This guard forbids a string-literal zone
 * value (either case) from reappearing in engine source, so the split cannot re-open. Proven
 * able to fail: write `card.zone = 'play'` anywhere under src/engine and this goes red.
 */
const ENGINE_DIR = path.resolve(__dirname, '../../engine');

function walk(dir: string): string[] {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.spec.ts')) {
            out.push(full);
        }
    }
    return out;
}

// `.zone` assigned or compared to a bare string literal naming a zone (any case).
const OFFENDING = /\.zone\s*(?:={1,3}|!==?|)\s*['"](play|hand|discard|deck|inkwell|banished|exile)['"]/i;
const OFF_BOOK_EXILE = /\.exile\b|(?:type\s*:\s*|case\s+)['"](?:exile|return_from_exile)['"]/i;

describe('card.zone is the ZoneType enum, never a bare string', () => {
    it('no engine source assigns or compares .zone to a string zone literal', () => {
        const offenders: string[] = [];
        for (const file of walk(ENGINE_DIR)) {
            const lines = fs.readFileSync(file, 'utf8').split('\n');
            lines.forEach((line, i) => {
                const t = line.trimStart();
                if (t.startsWith('*') || t.startsWith('//') || t.startsWith('/*')) return; // skip comments
                if (OFFENDING.test(line)) {
                    offenders.push(`${path.relative(ENGINE_DIR, file)}:${i + 1}  ${line.trim()}`);
                }
            });
        }
        expect(
            offenders,
            'These use a string zone literal instead of the ZoneType enum — that is the ' +
            'case-mismatch bug class (a lowercase zone silently fails an enum comparison):\n' +
            offenders.join('\n')
        ).toEqual([]);
    });
});

describe('the engine has no off-book exile zone', () => {
    it('does not model exile through ad-hoc player state or effect types', () => {
        const offenders: string[] = [];
        for (const file of walk(ENGINE_DIR)) {
            const lines = fs.readFileSync(file, 'utf8').split('\n');
            lines.forEach((line, i) => {
                const t = line.trimStart();
                if (t.startsWith('*') || t.startsWith('//') || t.startsWith('/*')) return;
                if (OFF_BOOK_EXILE.test(line)) {
                    offenders.push(`${path.relative(ENGINE_DIR, file)}:${i + 1}  ${line.trim()}`);
                }
            });
        }
        expect(
            offenders,
            'Lorcana has no exile zone. Banish cards through the canonical banishment flow; ' +
            'do not add ad-hoc player.exile state or exile effect types:\n' + offenders.join('\n')
        ).toEqual([]);
    });
});
