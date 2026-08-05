import { test, expect } from '../fixtures/game-fixture';

test.describe('Mechanic: Reckless @keyword', () => {

    test('Reckless character cannot quest', async ({ gamePage }) => {
        // Gaston - Arrogant Hunter has Reckless
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [
                    { name: 'Gaston - Arrogant Hunter', ready: true, turnPlayed: 0 }
                ],
                deck: Array(10).fill('Generic Ink')
            },
            player2: {
                deck: Array(10).fill('Generic Ink')
            },
            turnPlayer: 'player1'
        });

        await gamePage.page.waitForTimeout(1000);

        // Click Gaston
        await gamePage.clickCardInPlay('Gaston - Arrogant Hunter', 1);
        
        // Assert Quest option is NOT available because of Reckless
        const questBtn = gamePage.page.locator('button').filter({ hasText: /^Quest/i }).first();
        await expect(questBtn).toBeHidden();
    });
});
