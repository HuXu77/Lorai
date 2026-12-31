import { test, expect } from '../fixtures/game-fixture';

test.describe('Mechanic: activated abilities', () => {

    test('the menu shows the cost, allows a second use, and says why there is no third', async ({ gamePage }) => {
        const mim = 'Madam Mim - Truly Marvelous'; // 2 ⬡, Choose and discard a card — Gain 1 lore.
        const hand = ['Goofy - Musketeer', 'Dinglehopper'];
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                hand,
                play: [{ name: mim, ready: true, turnPlayed: 0 }],
                inkwell: Array(6).fill('Ink'),
                deck: Array(10).fill('Generic Ink')
            },
            player2: { play: [], deck: Array(10).fill('Generic Ink') },
            turnPlayer: 'player1'
        });
        await gamePage.page.waitForTimeout(1000);

        const ability = gamePage.page.locator('button').filter({ hasText: /discard a card/i }).first();
        for (const card of hand) {
            await gamePage.clickCardInPlay(mim, 1);
            await expect(ability).toContainText('2◆, discard a card');
            await expect(ability).toBeEnabled();
            await ability.click();
            await gamePage.selectTarget(card);
        }
        await expect.poll(async () => (await gamePage.getEngineState()).players.player1.lore).toBe(2);

        await gamePage.clickCardInPlay(mim, 1);
        const blocked = gamePage.page.locator('button').filter({ hasText: /not enough cards to discard/i });
        await expect(blocked).toBeDisabled();
        if (process.env.SHOT) await gamePage.page.screenshot({ path: process.env.SHOT });
    });
});
