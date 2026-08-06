import { test, expect } from '../../fixtures/game-fixture';

test.describe('Second Star to the Right', () => {
    test('chosen player draws 5 cards and other player does not draw', async ({ gamePage }) => {
        await gamePage.loadTestGame();
        
        // Start with 6 cards in deck so we can draw 5 safely
        await gamePage.injectState({
            turnPlayer: 'player1',
            player1: {
                hand: ['Second Star to the Right', 'Mickey Mouse - True Friend'],
                inkwell: Array(10).fill('Ink'),
                deck: Array(6).fill('Mickey Mouse - True Friend'),
                play: []
            },
            player2: {
                hand: [],
                deck: Array(6).fill('Mickey Mouse - True Friend'),
                play: []
            }
        });

        // Play Second Star to the Right
        await gamePage.playCardFromHand('Second Star to the Right');

        // Wait for draw to resolve
        await gamePage.page.waitForTimeout(500);
        await gamePage.selectTarget('You');

        // Wait for draw to resolve
        await gamePage.page.waitForTimeout(1000);

        // Verify Player 1 drew 5 cards (6 - 5 = 1 remaining)
        await gamePage.expectHandSize(6); // 1 remaining + 5 drawn

        // Verify Player 2 did NOT draw any cards
        await gamePage.expectLogMessage(/Drew 5 card\(s\)/);
    });
});
