import { test, expect } from '../fixtures/game-fixture';

test.describe('Mechanic: Challenger @keyword', () => {

    test('Challenger character gets a strength boost during their challenge', async ({ gamePage }) => {
        // Captain Hook - Forceful Duelist: 1 Strength, Challenger +2 (Total 3 while challenging)
        // Target: Minnie Mouse - Always Classy (3 Willpower)
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [
                    { name: 'Captain Hook - Forceful Duelist', ready: true, turnPlayed: 0 } 
                ],
                deck: Array(10).fill('Generic Ink')
            },
            player2: {
                play: [
                    { name: 'Minnie Mouse - Always Classy', ready: false, turnPlayed: 0 } 
                ],
                deck: Array(10).fill('Generic Ink')
            },
            turnPlayer: 'player1'
        });

        await gamePage.page.waitForTimeout(3000);

        // Challenge Minnie Mouse
        await gamePage.clickCardInPlay('Captain Hook - Forceful Duelist', 1);
        await gamePage.clickAction('Challenge');

        await gamePage.selectTarget('Minnie Mouse - Always Classy');

        await gamePage.page.waitForTimeout(1000);

        // Verify Minnie is banished because Hook should have 3 strength while challenging (1 + 2)
        await gamePage.expectCardNotInPlay('Minnie Mouse - Always Classy', 2);
    });
});
