import { describe, it, expect } from 'vitest';
import { extractPartialGate } from '../../../engine/conditions/partial';
import { evaluateLegacyCondition } from '../../../engine/conditions/legacy';

const halves = (text: string) => {
    const partial = extractPartialGate(text);
    return partial && [partial.whenMet, partial.otherwise, !!partial.also];
};
const C = 'you have a location in play';

describe('splitting an ability at a clause that governs part of it', () => {
    it('keeps what starts the ability on both halves', () => {
        expect(halves(`⟳, 1 ⬡ — Draw a card. If ${C}, draw 2 cards instead.`))
            .toEqual(['⟳, 1 ⬡ — draw 2 cards', '⟳, 1 ⬡ — Draw a card', false]);
        expect(halves(`Whenever this character quests, draw a card. If ${C}, gain 1 lore.`))
            .toEqual(['Whenever this character quests, gain 1 lore', 'Whenever this character quests, draw a card', true]);
        expect(halves(`At the start of your turn, if ${C}, draw a card. Otherwise, gain 1 lore.`))
            .toEqual(['At the start of your turn, draw a card', 'At the start of your turn, gain 1 lore', false]);
    });

    it('leaves alone what it does not fully understand', () => {
        for (const text of [
            'Draw a card. If the moon is full, draw 2 cards instead.',
            `Draw a card. If ${C}, you may draw 2 cards instead.`,
            `Draw a card. Gain 1 lore. If ${C}, gain 2 lore instead.`,
            `Draw a card. If ${C}, gain 1 lore. Then, banish this item.`,
            `If ${C}, banish chosen item. Otherwise, put it on the bottom of your deck.`,
            `If ${C}, draw a card.`,
            'Draw a card.',
        ]) expect(extractPartialGate(text), text).toBeNull();
    });

    it('fails closed when the condition is empty or unknown', () => {
        const ctx = { turnManager: null, player: null };
        expect(evaluateLegacyCondition({ type: 'gate' }, ctx)).toBe(false);
        expect(evaluateLegacyCondition({ type: 'gate', gate: [{ type: 'no_such_condition' }] }, ctx)).toBe(false);
    });
});
