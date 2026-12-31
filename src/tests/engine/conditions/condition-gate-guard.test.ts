import { describe, it, expect } from 'vitest';
import { CONDITION_RULES, extractGate, gateOpen } from '../../../engine/conditions';
import { ClauseGroup, findDroppedClauses, findDroppedConditions } from './dropped-conditions';
import { fixedGaps, isGap } from '../hyperia-city-gaps';

/** Ratchet: lower when conditions are fixed, never raise. Run with PRINT_DROPPED=1 to list them. */
const MAX_DROPPED = 0;

/**
 * The same ratchet for what that check cannot see: "while"/"unless", reprints with other wording,
 * and actions without an `abilities` array. Keyed by the roadmap item that owns the clause; `open`
 * has no owner yet. See dropped-conditions.ts for what each group means.
 */
const MAX_CLAUSES: Record<ClauseGroup, Record<string, number>> = {
    while: {},
    reprint: {},
    action: {},
    later: {},
    loose: {},
};

/** The card in "[14] Card :: clause". */
const cardOf = (label: string) => label.replace(/^\[\w+\] /, '').split(' :: ')[0];

describe('No card may silently lose its "if …" condition', () => {
    it('does not drop more conditions than the ratchet allows', () => {
        const all = findDroppedConditions();
        const dropped = all.filter(line => !isGap('condition', cardOf(line)));
        expect(fixedGaps('condition', all.map(cardOf)), 'fixed: remove them from hyperia-city-gaps.ts').toEqual([]);
        if (process.env.PRINT_DROPPED) process.stdout.write(`\nDROPPED ${dropped.length}\n${dropped.join('\n')}\n`);
        expect(dropped.length, `Dropped conditions:\n  ${dropped.join('\n  ')}`).toBeLessThanOrEqual(MAX_DROPPED);
    });

    it('does not drop more clauses of any other kind than their ratchets allow', () => {
        const all = findDroppedClauses();
        const dropped = all.filter(d => !isGap('clause', cardOf(d.card)));
        expect(fixedGaps('clause', all.map(d => cardOf(d.card))), 'fixed: remove them from hyperia-city-gaps.ts').toEqual([]);
        const lines = dropped.map(d => `${d.group} | ${d.reason} | ${d.card} :: ${d.clause}`).sort();
        if (process.env.PRINT_DROPPED) process.stdout.write(`\nDROPPED CLAUSES ${lines.length}\n${lines.join('\n')}\n`);
        const over: string[] = [];
        for (const group of Object.keys(MAX_CLAUSES) as ClauseGroup[]) {
            const inGroup = dropped.filter(d => d.group === group);
            for (const reason of new Set(inGroup.map(d => d.reason))) {
                const count = inGroup.filter(d => d.reason === reason).length;
                const max = MAX_CLAUSES[group][reason] ?? 0;
                if (count > max) over.push(`${group} / ${reason}: ${count}, allowed ${max}`);
            }
        }
        expect(over, `Dropped clauses:\n  ${lines.join('\n  ')}`).toEqual([]);
    });

    describe('the clause check notices each kind of loss', () => {
        const card = (fullName: string, text: string, extra: any = {}) => ({
            id: 1, setCode: '0', fullName, type: 'Character',
            abilities: [{ type: 'static', effect: text, fullText: text }], fullTextSections: [text], ...extra,
        });
        const buff = (gate?: any[]) => [{ type: 'static', effects: [{ type: 'modify_stats' }], gate }];
        const groups = (cards: any[], parse: (c: any) => any[]) => findDroppedClauses(cards, parse).map(d => d.group);
        const WHILE = 'While you have another Hero character in play, this character gets +1 ◊.';
        const IF = 'If you have another Hero character in play, this character gets +1 ◊.';

        it('"while"', () => {
            expect(groups([card('A', WHILE)], () => buff())).toEqual(['while']);
            expect(groups([card('A', WHILE)], () => buff([{ type: 'gate_card_count' }]))).toEqual([]);
        });

        it('a reprint worded differently', () => {
            const plain = card('A', 'This character gets +1 ◊.');
            expect(groups([plain, card('A', IF)], () => buff())).toEqual(['reprint']);
            expect(groups([plain, card('A', IF)], () => buff([{ type: 'gate_card_count' }]))).toEqual([]);
        });

        it('an action without an `abilities` array', () => {
            const action = card('A', 'Draw a card. If you have a location in play, gain 1 lore.', { type: 'Action', abilities: undefined });
            expect(groups([action], () => [{ type: 'activated', effects: [{ type: 'draw' }] }])).toEqual(['action']);
            expect(groups([action], () => [{ type: 'activated', effects: [{ type: 'conditional' }] }])).toEqual([]);
        });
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
