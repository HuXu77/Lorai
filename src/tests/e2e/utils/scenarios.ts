/**
 * Scenario Helpers
 * 
 * Helper functions to simplify E2E test setup and avoid hardcoding state (like ink counts).
 */

import allCardsData from '../../../../allCards.json';

const allCards = (allCardsData as any).cards || [];

/**
 * Returns an array of generic ink cards of the specified length.
 * Usage: withInk(8)
 */
export function withInk(count: number): string[] {
    return Array(count).fill('Generic Ink');
}

/**
 * Returns the amount of ink required to play the specified card.
 * Usage: withInk(enoughFor('Elsa - Spirit of Winter'))
 */
export function enoughFor(cardName: string): number {
    const card = allCards.find((c: any) => (c.fullName || c.name) === cardName);
    if (!card) {
        throw new Error(`enoughFor: Card "${cardName}" not found in allCards.json`);
    }
    // Cards usually have cost. If they don't, return 0 or default
    return card.cost || 0;
}

/**
 * Common setup scenarios can be added here.
 * For example, starting with a basic board state.
 */
