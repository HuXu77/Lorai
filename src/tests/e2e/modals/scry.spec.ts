import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Test: Modal - SCRY
 *
 * Tests the scry modal for looking at and reordering top cards.
 * Uses: Ursula's Cauldron — Item (cost 2) with PEER INTO THE DEPTHS:
 * "⟳ — Look at the top 2 cards of your deck. Put one on the top of your deck
 *  and the other on the bottom."
 */

test.describe('Modal: Scry', () => {

    test('should allow reordering cards with Scry', async ({ gamePage }) => {

        const cardName = "Ursula's Cauldron";
        // Engine deck arrays are bottom-first: the LAST entry is the top of the deck.
        const secondFromTop = 'Mickey Mouse - Detective';
        const topCard = 'Donald Duck - Boisterous Fowl';

        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                // Already in play; the ability's only cost is an exert.
                play: [{ name: cardName, turnPlayed: 0, ready: true }],
                deck: [secondFromTop, topCard],
                hand: [],
                inkwell: [],
                lore: 0
            },
            player2: {
                deck: ['Mickey Mouse - True Friend'],
                hand: [], play: [], inkwell: [], lore: 0
            },
            turnPlayer: 'player1'
        });

        // Activate the Cauldron: click it in play to open its action menu.
        await gamePage.clickCardInPlay(cardName);
        const actionMenu = gamePage.page.locator('[role="dialog"]').first();
        await expect(actionMenu).toBeVisible({ timeout: 5000 });

        // The menu button is labelled with the ability's effect text, not the
        // ability name ("PEER INTO THE DEPTHS" never appears on the button).
        const abilityBtn = actionMenu.locator('button')
            .filter({ hasText: /Look at the top 2 cards of your deck/i }).first();
        await expect(abilityBtn).toBeVisible({ timeout: 5000 });
        await abilityBtn.click();

        // The scry modal shows a "Top of Deck" / "Bottom of Deck" pair of columns.
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toBeVisible({ timeout: 10000 });
        await expect(modal).toContainText(/Top of Deck/i);
        await expect(modal).toContainText(/Bottom of Deck/i);

        // Both revealed cards start in the "Top of Deck" column, listed top-most
        // first. Send the top-most one to the bottom, leaving the other on top.
        await modal.locator('button').filter({ hasText: /To Bottom/i }).first().click();
        await expect(modal).toContainText(/Bottom of Deck \(1\)/i);

        await modal.locator('button').filter({ hasText: /Confirm Order/i }).first().click();
        await expect(modal).not.toBeVisible();

        // Outcome in engine state: the two cards swapped places — the card that was
        // on top is now on the bottom (index 0) and vice versa.
        const state = await gamePage.getEngineState();
        const deck = state.players.player1.deck.map((c: any) => c.fullName || c.name);
        expect(deck).toEqual([topCard, secondFromTop]);

        // The item exerted to pay the ability's cost.
        const cauldron = state.players.player1.play
            .find((c: any) => (c.fullName || c.name) === cardName);
        expect(cauldron.ready, 'Ursula\'s Cauldron should be exerted after activating').toBe(false);
    });

});
