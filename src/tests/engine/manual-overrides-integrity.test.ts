import { describe, it, expect } from 'vitest';
import { ManualOverrides } from '../../engine/parsers/manual-overrides';
import { parseToAbilityDefinition } from '../../engine/ability-parser';

const allCards = require('../../../allCards.json');

/**
 * Integrity guardrails for the hand-written ability overrides.
 *
 * `ManualOverrides` bypasses the text parser entirely for ~83 uniquely-worded cards
 * (parseToAbilityDefinition early-returns on a name match). That is a reasonable way
 * to handle the genuine long tail — the parser produces ZERO abilities for every one
 * of them, and only 3 cards remain unhandled once they're applied.
 *
 * The risk is different from a parser bug: a hand-written AST is an unchecked *claim*
 * about what a card does. Nothing validates it, and 80 of the 83 have no test of any
 * kind. A typo'd effect type or a card rename would fail silently and permanently.
 *
 * These tests are the cheap safety net: they don't verify game behaviour (that needs
 * real specs), but they do catch structural rot and drift from the card database.
 */
describe('ManualOverrides integrity', () => {
    const names = Object.keys(ManualOverrides);

    const cardsByName = new Map<string, any>();
    for (const c of allCards.cards) {
        if (c.fullName && !cardsByName.has(c.fullName)) cardsByName.set(c.fullName, c);
    }

    it('has overrides to check', () => {
        expect(names.length).toBeGreaterThan(0);
    });

    it('every overridden card still exists in allCards.json (drift check)', () => {
        // Catches renames/errata: an override keyed to a name that no longer exists is
        // dead code, and the real card silently falls back to the parser (which yields
        // nothing for these cards).
        const missing = names.filter(n => !cardsByName.has(n));
        expect(missing, `Overrides reference cards not in allCards.json: ${missing.join(', ')}`).toEqual([]);
    });

    it('every override is a non-empty array of ability definitions', () => {
        const bad = names.filter(n => !Array.isArray(ManualOverrides[n]) || ManualOverrides[n].length === 0);
        expect(bad, `Overrides that are not a non-empty array: ${bad.join(', ')}`).toEqual([]);
    });

    it('every ability has a known type and a usable effects payload', () => {
        const knownTypes = new Set(['triggered', 'activated', 'static', 'keyword', 'resolution', 'modal']);
        const problems: string[] = [];

        for (const name of names) {
            ManualOverrides[name].forEach((def: any, i: number) => {
                if (!def || typeof def !== 'object') {
                    problems.push(`${name}[${i}]: not an object`);
                    return;
                }
                if (def.type && !knownTypes.has(def.type)) {
                    problems.push(`${name}[${i}]: unknown ability type "${def.type}"`);
                }
                // A definition must carry something executable: an effects array, a single
                // effect, or (for keyword-style defs) a keyword.
                const hasPayload =
                    (Array.isArray(def.effects) && def.effects.length > 0) ||
                    !!def.effect ||
                    !!def.keyword ||
                    Array.isArray(def.modes);
                if (!hasPayload) {
                    problems.push(`${name}[${i}]: no effects/effect/keyword/modes — would execute as a no-op`);
                }
                // Every effect entry needs a type, or the executor can't dispatch it.
                if (Array.isArray(def.effects)) {
                    def.effects.forEach((e: any, j: number) => {
                        if (!e || typeof e !== 'object' || !e.type) {
                            problems.push(`${name}[${i}].effects[${j}]: missing 'type'`);
                        }
                    });
                }
            });
        }

        expect(problems, `Malformed overrides:\n  ${problems.join('\n  ')}`).toEqual([]);
    });

    it('triggered overrides declare an event', () => {
        // A triggered ability with no event is never registered with the event bus and
        // silently never fires — exactly the class of bug (APP-003/APP-502) where an
        // effect existed but nothing ever ran it.
        const problems: string[] = [];
        for (const name of names) {
            ManualOverrides[name].forEach((def: any, i: number) => {
                if (def?.type === 'triggered' && !def.event) {
                    problems.push(`${name}[${i}]: triggered ability without 'event'`);
                }
            });
        }
        expect(problems, `Triggered overrides missing an event:\n  ${problems.join('\n  ')}`).toEqual([]);
    });

    it('each override actually takes effect (parser returns the override, not text parsing)', () => {
        // Guards the wiring itself: if the early-return in parseToAbilityDefinition were
        // removed or reordered, every one of these cards would silently lose its abilities.
        const notApplied: string[] = [];
        for (const name of names) {
            const card = cardsByName.get(name);
            if (!card) continue;
            const defs = parseToAbilityDefinition(card as any);
            if (!defs || defs.length !== ManualOverrides[name].length) {
                notApplied.push(name);
            }
        }
        expect(notApplied, `Overrides not applied by the parser: ${notApplied.join(', ')}`).toEqual([]);
    });
});
