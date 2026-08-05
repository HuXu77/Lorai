import { test, expect } from '../fixtures/game-fixture';

test.describe('Mechanic: Shift Variants @keyword', () => {
    test.beforeEach(async ({ gamePage }) => {
        await gamePage.loadTestGame();
    });

    test('Madrigal Shift: shifts onto a Madrigal character', async ({ gamePage }) => {
        const shiftCard = 'The Madrigal Family - Every Generation'; // Madrigal Shift 3
        const targetCard = 'Agustin Madrigal - Clumsy Dad'; // Madrigal character
        
        await gamePage.injectState({
            player1: {
                hand: [shiftCard],
                play: [{ name: targetCard, ready: true, turnPlayed: 0 }],
                inkwell: ['Ink', 'Ink', 'Ink'], // 3 ink
            },
            player2: { play: [] },
            turnPlayer: 'player1'
        });

        await gamePage.clickCardInHand(shiftCard);
        
        const shiftBtn = gamePage.page.locator('button').filter({ hasText: /Shift/i });
        await expect(shiftBtn).toBeVisible();
        await expect(shiftBtn).toContainText('3');
        await shiftBtn.click();

        await gamePage.selectTarget(targetCard);
        
        const state = await gamePage.getEngineState();
        const p1 = state.players.player1;
        
        const inPlay = p1.play.find((c: any) => (c.fullName || c.name) === shiftCard);
        expect(inPlay, 'Shift card should be in play').toBeTruthy();
    });

    test('Potato Shift: shifts onto a Potato item', async ({ gamePage }) => {
        const shiftCard = 'Posey - Vampire Potato'; // Potato Shift 5
        const targetCard = 'Potato'; // Item named Potato
        
        await gamePage.injectState({
            player1: {
                hand: [shiftCard],
                play: [{ name: targetCard, ready: true, turnPlayed: 0 }],
                inkwell: ['Ink', 'Ink', 'Ink', 'Ink', 'Ink'], // 5 ink
            },
            player2: { play: [] },
            turnPlayer: 'player1'
        });

        await gamePage.clickCardInHand(shiftCard);
        
        const shiftBtn = gamePage.page.locator('button').filter({ hasText: /Shift/i });
        await expect(shiftBtn).toBeVisible();
        await expect(shiftBtn).toContainText('5');
        await shiftBtn.click();

        await gamePage.selectTarget(targetCard);
        
        const state = await gamePage.getEngineState();
        const p1 = state.players.player1;
        
        const inPlay = p1.play.find((c: any) => (c.fullName || c.name) === shiftCard);
        expect(inPlay, 'Shift card should be in play').toBeTruthy();
    });

    test('Temporary Shift: shifts onto a specific character name', async ({ gamePage }) => {
        const shiftCard = 'Grandma Wu - Fierce Red Panda'; // Temporary Shift 4
        const targetCard = 'Grandma Wu - Wise Grandmother'; // Grandma Wu
        
        await gamePage.injectState({
            player1: {
                hand: [shiftCard],
                play: [{ name: targetCard, ready: true, turnPlayed: 0 }],
                inkwell: ['Ink', 'Ink', 'Ink', 'Ink'], // 4 ink
            },
            player2: { play: [] },
            turnPlayer: 'player1'
        });

        await gamePage.clickCardInHand(shiftCard);
        
        const shiftBtn = gamePage.page.locator('button').filter({ hasText: /Shift/i });
        await expect(shiftBtn).toBeVisible();
        await expect(shiftBtn).toContainText('4');
        await shiftBtn.click();

        await gamePage.selectTarget(targetCard);
        
        const state = await gamePage.getEngineState();
        const p1 = state.players.player1;
        
        const inPlay = p1.play.find((c: any) => (c.fullName || c.name) === shiftCard);
        expect(inPlay, 'Shift card should be in play').toBeTruthy();
    });

    test('Combo Shift: shifts onto Sulley or Boo', async ({ gamePage }) => {
        const shiftCard = 'Sulley & Boo - Scare Buddies'; // Combo Shift 4
        const targetCard = 'Sulley - The New Boss'; // Sulley
        
        await gamePage.injectState({
            player1: {
                hand: [shiftCard],
                play: [{ name: targetCard, ready: true, turnPlayed: 0 }],
                inkwell: ['Ink', 'Ink', 'Ink', 'Ink'], // 4 ink
            },
            player2: { play: [] },
            turnPlayer: 'player1'
        });

        await gamePage.clickCardInHand(shiftCard);
        
        const shiftBtn = gamePage.page.locator('button').filter({ hasText: /Shift/i });
        await expect(shiftBtn).toBeVisible();
        await expect(shiftBtn).toContainText('4');
        await shiftBtn.click();

        await gamePage.selectTarget(targetCard);
        
        const state = await gamePage.getEngineState();
        const p1 = state.players.player1;
        
        const inPlay = p1.play.find((c: any) => (c.fullName || c.name) === shiftCard);
        expect(inPlay, 'Shift card should be in play').toBeTruthy();
    });

    test('Duo Shift: shifts onto Mickey and Minnie', async ({ gamePage }) => {
        const shiftCard = 'Mickey Mouse & Minnie Mouse - Adventuring Duo'; // Duo Shift 0
        const target1 = 'Mickey Mouse - True Friend';
        const target2 = 'Minnie Mouse - Beloved Princess';
        
        await gamePage.injectState({
            player1: {
                hand: [shiftCard],
                play: [
                    { name: target1, ready: true, turnPlayed: 0 },
                    { name: target2, ready: true, turnPlayed: 0 }
                ],
                inkwell: [], // 0 ink needed
            },
            player2: { play: [] },
            turnPlayer: 'player1'
        });

        await gamePage.clickCardInHand(shiftCard);
        
        const shiftBtn = gamePage.page.locator('button').filter({ hasText: /Shift/i });
        await expect(shiftBtn).toBeVisible();
        await expect(shiftBtn).toContainText('0');
        await shiftBtn.click();

        await gamePage.selectTarget(target1, { confirm: false });
        await gamePage.selectTarget(target2);
        
        const state = await gamePage.getEngineState();
        const p1 = state.players.player1;
        
        const inPlay = p1.play.find((c: any) => (c.fullName || c.name) === shiftCard);
        expect(inPlay, 'Shift card should be in play').toBeTruthy();
    });
});
