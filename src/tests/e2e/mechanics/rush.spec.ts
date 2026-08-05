import { test, expect } from '../fixtures/game-fixture';
import { withInk, enoughFor } from '../utils/scenarios';

test.describe('Mechanic: Rush @keyword', () => {

    test('Rush character can challenge on the turn it is played', async ({ gamePage }) => {
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                hand: ['Maui - Hero to All'], // 6 cost Rush character
                inkwell: withInk(enoughFor('Maui - Hero to All')),
                deck: Array(10).fill('Generic Ink')
            },
            player2: {
                play: [
                    { name: 'Minnie Mouse - Beloved Princess', ready: false, turnPlayed: 0 } // Target to challenge
                ],
                deck: Array(10).fill('Generic Ink')
            },
            turnPlayer: 'player1'
        });

        await gamePage.page.waitForTimeout(3000);

        // Play Maui
        await gamePage.playCardFromHand('Maui - Hero to All');
        await gamePage.page.waitForTimeout(1000);

        // Assert Maui is in play
        await gamePage.expectCardInPlay('Maui - Hero to All', 1);

        // Challenge Minnie Mouse
        await gamePage.clickCardInPlay('Maui - Hero to All', 1);
        await gamePage.clickAction('Challenge');

        await gamePage.selectTarget('Minnie Mouse - Beloved Princess');

        await gamePage.page.waitForTimeout(1000);

        // Verify combat happened (Minnie is banished because Maui has 6 strength)
        await gamePage.expectCardNotInPlay('Minnie Mouse - Beloved Princess', 2);
    });
});
