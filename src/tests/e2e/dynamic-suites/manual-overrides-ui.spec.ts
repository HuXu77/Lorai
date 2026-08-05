import { test, expect } from '../fixtures/game-fixture';

test.describe('Manual Overrides UI Tests', () => {

    test("Kristoffs Lute - Modal Choice (choose_one) UI", async ({ gamePage }) => {
        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                hand: [],
                inkwell: ['Generic Ink', 'Generic Ink'],
                deck: ['Mickey Mouse - True Friend'], // The card that will be revealed
                play: [{ name: "Kristoff's Lute", ready: true, turnPlayed: 0 }]
            },
            player2: {
                deck: ['Generic Ink']
            },
            turnPlayer: 'player1'
        });

        // Wait for state to settle
        await gamePage.page.waitForTimeout(2000);

        // Click Kristoff's Lute in play area
        await gamePage.clickCardInPlay("Kristoff's Lute");

        // The card detail modal opens
        const detailModal = gamePage.page.locator('[role="dialog"]').filter({ hasText: "Kristoff's Lute" });
        await expect(detailModal).toBeVisible({ timeout: 5000 });

        // Click the ability button (Use Ability or similar, usually first button or named by ability)
        await detailModal.getByRole('button', { name: /Ability/i }).click();

        // Should see the modal choice for "Play top card as if in hand" vs "Put in discard"
        const choiceModal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(choiceModal).toBeVisible({ timeout: 5000 });
        
        // Assert the options are visible
        await expect(choiceModal.getByRole('button', { name: /Play top card as if in hand/i })).toBeVisible();
        await expect(choiceModal.getByRole('button', { name: /Put in discard/i })).toBeVisible();

        // Choose "Put in discard"
        await choiceModal.getByRole('button', { name: /Put in discard/i }).click();

        // The modal should close
        await expect(choiceModal).toBeHidden({ timeout: 5000 });
    });

    test('Cobra Bubbles - Dedicated Official - Target Selection UI', async ({ gamePage }) => {
        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                hand: [],
                deck: ['Generic Ink'],
                play: [{ name: "Cobra Bubbles - Dedicated Official", ready: true, turnPlayed: 0 }]
            },
            player2: {
                deck: ['Generic Ink'],
                play: [
                    { name: "Mickey Mouse - True Friend", ready: true, turnPlayed: 0 },
                    { name: "Lilo - Making a Wish", ready: true, turnPlayed: 0 }
                ]
            },
            turnPlayer: 'player1'
        });

        await gamePage.page.waitForTimeout(2000);

        // Quest with Cobra Bubbles
        await gamePage.clickCardInPlay("Cobra Bubbles - Dedicated Official");
        const detailModal = gamePage.page.locator('[role="dialog"]').filter({ hasText: "Cobra Bubbles - Dedicated Official" });
        await expect(detailModal).toBeVisible({ timeout: 5000 });
        
        await detailModal.getByRole('button', { name: /Quest/i }).click();

        // Should prompt to target an opposing character
        const choiceModal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(choiceModal).toBeVisible({ timeout: 5000 });
        
        // Verify it asks to choose a character
        await expect(gamePage.page.getByText(/choose|target/i).first()).toBeVisible();

        // Select Mickey Mouse
        const mickeyButton = choiceModal.getByRole('button', { name: /Mickey Mouse - True Friend/i });
        await expect(mickeyButton).toBeVisible();
        await mickeyButton.click();

        // Confirm
        const confirmBtn = choiceModal.getByRole('button', { name: /Confirm/i });
        await expect(confirmBtn).toBeEnabled();
        await confirmBtn.click();

        await expect(choiceModal).toBeHidden({ timeout: 5000 });
    });

    test('Bruno Madrigal - Seeing the Future - Scry Modal UI', async ({ gamePage }) => {
        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                hand: ["Bruno Madrigal - Seeing the Future"],
                inkwell: ['Generic Ink', 'Generic Ink', 'Generic Ink', 'Generic Ink', 'Generic Ink', 'Generic Ink'],
                deck: ['Mickey Mouse - True Friend'], // This will be the card we look at
                play: []
            },
            player2: {
                deck: ['Generic Ink']
            },
            turnPlayer: 'player1'
        });

        await gamePage.page.waitForTimeout(2000);

        // Play Bruno Madrigal
        await gamePage.clickCardInHand("Bruno Madrigal - Seeing the Future");
        const detailModal = gamePage.page.locator('[role="dialog"]').filter({ hasText: "Bruno Madrigal - Seeing the Future" });
        await expect(detailModal).toBeVisible({ timeout: 5000 });
        
        await detailModal.getByRole('button', { name: /Play/i }).first().click();

        // The target is "player", which resolves to self automatically in the engine.
        // It skips the optional trigger prompt and jumps straight to placement (Top or Bottom).
        const choiceModal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(choiceModal).toBeVisible({ timeout: 5000 });
        // Then we look at the top card and choose placement (Top or Bottom)
        await expect(choiceModal.getByRole('button', { name: /Top/i }).first()).toBeVisible({ timeout: 5000 });
        await choiceModal.getByRole('button', { name: /Bottom/i }).first().click();

        // Modal should close
        await expect(choiceModal).toBeHidden({ timeout: 5000 });
    });
});
