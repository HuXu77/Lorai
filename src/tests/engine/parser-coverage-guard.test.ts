import { describe, it, expect } from 'vitest';
import { parseToAbilityDefinition } from '../../engine/ability-parser';
import { ManualOverrides } from '../../engine/parsers/manual-overrides';
import { fixedGaps, isGap } from './hyperia-city-gaps';

const allCards = require('../../../allCards.json');

/**
 * Parser coverage guards — catch SILENT ability loss.
 *
 * The dangerous failure mode isn't a card that fails to parse (that's visible in the
 * coverage matrix). It's a card that parses *partially*: it reports abilities, looks
 * healthy to every metric, and quietly does nothing when played.
 *
 * Real examples found this way:
 *  - "Be Prepared" — a song whose effect is "Banish all characters." Only its sing-cost
 *    ability parsed, so playing it had no effect at all. The parser snapshot had been
 *    recording abilityCount: 1 as correct for a long time.
 *  - "Second Star to the Right" — parsed 2 abilities, both `sing_together`. Its actual
 *    effect ("Chosen player draws 5 cards.") was silently dropped.
 *
 * These are ratchet tests: they pin the CURRENT number of known-broken cards so the
 * count can only go down. A new set that reintroduces the problem fails the build
 * instead of shipping inert cards. When you fix one, lower the baseline.
 */

const uniqueCards = (() => {
    const seen = new Map<string, any>();
    for (const c of allCards.cards) {
        if (c.fullName && !seen.has(c.fullName)) seen.set(c.fullName, c);
    }
    return [...seen.values()];
})();

function parsedEffectTypes(card: any): string[] {
    let defs: any[] = [];
    try {
        defs = parseToAbilityDefinition(card) as any[];
    } catch {
        return [];
    }
    return defs.flatMap(d => (d.effects || []).map((e: any) => String(e?.type ?? '')));
}

describe('Parser coverage guards', () => {
    /**
     * A Song is an Action whose text includes the "can ⟳ to sing this song" clause.
     * Its OTHER section is the real effect. If parsing yields only sing-related
     * effects, the card is inert: singable, but does nothing on resolution.
     */
    const songs = uniqueCards.filter(c => {
        if (c.type !== 'Action') return false;
        const secs: string[] = (c.fullTextSections || []).filter((t: string) => t && t.trim());
        return secs.some(s => /sing this song/i.test(s));
    });

    const inertSongs = songs
        .filter(c => !ManualOverrides[c.fullName])
        .filter(c => {
            const types = parsedEffectTypes(c);
            // No effects at all, or nothing beyond the sing machinery.
            return types.filter(t => !/sing/i.test(t)).length === 0;
        })
        .map(c => c.fullName)
        .sort();

    it('found songs to check', () => {
        expect(songs.length).toBeGreaterThan(20);
    });

    it('does not add new inert songs (ratchet — lower this when you fix one)', () => {
        // Baseline lowered 2026-08-04: 9 -> 5 after fixing Sing Together song detection
        // and adding generic mill parsing. 5 -> 2 as further shapes landed.
        // 2 -> 1 (2026-08-14): "The Islands I Pulled from the Sea" (search_deck override).
        // 1 -> 0 (2026-08-14): "We Know the Way" (bespoke we_know_the_way handler). Both have
        // passing EXECUTION tests in inert-songs.test.ts. NO inert songs remain — a new one is a
        // hard failure. If a song ever drops its real effect again, this goes red.
        const KNOWN_INERT = 0;


        expect(
            inertSongs.length,
            `Inert songs (parse only their sing clause, real effect dropped):\n  ${inertSongs.join('\n  ')}\n` +
            `Baseline is ${KNOWN_INERT}. If this went UP, a change dropped a song's effect. ` +
            `If it went DOWN, lower the baseline.`
        ).toBeLessThanOrEqual(KNOWN_INERT);
    });

    /**
     * Cards the parser cannot handle at all. Tracked so the number can only shrink —
     * the fix direction is generalizing the parser, not adding per-card overrides.
     */
    it('does not increase the number of completely unparseable cards', () => {
        const allUnparseable = uniqueCards.filter(c => {
            const hasAbility = !!((c.abilities || []).length || (c.fullTextSections || []).length);
            if (!hasAbility) return false;
            if (ManualOverrides[c.fullName]) return false; // handled by an override
            return parsedEffectTypes(c).length === 0 && (() => {
                let defs: any[] = [];
                try { defs = parseToAbilityDefinition(c) as any[]; } catch { return true; }
                return defs.length === 0;
            })();
        });

        expect(fixedGaps('unparseable', allUnparseable.map(c => c.fullName)), 'fixed: remove them from hyperia-city-gaps.ts').toEqual([]);
        const unparseable = allUnparseable.filter(c => !isGap('unparseable', c.fullName));

        // Baseline captured 2026-08-04 (3 cards outside the override list).
        const KNOWN_UNPARSEABLE = 3;
        expect(
            unparseable.length,
            `Unparseable cards:\n  ${unparseable.map(c => c.fullName).join('\n  ')}\n` +
            `Baseline is ${KNOWN_UNPARSEABLE}.`
        ).toBeLessThanOrEqual(KNOWN_UNPARSEABLE);
    });

    it("captures the Shift condition for Baymax's Charging Station", () => {
        const baymax = uniqueCards.find(c => c.fullName === "Baymax's Charging Station");
        expect(baymax).toBeDefined();

        const defs = parseToAbilityDefinition(baymax) as any[];
        expect(defs.length).toBeGreaterThan(0);
        
        // Assert the shift condition was captured on the trigger ability
        const triggerAbility = defs.find(d => d.type === 'triggered' && d.event === 'card_played');
        expect(triggerAbility).toBeDefined();
        expect(triggerAbility.eventConditions).toBeDefined();
        expect(triggerAbility.eventConditions).toContainEqual({ type: 'played_via_shift' });
    });
});
