import { test, expect } from '../fixtures/game-fixture';

test('ink drops are shown next to the ink, and can pay for an ability', async ({ gamePage }) => {
    const [delivery, vine] = ['Khan Transport Delivery', 'Source of the Vine']; // "Draw a card. Get 1 ink drop."; "⟳, 2 ⬡ — Gain 1 lore."
    const { page } = gamePage;
    const shot = async (name: string) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }); };
    const counters = page.getByTestId('ink-drops');
    const deck = Array(10).fill('Generic Ink');
    await gamePage.loadTestGame();
    await gamePage.injectState({
        player1: { hand: [delivery], play: [{ name: vine, ready: true, turnPlayed: 0 }], inkwell: Array(4).fill('Ink'), deck },
        player2: { play: [], deck },
        turnPlayer: 'player1'
    });
    await page.waitForTimeout(1000);
    await expect(counters).toHaveCount(0);

    await gamePage.playCardFromHand(delivery);
    await expect(counters).toHaveCount(1); // the opponent never had any
    await expect(counters).toHaveText(/1\s*ink drop$/);
    await shot('counter');

    await gamePage.clickCardInPlay(vine);
    await page.locator('button').filter({ hasText: /RADIANT BLOOM/i }).first().click();
    const question = page.getByTestId('choice-modal');
    await expect(question).toContainText('How do you want to pay 2 ⬡?');
    await shot('question');
    await question.getByRole('button', { name: '1 ink and 1 ink drop' }).click();

    await gamePage.expectLore(1, 1);
    await expect(counters).toHaveText(/0\s*ink drops$/);
    const { player1 } = (await gamePage.getEngineState()).players;
    expect(player1.inkDrops).toBe(0);
    expect(player1.inkwell.filter((card: any) => card.ready)).toHaveLength(1);
});
