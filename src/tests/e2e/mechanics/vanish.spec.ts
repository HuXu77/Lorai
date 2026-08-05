import { test, expect } from '../fixtures/game-fixture';

test.describe('Mechanic: Vanish @keyword', () => {

    test('Vanish character is banished when chosen by an opponent', async ({ gamePage }) => {
        test.fixme(true, 'APP-604: Vanish not triggering when targeted by action');
        // Iago - Giant Spectral Parrot has Vanish.
        // If Player 2 plays an action (e.g. Dragon Fire) and chooses Iago, Iago vanishes.
        // Wait, Dragon Fire would banish him anyway. Let's use an action that doesn't banish, like Let It Go, or freeze him with Elsa.
        // For simplicity, we can use an action that targets. Let's use 'Smash' (deals 3 damage). Iago has 4 Willpower.
        // Wait, "Smash" on Iago should banish him outright due to Vanish, not just deal 3 damage.

        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [
                    { name: 'Iago - Giant Spectral Parrot', ready: true, turnPlayed: 0 }
                ],
                deck: Array(10).fill('Generic Ink')
            },
            player2: {
                hand: ['Smash'],
                inkwell: Array(5).fill('Generic Ink'),
                deck: Array(10).fill('Generic Ink')
            },
            turnPlayer: 'player2'
        });

        await gamePage.page.waitForTimeout(3000);

        // Player 2 plays Smash
        await gamePage.playCardFromHand('Smash');

        // Target Iago
        const targetModal = gamePage.page.locator('[data-testid="choice-modal"], [role="dialog"]').first();
        await expect(targetModal).toBeVisible();
        await targetModal.getByRole('button', { name: /Iago/i }).click();

        await gamePage.page.waitForTimeout(1000);

        // Verify Iago is banished 
        await gamePage.expectCardNotInPlay('Iago - Giant Spectral Parrot', 1);
    });
});
