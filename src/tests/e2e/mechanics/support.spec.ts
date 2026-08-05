import { test, expect } from '../fixtures/game-fixture';

test.describe('Mechanic: Support @keyword', () => {
    test('should prompt to add support when questing', async ({ gamePage }) => {
        const heiheiName = 'HeiHei - Boat Snack';   // Support, 1 strength, 1 lore
        const stitchName = 'Stitch - Rock Star';    // 3 strength

        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                play: [
                    { name: heiheiName, ready: true, turnPlayed: 0 },
                    { name: stitchName, ready: true, turnPlayed: 0 }
                ],
                hand: [],
                inkwell: [],
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                deck: ['Mickey Mouse - True Friend']
            },
            turnPlayer: 'player1'
        });

        // Quest with HeiHei to trigger Support.
        await gamePage.clickCardInPlay(heiheiName);
        const questBtn = gamePage.page.getByRole('button', { name: 'Quest' });
        await expect(questBtn).toBeVisible();
        await questBtn.click();

        // Support goes straight to a target picker (it is not a Yes/No prompt).
        // Scope text assertions to the modal — "Support" also appears on the board
        // as an ability badge, which would trip Playwright's strict mode.
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toBeVisible();
        await expect(modal).toContainText(/Support/i);
        await expect(modal).toContainText(new RegExp(`Choose a character for HeiHei to support`, 'i'));

        // Add HeiHei's 1 strength to Stitch.
        await gamePage.selectTarget(stitchName);

        // Verify the outcome in engine state: HeiHei exerted from questing,
        // lore gained, and Stitch buffed by HeiHei's strength (3 -> 4).
        const state = await gamePage.getEngineState();
        const p1 = state.players.player1;

        const heihei = p1.play.find((c: any) => (c.fullName || c.name) === heiheiName);
        expect(heihei, 'HeiHei should still be in play').toBeTruthy();
        expect(heihei.ready, 'HeiHei should be exerted after questing').toBe(false);

        expect(p1.lore, "questing with HeiHei should gain that character's lore").toBe(1);

        const stitch = p1.play.find((c: any) => (c.fullName || c.name) === stitchName);
        expect(stitch, 'Stitch should still be in play').toBeTruthy();
        expect(stitch.strength, 'Stitch should get +1 strength from Support').toBe(4);
    });
});
