import { test, expect } from '../fixtures/game-fixture';

test.describe('Mechanic: Boost @keyword', () => {
    test('should allow character to use Boost and place a card underneath', async ({ gamePage }) => {
        // test.fixme(true, 'APP-601: cardsUnder is not reflected in UI (likely stripped from client state)');
        
        const gastonName = 'Gaston - Frightful Bully';   // Boost 2

        gamePage.page.on("console", msg => console.log("[BROWSER CONSOLE] " + msg.text()));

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
        
        // Assert the UI updated with the Boost stats (the card back image rendered behind)
        // BUG: This fails because the UI does not receive or render cardsUnder.
        const playArea = gamePage.page.locator('[data-testid="play-area"]');
        const html = await playArea.innerHTML();
        console.log("PLAY AREA HTML:", html);
console.log("GASTON OBJECT:", JSON.stringify(gaston, null, 2));

        const cardBack = gamePage.page.locator('img[alt="Card Back"]');
        await expect(cardBack).toBeAttached();
    });
});
