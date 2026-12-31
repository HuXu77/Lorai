import { test, expect, GamePage } from '../fixtures/game-fixture';

const DECK = Array(10).fill('Generic Ink');
const ready = (...names: string[]) => names.map(name => ({ name, ready: true, turnPlayed: 0 }));
const shot = (gamePage: GamePage, name: string) =>
    process.env.SHOT && gamePage.page.screenshot({ path: `${process.env.SHOT}-${name}.png` });

test('Adventurous given by Nick Wilde shows on the character', async ({ gamePage }) => {
    const [nick, goofy] = ['Nick Wilde - Inquisitive Harbormaster', 'Goofy - Musketeer'];
    await gamePage.loadTestGame();
    await gamePage.injectState({
        player1: { play: ready(nick), deck: DECK },
        player2: { play: ready(goofy), deck: DECK },
        turnPlayer: 'player1'
    });
    await gamePage.page.waitForTimeout(1000);
    const badge = gamePage.page.getByTitle('Adventurous');
    await expect(badge).toHaveCount(0);

    await gamePage.clickCardInPlay(nick);
    await gamePage.clickAction('Quest');
    await gamePage.selectTarget(goofy);
    await expect(badge.first()).toBeVisible();
    await shot(gamePage, 'adventurous');
});

test('HeiHei - At the Crosswalk moves for free once a turn', async ({ gamePage }) => {
    const [heihei, from, to] = ['HeiHei - At the Crosswalk', 'Khan Industries - Greenway Landmark', 'Never Land - Mermaid Lagoon'];
    await gamePage.loadTestGame();
    await gamePage.injectState({
        player1: { play: ready(heihei, from, to), inkwell: Array(4).fill('Ink'), deck: DECK },
        player2: { play: [], deck: DECK },
        turnPlayer: 'player1'
    });
    await gamePage.page.waitForTimeout(1000);
    const wander = gamePage.page.locator('button').filter({ hasText: /aimless wandering/i });
    const lore = async () => (await gamePage.getEngineState()).players.player1.lore;

    await gamePage.clickCardInPlay(heihei);
    await shot(gamePage, 'heihei-menu');
    await expect(wander.and(gamePage.page.locator(':enabled'))).toHaveCount(0); // he is at no location
    await gamePage.page.getByRole('button', { name: 'Move to Location' }).click();
    await gamePage.page.locator('button').filter({ hasText: /Move Cost/ }).first().click();
    const place = async () => {
        const { play } = (await gamePage.getEngineState()).players.player1;
        return play.find((card: any) => card.instanceId === play.find((c: any) => c.fullName === heihei).locationId)?.fullName;
    };
    await expect.poll(place).toBe(from);
    await gamePage.clickCardInPlay(heihei);
    await wander.first().click();
    await gamePage.page.waitForTimeout(500);
    await shot(gamePage, 'heihei-where');
    await gamePage.selectTarget(to);
    await expect.poll(lore).toBe(1);
    expect(await place()).toBe(to);

    await gamePage.clickCardInPlay(heihei);
    await expect(wander.and(gamePage.page.locator(':enabled'))).toHaveCount(0);
});
