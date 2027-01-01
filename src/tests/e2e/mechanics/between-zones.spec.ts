import { test, expect, GamePage } from '../fixtures/game-fixture';

const DECK = Array(10).fill('Generic Ink');
const shot = (gamePage: GamePage, name: string) =>
    process.env.SHOT && gamePage.page.screenshot({ path: `${process.env.SHOT}-${name}.png` });
const modal = (gamePage: GamePage) => gamePage.page.getByTestId('choice-modal');
const me = async (gamePage: GamePage) => (await gamePage.getEngineState()).players.player1;
const names = (cards: any[]) => cards.map(card => card.fullName);

test('Remember Me: one character with each name can be played from the discard, exerted', async ({ gamePage }) => {
    const [song, goofy, wall] = ['Remember Me', 'Goofy - Musketeer', 'Khan Industries - Greenway Landmark'];
    await gamePage.loadTestGame();
    await gamePage.injectState({
        player1: { hand: [song], discard: [goofy, goofy, wall], inkwell: Array(16).fill('Ink'), deck: DECK },
        player2: { play: [], deck: DECK },
        turnPlayer: 'player1'
    });
    await gamePage.page.waitForTimeout(1000);
    const play = gamePage.page.getByRole('button', { name: 'Play', exact: true });

    await gamePage.playCardFromHand(song);
    await gamePage.expectCardInDiscardState(song, 1);
    await gamePage.page.getByTestId('player-discard').click();
    await expect(play).toHaveCount(2); // not the song that is over, nor the location
    await shot(gamePage, 'remember-me');
    await play.first().click();
    await gamePage.clickAction('Play Card');
    await gamePage.expectCardInPlayState(goofy, 1);
    expect((await me(gamePage)).play.map((card: any) => card.ready)).toEqual([false]);
    await gamePage.page.getByRole('button', { name: 'No, Skip' }).click(); // Goofy's own ability

    await gamePage.page.getByTestId('player-discard').click();
    await expect(gamePage.page.getByTestId('discard-modal')).toBeVisible();
    await expect(play).toHaveCount(0);
});

test("Merlin's Wand: the next card with the revealed name costs 1 less", async ({ gamePage }) => {
    const [wand, goofy] = ["Merlin's Wand", 'Goofy - Musketeer']; // 5 ⬡
    await gamePage.loadTestGame();
    await gamePage.injectState({
        player1: {
            hand: [goofy, goofy, 'Dinglehopper'], play: [{ name: wand, ready: true, turnPlayed: 0 }],
            inkwell: Array(4).fill('Ink'), deck: DECK,
        },
        player2: { play: [], deck: DECK },
        turnPlayer: 'player1'
    });
    await gamePage.page.waitForTimeout(1000);

    await gamePage.clickCardInPlay(wand);
    await shot(gamePage, 'wand-menu');
    await gamePage.page.getByRole('button', { name: /magic touch|reveal 2 cards/i }).first().click();
    await expect(gamePage.page.getByText(/PLAY \(4/i).first()).toBeVisible(); // only one pair can be revealed: nothing to ask
    await shot(gamePage, 'wand-used');
    await gamePage.playCardFromHand(goofy);
    await gamePage.expectCardInPlayState(goofy, 1);
    expect((await me(gamePage)).inkwell.filter((ink: any) => ink.ready)).toHaveLength(0);
});

test('Minnie Mouse - Urban Visionary: a card can be taken out of the inkwell', async ({ gamePage }) => {
    const [minnie, goofy] = ['Minnie Mouse - Urban Visionary', 'Goofy - Musketeer'];
    await gamePage.loadTestGame();
    await gamePage.injectState({
        player1: { play: [{ name: minnie, ready: false, turnPlayed: 0 }], inkwell: [goofy, 'Dinglehopper'], deck: DECK },
        player2: { play: [], deck: DECK },
        turnPlayer: 'player1'
    });
    await gamePage.page.waitForTimeout(1000);

    await gamePage.endTurn();
    await expect(modal(gamePage)).toBeVisible();
    await shot(gamePage, 'minnie-may');
    await modal(gamePage).getByRole('button', { name: /yes|accept/i }).first().click();
    const card = modal(gamePage).getByTestId('choice-option').filter({ has: gamePage.page.getByAltText(/Goofy/) }).first();
    await expect(card).toBeVisible();
    await shot(gamePage, 'minnie-inkwell');
    await card.click();
    await gamePage.confirmModal();
    await expect.poll(async () => names((await me(gamePage)).hand)).toContain(goofy);
});

test('Moana - Curious Explorer: one card a turn can be inked from the discard', async ({ gamePage }) => {
    const [inkable, not] = ['Goofy - Musketeer', 'Be Prepared'];
    await gamePage.loadTestGame();
    await gamePage.injectState({
        player1: { hand: [], play: [{ name: 'Moana - Curious Explorer', ready: true }], discard: [inkable, inkable, not], inkwell: [], deck: DECK },
        player2: { play: [], deck: DECK },
        turnPlayer: 'player1'
    });
    const ink = gamePage.page.getByTestId('discard-modal').getByRole('button', { name: 'Ink', exact: true });

    await gamePage.page.getByTestId('player-discard').click();
    await expect(ink).toHaveCount(2);
    await ink.first().click();
    await expect.poll(async () => names((await me(gamePage)).inkwell)).toEqual([inkable]);

    await gamePage.page.getByTestId('player-discard').click();
    await expect(gamePage.page.getByTestId('discard-modal')).toBeVisible();
    await expect(ink).toHaveCount(0);
});
