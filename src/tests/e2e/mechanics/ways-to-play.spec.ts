import { test, expect, GamePage } from '../fixtures/game-fixture';

const DECK = Array(10).fill('Generic Ink');
const ready = (...names: string[]) => names.map(name => ({ name, ready: true, turnPlayed: 0 }));
const shot = (gamePage: GamePage, name: string) =>
    process.env.SHOT && gamePage.page.screenshot({ path: `${process.env.SHOT}-${name}.png` });
const modal = (gamePage: GamePage) => gamePage.page.locator('[data-testid="choice-modal"]');

test.describe('Where cards are played from, what it costs, and when', () => {
    test('The Horned King - Merciless Master lets the player play a character from the discard', async ({ gamePage }) => {
        const [king, goofy] = ['The Horned King - Merciless Master', 'Goofy - Musketeer'];
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: { play: [{ name: king, ready: false, turnPlayed: 0 }], discard: [goofy, 'Dinglehopper'], inkwell: Array(5).fill('Ink'), deck: DECK },
            player2: { play: [], deck: DECK },
            turnPlayer: 'player1'
        });
        await gamePage.page.waitForTimeout(1000);

        await gamePage.page.getByTestId('player-discard').click();
        const play = gamePage.page.getByRole('button', { name: 'Play', exact: true });
        await expect(play).toHaveCount(1); // the character, not the item
        await shot(gamePage, 'discard');
        await play.click();
        await expect(gamePage.page.getByTestId('card-action-menu')).not.toContainText('Inked');
        await gamePage.clickAction('Play Card');

        await gamePage.expectCardInPlayState(goofy, 1);
        const { player1 } = (await gamePage.getEngineState()).players;
        expect(player1.play.map((c: any) => c.ready)).toEqual([false, false]);
        expect(player1.discard).toHaveLength(1);
    });

    test("the player can use the ability an opponent's card has for them", async ({ gamePage }) => {
        const hercules = 'Hercules - Manipulated Hero'; // "During the opposing players' turn, they may together pay 3 lore to banish this character."
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: { play: [], lore: 4, deck: DECK },
            player2: { play: ready(hercules), deck: DECK },
            turnPlayer: 'player1'
        });
        await gamePage.page.waitForTimeout(1000);

        await gamePage.clickCardInPlay(hercules);
        await expect(gamePage.page.locator('button').filter({ hasText: /^\W*(quest|challenge)/i })).toHaveCount(0);
        await shot(gamePage, 'hercules');
        await gamePage.page.locator('button').filter({ hasText: /3 lore/i }).first().click();

        await gamePage.expectCardInDiscardState(hercules, 2);
        await gamePage.expectLore(1, 1);
    });

    test('each Shift target shows its own price, and one that costs too much cannot be chosen', async ({ gamePage }) => {
        const [archer, cheap, other] = ['Belle - Hidden Archer', 'Belle - Always Reading', 'Belle - Inventive Engineer']; // Shift 3
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: { hand: [archer], play: ready(other, cheap), inkwell: Array(2).fill('Ink'), deck: DECK },
            player2: { play: [], deck: DECK },
            turnPlayer: 'player1'
        });
        await gamePage.page.waitForTimeout(1000);

        await gamePage.clickCardInHand(archer);
        await gamePage.page.locator('button').filter({ hasText: /Shift/i }).first().click();
        await expect(modal(gamePage)).toContainText('Costs 3◆');
        await shot(gamePage, 'shift');
        await gamePage.selectTarget(cheap);

        await gamePage.expectCardInPlayState(archer, 1);
        await gamePage.expectCardInPlayState(other, 1);
        await gamePage.expectCardNotInPlay(cheap, 1);
    });

    test("the opponent's turn waits until the player has answered an end-of-turn choice", async ({ gamePage }) => {
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: { play: ready('Safety Rope'), deck: DECK }, // "At the end of your turn, you may banish this item to draw a card."
            player2: { play: [], deck: DECK },
            turnPlayer: 'player1'
        });
        await gamePage.page.waitForTimeout(1000);

        await gamePage.endTurn();
        await expect(modal(gamePage)).toBeVisible();
        await shot(gamePage, 'rope');
        await gamePage.page.waitForTimeout(3000); // longer than the bot takes to begin
        expect((await gamePage.getEngineState()).turnPlayerId).toBe('player1');

        await modal(gamePage).getByRole('button', { name: /\bNo\b/ }).first().click();
        await expect.poll(async () => (await gamePage.getEngineState()).turnCount).toBeGreaterThan(1);
    });

    test('Metamorphosis: the player picks a character from the discard and what to shift it onto', async ({ gamePage }) => {
        const [star, dog, surfer] = ['Stitch - Rock Star', 'Stitch - New Dog', 'Stitch - Carefree Surfer'];
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: { hand: ['Metamorphosis'], play: ready(dog, surfer), discard: [star, 'Goofy - Musketeer'], inkwell: Array(3).fill('Ink'), deck: DECK },
            player2: { play: [], deck: DECK },
            turnPlayer: 'player1'
        });
        await gamePage.page.waitForTimeout(1000);

        await gamePage.clickCardInHand('Metamorphosis');
        await gamePage.clickAction('Play Card');
        await gamePage.selectTarget(star);
        const onto = gamePage.page.getByRole('button', { name: `Shift it onto ${dog} for free` });
        await expect(onto).toBeVisible();
        await shot(gamePage, 'metamorphosis');
        await onto.click();

        await gamePage.expectCardInPlayState(star, 1);
        await gamePage.expectCardInPlayState(surfer, 1);
        await gamePage.expectCardNotInPlay(dog, 1);
        await expect(gamePage.page.getByTitle('1 card under')).toBeVisible();
    });

    test('the menu says what it costs RC - Remote-Controlled Car to quest and to challenge', async ({ gamePage }) => {
        const [rc, target] = ['RC - Remote-Controlled Car', 'Stitch - Rock Star'];
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: { play: ready(rc), inkwell: Array(2).fill('Ink'), deck: DECK },
            player2: { play: [{ name: target, ready: false, turnPlayed: 0 }], deck: DECK },
            turnPlayer: 'player1'
        });
        await gamePage.page.waitForTimeout(1000);

        await gamePage.clickCardInPlay(rc);
        await expect(gamePage.page.getByRole('button', { name: /Challenge .* pay 1 ⬡/ })).toBeEnabled();
        const quest = gamePage.page.getByRole('button', { name: /Quest for .* pay 1 ⬡/ });
        await shot(gamePage, 'rc');
        await quest.click();
        await expect.poll(async () => (await gamePage.getEngineState()).players.player1.inkwell.filter((c: any) => c.ready).length).toBe(1);
    });
});
