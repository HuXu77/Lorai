import { test, expect } from '../fixtures/game-fixture';

test.describe('Mechanic: Boost @keyword', () => {
    test('should allow character to use Boost and place a card underneath', async ({ gamePage }) => {
        
        const gastonName = 'Gaston - Frightful Bully';   // Boost 2

        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                play: [
                    { name: gastonName, ready: true, turnPlayed: 0 }
                ],
                hand: [],
                inkwell: [
                    { name: 'Mickey Mouse - True Friend', ready: true },
                    { name: 'Mickey Mouse - True Friend', ready: true },
                ],
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                deck: ['Mickey Mouse - True Friend']
            },
            turnPlayer: 'player1'
        });

        // Click on Gaston to open his action menu
        await gamePage.clickCardInPlay(gastonName);
        
        // Use Boost ability
        const boostBtn = gamePage.page.getByRole('button', { name: /Boost.*Place card/i });
        await expect(boostBtn).toBeVisible();
        await boostBtn.click();

        // Assert the engine state updated
        const state = await gamePage.getEngineState();
        const p1 = state.players.player1;
        
        const gaston = p1.play.find((c: any) => (c.fullName || c.name) === gastonName);
        expect(gaston, 'Gaston should still be in play').toBeTruthy();
        expect(gaston.meta.cardsUnder, 'Gaston should have a card under him').toBeDefined();
        expect(gaston.meta.cardsUnder.length, 'Gaston should have 1 card under him').toBe(1);
        
        // The UI half of APP-601: cardsUnder must reach the client and render as a card
        // back behind the character. This assertion is what closed that bug — engine state
        // alone was already correct while the UI showed nothing.
        const cardBack = gamePage.page.locator('img[alt="Card Back"]');
        await expect(cardBack).toBeAttached();
    });
});
