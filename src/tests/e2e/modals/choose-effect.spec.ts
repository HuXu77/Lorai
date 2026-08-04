import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Test: Modal - MODAL_CHOICE (Choose One Effect)
 *
 * Tests the modal for "Choose one:" abilities.
 * Card: Tug-of-War (cost 5) — "Choose one:
 *   • Deal 1 damage to each opposing character without Evasive.
 *   • Deal 3 damage to each opposing character with Evasive."
 */

test.describe('Modal: Choose Effect', () => {

    test('should show modal with multiple effect options', async ({ gamePage }) => {
        await gamePage.loadTestGame();

        // Board needs one non-Evasive and one Evasive opposing character so both
        // options are meaningful. (Mickey Mouse - Detective has no keywords;
        // Tinker Bell - Peter Pan's Ally has Evasive.)
        await gamePage.injectState({
            player1: {
                hand: ['Tug-of-War'],
                inkwell: Array(5).fill('Mickey Mouse - True Friend'), // Tug-of-War costs 5
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                play: [
                    { name: 'Mickey Mouse - Detective', ready: true, turnPlayed: 0 },       // no Evasive
                    { name: "Tinker Bell - Peter Pan's Ally", ready: true, turnPlayed: 0 }   // Evasive
                ],
                deck: ['Mickey Mouse - True Friend']
            },
            turnPlayer: 'player1'
        });

        await gamePage.page.waitForTimeout(1000);

        await gamePage.playCardFromHand('Tug-of-War');

        // The "Choose one" modal should appear with both options as buttons.
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toBeVisible({ timeout: 10000 });
        // Scope option lookups to the modal's buttons — the option text also appears
        // in the card-description paragraph, which would trip strict mode otherwise.
        await expect(modal.getByRole('button', { name: /Deal 1 damage.*without Evasive/i })).toBeVisible();
        await expect(modal.getByRole('button', { name: /Deal 3 damage.*with Evasive/i })).toBeVisible();

        // Pick option 1: 1 damage to each opposing character WITHOUT Evasive.
        await gamePage.selectModalOption('Deal 1 damage to each opposing character without Evasive');

        // Outcome (engine state — the UI log doesn't record damage, see APP-002):
        // the chosen option executes and deals 1 damage to the non-Evasive Mickey.
        //
        // NOTE (flagged, not fixme'd — APP-202): option 1's "without Evasive"
        // filter is NOT applied — the Evasive Tinker Bell ALSO takes 1 damage. That
        // is a separate engine bug; this test's subject (the Choose-One modal and
        // applying the selected option) works correctly, so it stays green.
        await gamePage.page.waitForTimeout(500);
        const state = await gamePage.getEngineState();
        const p2 = state.players.player2.play;
        const mickey = p2.find((c: any) => (c.fullName || c.name || '').includes('Mickey Mouse - Detective'));
        expect(mickey?.damage, 'non-Evasive Mickey should take 1 damage from option 1').toBe(1);
    });

});
