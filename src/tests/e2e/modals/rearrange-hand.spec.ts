import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Test: Modal - REARRANGE_HAND
 *
 * Tests abilities that put cards from hand back onto the deck.
 * Card: Hypnotic Deduction (cost 2) — "Draw 3 cards, then put 2 cards from your
 * hand on the top of your deck in any order."
 */

test.describe('Modal: Rearrange Hand', () => {

    test('should allow selecting cards from hand to put on deck', async ({ gamePage }) => {
        await gamePage.loadTestGame();

        // Hand: Hypnotic Deduction + 2 cards to put back. Ink: 2 (its real cost).
        // Deck: 3 cards to draw.
        await gamePage.injectState({
            player1: {
                hand: ['Hypnotic Deduction', 'Mickey Mouse - Detective', 'Donald Duck - Boisterous Fowl'],
                inkwell: Array(2).fill('Mickey Mouse - True Friend'), // Hypnotic Deduction costs 2
                deck: ['Magic Broom - Bucket Brigade', 'Magic Broom - Bucket Brigade', 'Magic Broom - Bucket Brigade'],
                play: []
            },
            turnPlayer: 'player1'
        });

        await gamePage.page.waitForTimeout(500);

        // Play it. It first draws 3 (hand 2 -> 5), then opens the "Choose 2 cards to
        // put on top of your deck" modal.
        await gamePage.playCardFromHand('Hypnotic Deduction');

        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toBeVisible({ timeout: 10000 });
        await expect(modal).toContainText(/put 2 card/i);

        // Pick the two originally-held cards to return to the deck.
        await modal.getByRole('button', { name: /Mickey Mouse - Detective/i }).first().click();
        await modal.getByRole('button', { name: /Donald Duck - Boisterous Fowl/i }).first().click();

        // Confirm (this picker's confirm button reads "Select a target").
        const confirmBtn = modal.locator('button')
            .filter({ hasText: /Confirm|Select a target|Done|OK\b/i }).first();
        await expect(confirmBtn).toBeEnabled();
        await confirmBtn.click();

        await expect(modal).toBeHidden();

        // Outcome (engine state): the two chosen cards left the hand (5 - 2 = 3),
        // and both are back on the deck.
        const state = await gamePage.getEngineState();
        const hand = state.players.player1.hand.map((c: any) => c.fullName || c.name);
        expect(hand.length, 'hand should have 3 cards after putting 2 back').toBe(3);
        expect(hand.some((n: string) => n.includes('Mickey Mouse - Detective')),
            'Mickey should no longer be in hand').toBe(false);
        expect(hand.some((n: string) => n.includes('Donald Duck - Boisterous Fowl')),
            'Donald should no longer be in hand').toBe(false);

        const deck = state.players.player1.deck.map((c: any) => c.fullName || c.name);
        expect(deck.some((n: string) => n.includes('Mickey Mouse - Detective')),
            'Mickey should be on the deck').toBe(true);
        expect(deck.some((n: string) => n.includes('Donald Duck - Boisterous Fowl')),
            'Donald should be on the deck').toBe(true);
    });

});
