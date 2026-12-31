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

    test('the player picks which character to banish as the cost, then the target', async ({ gamePage }) => {
        const [hades, paid, kept, target] = ['Hades - Strong Arm', 'Goofy - Musketeer', 'Pumbaa - Friendly Warthog', 'Stitch - Rock Star'];
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [hades, paid, kept].map(name => ({ name, ready: true, turnPlayed: 0 })),
                inkwell: Array(3).fill('Ink'),
                deck: Array(10).fill('Generic Ink')
            },
            player2: { play: [{ name: target, ready: true, turnPlayed: 0 }], deck: Array(10).fill('Generic Ink') },
            turnPlayer: 'player1'
        });
        await gamePage.page.waitForTimeout(1000);

        await gamePage.clickCardInPlay(hades, 1);
        await gamePage.page.locator('button').filter({ hasText: /banish one of your characters/i }).first().click();
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toContainText('Choose a character to banish');
        if (process.env.SHOT) await gamePage.page.screenshot({ path: `${process.env.SHOT}-cost.png` });
        await gamePage.selectTarget(paid);
        await gamePage.expectCardInDiscardState(paid, 1);
        await gamePage.selectTarget(target);
        await gamePage.expectCardInDiscardState(target, 2);
        await gamePage.expectCardInPlayState(kept, 1);
        await gamePage.expectCardInPlayState(hades, 1);
    });

    test('Prince John - Gold Lover offers items from the hand and the discard', async ({ gamePage }) => {
        const [john, held, discarded] = ['Prince John - Gold Lover', 'Dinglehopper', 'Lantern'];
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                hand: [held],
                discard: [discarded],
                play: [{ name: john, ready: true, turnPlayed: 0 }],
                deck: Array(10).fill('Generic Ink')
            },
            player2: { play: [], deck: Array(10).fill('Generic Ink') },
            turnPlayer: 'player1'
        });
        await gamePage.page.waitForTimeout(1000);

        await gamePage.clickCardInPlay(john, 1);
        await gamePage.page.locator('button').filter({ hasText: /play an item/i }).first().click();
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toBeVisible();
        if (process.env.SHOT) await gamePage.page.screenshot({ path: `${process.env.SHOT}-john.png` });
        await gamePage.selectTarget(discarded);
        await gamePage.expectCardInPlayState(discarded, 1);

        const { player1 } = (await gamePage.getEngineState()).players;
        expect(player1.hand).toHaveLength(1);
        expect(player1.play.map((c: any) => c.ready)).toEqual([false, false]);
    });
});
