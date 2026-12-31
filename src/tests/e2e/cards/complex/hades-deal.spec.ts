import { test, expect } from '../../fixtures/game-fixture';

test.describe('Hades - Looking for a Deal [Complex]', () => {

    test.beforeEach(async ({ gamePage }) => {
        gamePage.page.on('console', msg => console.log(`[BROWSER] ${msg.text()}`));
        await gamePage.loadTestGame();
        // Wait for auto-mulligan
        await gamePage.page.waitForTimeout(5000);
    });

    test('Ability: Deal with the Devil - Opponent chooses to bottom character', async ({ gamePage }) => {
        // Setup:
        // P1: Hades in hand, 6 ink.
        // P2: Mickey Mouse in play.

        await gamePage.page.evaluate(async () => {
            const debug = (window as any).lorcanaDebug;
            // Clear P1 Hand
            debug.clearHand(debug.player1Id);
            // Add Hades
            debug.addToHand(debug.player1Id, 'Hades - Looking for a Deal');
            // Add Ink
            for (let i = 0; i < 6; i++) {
                debug.addToInkwell(debug.player1Id, 'Minnie Mouse - Always Classy');
            }

            // Setup Opponent
            debug.addToPlay(debug.player2Id, 'Mickey Mouse - Steamboat Pilot');
        });

        // 1. Play Hades
        await gamePage.clickCardInHand('Hades - Looking for a Deal');
        await gamePage.clickAction('Play Card');

        // 2. One dialog: choose an opposing character, or nobody.
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toContainText(/you may choose/i);
        await expect(modal).toContainText("Opponent's Cards");
        await expect(modal.getByText('Optional', { exact: true })).toBeVisible();
        await expect(modal.getByRole('button', { name: 'Cancel' })).toBeVisible();
        await modal.locator('[data-testid="choice-option"][aria-label="Mickey Mouse - Steamboat Pilot"]').click();
        await modal.getByRole('button', { name: /Confirm/ }).click();

        // 3. Opponent Choice (Bot)
        // Opponent is Bot (Player 2).
        // Triggered ability continues.
        // The bot answers "yes": it puts the character on the bottom.

        // 4. Verify Outcome
        // Wait for Opponent to choose/animation
        await gamePage.page.waitForTimeout(3000);

        // Mickey Mouse should be gone from play.
        const mickey = gamePage.page.locator('[data-card-name="Mickey Mouse - Steamboat Pilot"]');
        await expect(mickey).not.toBeVisible();
        const { player1, player2 } = (await gamePage.getEngineState()).players;
        expect(player2.play).toHaveLength(0);
        expect(player1.hand, 'no cards drawn').toHaveLength(0);
    });
});


