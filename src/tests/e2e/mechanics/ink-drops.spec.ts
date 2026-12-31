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

test('a card can be played for ink and ink drops together', async ({ gamePage }) => {
    const [delivery, wall] = ['Khan Transport Delivery', 'The Wall - Border Fortress']; // costs 2, gives an ink drop; costs 4
    const { page } = gamePage;
    const shot = async (name: string) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }); };
    const deck = Array(10).fill('Generic Ink');
    await gamePage.loadTestGame();
    await gamePage.injectState({
        player1: { hand: [delivery, delivery, wall], play: [], inkwell: Array(6).fill('Ink'), deck },
        player2: { play: [], deck },
        turnPlayer: 'player1'
    });
    await page.waitForTimeout(1000);

    // 6 ink: 2 for each delivery leaves 2 ink and 2 drops, or 3 ink and 1 drop. The second one asks how.
    await gamePage.playCardFromHand(delivery);
    const counters = page.getByTestId('ink-drops');
    await expect(counters).toHaveText(/1\s*ink drop$/);
    await gamePage.playCardFromHand(delivery);
    const question = page.getByTestId('choice-modal');
    await expect(question).toContainText('How do you want to pay 2 ⬡?');
    await shot('play-question');
    await question.getByRole('button', { name: '1 ink and 1 ink drop' }).click();
    await expect(question).toHaveCount(0);
    await expect(counters).toHaveText(/1\s*ink drop$/);

    await gamePage.clickCardInHand(wall);
    await expect(page.getByTestId('payable')).toHaveText('You can pay with 3 ink and 1 ink drop');
    await shot('play-menu');
    await page.getByRole('button', { name: /Play Card \(4/ }).click(); // it takes everything: nothing to ask
    await expect(counters).toHaveText(/0\s*ink drops$/);
    const { player1 } = (await gamePage.getEngineState()).players;
    expect(player1.play.map((card: any) => card.fullName)).toEqual([wall]);
    expect(player1.inkwell.filter((card: any) => card.ready)).toHaveLength(0);
});

test('Baymax - Amped Up shifts by removing 2 ink drops', async ({ gamePage }) => {
    const [delivery, below, baymax] = ['Khan Transport Delivery', 'Baymax - Lab Assistant', 'Baymax - Amped Up'];
    const { page } = gamePage;
    const shot = async (name: string) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${name}.png` }); };
    const deck = Array(10).fill('Generic Ink');
    await page.setViewportSize({ width: 1920, height: 1080 }); // in a low window the hand covers the button that confirms
    await gamePage.loadTestGame();
    await gamePage.injectState({
        player1: { hand: [delivery, delivery, baymax], play: [{ name: below, ready: true, turnPlayed: 0 }], inkwell: Array(4).fill('Ink'), deck },
        player2: { play: [], deck },
        turnPlayer: 'player1'
    });
    await page.waitForTimeout(1000);
    const counters = page.getByTestId('ink-drops');
    const shift = page.getByRole('button', { name: /shift/i });

    await gamePage.playCardFromHand(delivery);
    await expect(counters).toHaveText(/1\s*ink drop$/);
    await gamePage.clickCardInHand(baymax);
    await expect(shift.first()).toHaveText(/Need 1 ink drop more to shift/);
    await expect(shift.first()).toBeDisabled();
    await shot('shift-refused');
    await page.getByRole('button', { name: 'Cancel' }).click();

    await gamePage.playCardFromHand(delivery);
    const question = page.getByTestId('choice-modal');
    await question.getByRole('button', { name: /2 ink(?! drop)/ }).click();
    await expect(counters).toHaveText(/2\s*ink drops$/);

    // No ink is left
    await gamePage.clickCardInHand(baymax);
    await shot('shift-menu');
    await page.getByRole('button', { name: /Shift \(remove 2 ink drops\)/ }).click();
    await shot('shift-target');
    await question.getByTestId('choice-option').first().click();
    await gamePage.confirmModal();
    await expect(counters).toHaveText(/0\s*ink drops$/);
    const { player1 } = (await gamePage.getEngineState()).players;
    expect(player1.play.map((card: any) => card.fullName)).toEqual([baymax]);
});
