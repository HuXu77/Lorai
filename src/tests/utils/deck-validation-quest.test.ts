import { describe, expect, it } from 'vitest';
import { validateDeck } from '../../utils/deck-validation';

const { cards } = require('../../../allCards.json');

describe('Quest cards in a deck', () => {
    it('refuses every card of The Great Hunny Rescue, by name', () => {
        const quest = cards.filter((card: any) => card.setCode === 'Q3');
        expect(quest).toHaveLength(38);
        for (const { fullName } of quest) {
            const { isValid, errors } = validateDeck([fullName]);
            expect(isValid).toBe(false);
            expect(errors[0]).toContain(fullName);
        }
    });

    it('allows Hyperia City', () => {
        for (const card of cards.filter((card: any) => card.setCode === '14')) expect(validateDeck([card.fullName]).errors).toEqual([]);
    });
});
