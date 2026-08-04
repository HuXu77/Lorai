import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Tests for Challenge Mechanics
 * 
 * Mirrors engine tests from cursed-merfolk.test.ts and other challenge tests.
 */

test.describe('Challenge Mechanics', () => {

    test('basic challenge - attacker damages defender', async ({ gamePage }) => {
        await gamePage.loadTestGame();

        // Setup: Player has ready attacker
        // Need to pass turn to clear summoning sickness for attacker
        await gamePage.addCardToPlay('Mickey Mouse - Brave Little Tailor', 1, true);

        await gamePage.endTurn();
        await gamePage.page.waitForTimeout(500);
        await expect(gamePage.page.locator('text=Your Turn')).toBeVisible({ timeout: 10000 });

        // Add exerted opponent target (after turn pass so it doesn't ready up)
        await gamePage.addCardToPlay('Elsa - Spirit of Winter', 2, false); // Exerted

        await gamePage.page.waitForTimeout(500);

        // Click attacker
        await gamePage.clickCardInPlay('Mickey Mouse');

        // Click Challenge
        await gamePage.clickAction('Challenge');

        // Should see targeting modal to select defender
        await gamePage.expectModal();

        // Select the opponent's card
        await gamePage.selectModalOption('Elsa');

        // Wait for combat resolution
        await gamePage.page.waitForTimeout(1000);

        // Verify combat occurred via game log
        await gamePage.expectLogMessage(/challenge|damage/i);
    });

    test('Cursed Merfolk triggers discard when challenged', async ({ gamePage }) => {
        // POOR SOULS: "Whenever this character is challenged, each opponent
        // chooses and discards a card." Cursed Merfolk belongs to player 2, so
        // player 1 (the challenger) is the one who has to discard.
        const attacker = 'Mickey Mouse - Brave Little Tailor'; // 5 strength
        const merfolk = "Cursed Merfolk - Ursula's Handiwork"; // 0 strength / 1 willpower
        const cardToDiscard = 'Stitch - Carefree Surfer';
        const cardToKeep = 'Moana - Of Motunui';

        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                // turnPlayed: 0 clears summoning sickness so the attacker can challenge.
                play: [{ name: attacker, ready: true, turnPlayed: 0 }],
                hand: [cardToDiscard, cardToKeep],
                inkwell: [],
                deck: ['Mickey Mouse - True Friend'],
                lore: 0
            },
            player2: {
                // Exerted, so it is a legal challenge target.
                play: [{ name: merfolk, ready: false, turnPlayed: 0 }],
                hand: [],
                deck: ['Mickey Mouse - True Friend'],
                lore: 0
            },
            turnPlayer: 'player1'
        });

        await gamePage.expectHandSize(2);

        // Open the attacker's action menu and start a challenge.
        await gamePage.clickCardInPlay(attacker);
        const actionMenu = gamePage.page.locator('[role="dialog"]').first();
        await expect(actionMenu).toBeVisible();
        await actionMenu.getByRole('button', { name: /Challenge/i }).first().click();

        // The challenge target picker is a normal choice modal — pick the defender
        // there (never click the board card behind the overlay).
        await gamePage.selectTarget(merfolk);

        // Resolution is deliberately delayed ~1.8s by the challenge animation, then
        // POOR SOULS interrupts combat with a "choose a card to discard" picker.
        // selectTarget auto-waits for it to appear.
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toBeVisible({ timeout: 15000 });
        await expect(modal).toContainText(/POOR SOULS/i);
        await expect(modal).toContainText(/Choose a card to discard/i);

        await gamePage.selectTarget(cardToDiscard);

        // Outcome, in engine state: the chosen card left hand for the discard pile,
        // and combat then finished (5 strength banishes a 1-willpower character).
        await expect.poll(async () => {
            const state = await gamePage.getEngineState();
            return {
                hand: state.players.player1.hand.map((c: any) => c.fullName || c.name),
                discard: state.players.player1.discard.map((c: any) => c.fullName || c.name),
                oppPlay: state.players.player2.play.map((c: any) => c.fullName || c.name)
            };
        }, { timeout: 15000 }).toEqual({
            hand: [cardToKeep],
            discard: [cardToDiscard],
            oppPlay: []
        });

        await gamePage.expectCardInDiscardState(merfolk, 2);
    });

});
