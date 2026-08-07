import { test, expect } from '../fixtures/game-fixture';

test.describe('Abilities: On Play - Banish', () => {

    test('Madame Medusa - The Boss should banish chosen opposing character', async ({ gamePage }) => {
        test.setTimeout(60000);
        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                hand: ['Madame Medusa - The Boss'],
                inkwell: ['Ink', 'Ink', 'Ink', 'Ink', 'Ink', 'Ink'],
                play: [],
                deck: []
            },
            player2: {
                // Medusa is "banish chosen opposing character WITH 3 ¤ OR LESS".
                // True Friend has 3 strength (legal); Brave Little Tailor has 5 (NOT legal).
                // This spec used to inject only the strength-5 character and banish it —
                // the engine allowed it because checkFilter never implemented maxStrength,
                // so the test was asserting a rules violation. (APP-616)
                play: [
                    { name: 'Mickey Mouse - True Friend', ready: true, damage: 0 },
                    { name: 'Mickey Mouse - Brave Little Tailor', ready: true, damage: 0 }
                ],
                hand: [],
                deck: [],
                inkwell: []
            },
            turnPlayer: 'player1'
        });

        await gamePage.clickCardInHand('Madame Medusa - The Boss');
        await gamePage.clickAction('Play Card');

        // The over-strength character must NOT be offered as a target.
        await gamePage.expectNotTargetable('Mickey Mouse - Brave Little Tailor');

        await gamePage.selectModalOption('Mickey Mouse - True Friend');
        await gamePage.confirmModal();
        await gamePage.page.waitForTimeout(1000);

        const state = await gamePage.getEngineState();
        const discard = state.players.player2.discard || [];
        const play = state.players.player2.play || [];
        expect(
            discard.some((c: any) => (c.fullName || c.name)?.includes('True Friend')),
            'the legal (3 ¤) target should be banished'
        ).toBe(true);
        expect(
            play.some((c: any) => (c.fullName || c.name)?.includes('Brave Little Tailor')),
            'the 5 ¤ character must survive — it was never a legal target'
        ).toBe(true);
    });

    test('Minnie Mouse - Musketeer Champion should banish opposing character with cost 5 or more', async ({ gamePage }) => {
        test.setTimeout(60000);
        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                hand: ['Minnie Mouse - Musketeer Champion'],
                inkwell: ['Ink', 'Ink', 'Ink', 'Ink', 'Ink'],
                play: [],
                deck: []
            },
            player2: {
                play: [
                    { name: 'Mickey Mouse - Brave Little Tailor', ready: true }, // Strength 5, valid
                    { name: "Pascal - Rapunzel's Companion", ready: true } // Strength 1, invalid
                ],
                hand: [],
                deck: [],
                inkwell: []
            },
            turnPlayer: 'player1'
        });

        await gamePage.clickCardInHand('Minnie Mouse - Musketeer Champion');
        await gamePage.clickAction('Play Card');

        // Handle Bodyguard choice (Enter play exerted? -> No)
        await gamePage.selectModalOption('No');
        await gamePage.page.waitForTimeout(500);

        // Now handle Banish ability
        await gamePage.selectModalOption('Mickey Mouse');
        await gamePage.confirmModal();
        await gamePage.page.waitForTimeout(1000);

        // precise assertions
        await expect(gamePage.page.locator('text=Opponent Discard').locator('..').locator('img[alt*="Mickey Mouse"]')).toBeVisible();
        // Check Pascal is still in play (visible anywhere, effectively)
        await expect(gamePage.page.locator('img[alt*="Pascal"]')).toBeVisible();
        // And NOT in discard
        await expect(gamePage.page.locator('text=Opponent Discard').locator('..').locator('img[alt*="Pascal"]')).not.toBeVisible();
    });

    test('Dragon Fire action should banish chosen character', async ({ gamePage }) => {
        test.setTimeout(60000);
        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                hand: ['Dragon Fire'],
                inkwell: ['Ink', 'Ink', 'Ink', 'Ink', 'Ink'],
                play: [],
                deck: []
            },
            player2: {
                play: [{ name: 'Mickey Mouse - Brave Little Tailor', ready: true }],
                hand: [],
                deck: [],
                inkwell: []
            },
            turnPlayer: 'player1'
        });

        await gamePage.clickCardInHand('Dragon Fire');
        await gamePage.clickAction('Play Card');
        await gamePage.selectModalOption('Mickey Mouse');
        await gamePage.confirmModal();
        await gamePage.page.waitForTimeout(1000);
        await expect(gamePage.page.locator('text=Opponent Discard').locator('..').locator('img[alt*="Mickey Mouse"]')).toBeVisible();
    });

    test('Queen of Hearts - Quick-Tempered should deal 1 damage on play', async ({ gamePage }) => {
        test.setTimeout(60000);
        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                hand: ['Queen of Hearts - Quick-Tempered'],
                inkwell: ['Ink', 'Ink'],
                play: [],
                deck: []
            },
            player2: {
                play: [{ name: 'Mickey Mouse - Brave Little Tailor', ready: true, damage: 0 }],
                hand: [],
                deck: [],
                inkwell: []
            },
            turnPlayer: 'player1'
        });

        await gamePage.clickCardInHand('Queen of Hearts - Quick-Tempered');
        await gamePage.clickAction('Play Card');
        await gamePage.selectModalOption('Mickey Mouse');
        await gamePage.confirmModal();
        await gamePage.page.waitForTimeout(1000);
        const mickeyCard = gamePage.page.locator('[data-card-name="Mickey Mouse - Brave Little Tailor"]');
        await expect(mickeyCard.locator('text="1"')).toBeVisible();
    });

    test('Jetsam - Opportunistic Eel should deal 3 damage on play', async ({ gamePage }) => {
        test.setTimeout(60000);
        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                hand: ['Jetsam - Opportunistic Eel'],
                inkwell: ['Ink', 'Ink', 'Ink', 'Ink', 'Ink', 'Ink', 'Ink'],
                play: [],
                deck: []
            },
            player2: {
                play: [{ name: 'Mickey Mouse - Brave Little Tailor', ready: true, damage: 0 }],
                hand: [],
                deck: [],
                inkwell: []
            },
            turnPlayer: 'player1'
        });

        await gamePage.clickCardInHand('Jetsam - Opportunistic Eel');
        await gamePage.clickAction('Play Card');
        await gamePage.selectModalOption('Mickey Mouse');
        await gamePage.confirmModal();
        await gamePage.page.waitForTimeout(1000);
        const mickeyCard = gamePage.page.locator('[data-card-name="Mickey Mouse - Brave Little Tailor"]');
        await expect(mickeyCard.locator('text="3"')).toBeVisible();
    });

});
