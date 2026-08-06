import { test, expect } from '../../fixtures/game-fixture';

test.describe('Circle of Life', () => {
    test('plays a character from discard for free', async ({ gamePage }) => {
        await gamePage.loadTestGame();
        
        await gamePage.injectState({
            turnPlayer: 'player1',
            player1: {
                hand: ['Circle of Life'],
                inkwell: Array(8).fill('Ink'),
                discard: ['Mickey Mouse - True Friend'],
                play: []
            },
            player2: {
                hand: [],
                play: []
            }
        });

        // Play Circle of Life
        await gamePage.playCardFromHand('Circle of Life');

        // It should open choice modal for characters in discard
        await gamePage.page.waitForTimeout(500);
        await gamePage.selectTarget('Mickey Mouse - True Friend');
        await gamePage.page.waitForTimeout(1000);

        // Verify Mickey Mouse - True Friend is in play
        await gamePage.expectCardInPlay('Mickey Mouse - True Friend');

        // Verify it was played for free (ink should still be 0 since Circle of Life costs 8 and we paid it, wait, Circle of Life costs 8. We injected 8 ink, so available ink is 0. But Mickey costs 3. If it wasn't free, we couldn't play it. The fact it played proves it was free!)
        await gamePage.expectLogMessage(/Played Mickey Mouse/);
    });
});
