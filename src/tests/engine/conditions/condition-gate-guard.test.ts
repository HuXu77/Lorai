import { describe, it, expect } from 'vitest';
import { CONDITION_RULES, extractGate, gateOpen } from '../../../engine/conditions';
import { findDroppedConditions } from './dropped-conditions';

/** Ratchet: lower when conditions are fixed, never raise. Run with PRINT_DROPPED=1 to list them. */
const MAX_DROPPED = 106;

describe('No card may silently lose its "if …" condition', () => {
    it('does not drop more conditions than the ratchet allows', () => {
        const dropped = findDroppedConditions();
        if (process.env.PRINT_DROPPED) process.stdout.write(`\nDROPPED ${dropped.length}\n${dropped.join('\n')}\n`);
        expect(dropped.length, `Dropped conditions:\n  ${dropped.join('\n  ')}`).toBeLessThanOrEqual(MAX_DROPPED);
    });

    it('gives every condition type exactly one rule', () => {
        const types = CONDITION_RULES.map(r => r.type);
        expect(new Set(types).size).toBe(types.length);
    });

    it('fails closed on a condition nothing evaluates', () => {
        expect(gateOpen([{ type: 'no_such_condition' }], { turnManager: null, player: null })).toBe(false);
    });

    it('lifts only a clause that governs the whole ability', () => {
        expect(extractGate('When you play this character, if you have a location in play, draw a card.')?.strippedText)
            .toBe('When you play this character, draw a card.');
        expect(extractGate('⟳ — If you have a location in play, gain 1 lore.')?.strippedText).toBe('⟳ — gain 1 lore.');
        expect(extractGate('Draw a card. If you have a location in play, draw another card.')).toBeNull();
        expect(extractGate('If you have a location in play, draw a card. Otherwise, gain 1 lore.')).toBeNull();
        expect(extractGate('When you play this character, if the moon is full, draw a card.')).toBeNull();
    });
});
