import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Tests for Cascading Choices Pattern (Category 7)
 *
 * Two sequential decision points driven end-to-end:
 *   1. Tinker Bell - Tiny Tactician — BATTLE PLANS ⟳ — draw resolves automatically,
 *      then a "Choose a card to discard (1/1)" picker opens.
 *   2. Julieta Madrigal - Excellent Cook — SIGNATURE RECIPE: target picker first,
 *      then a Yes/No "Do you want to draw 1 card(s)?" prompt gated on damage
 *      actually having been removed.
 */

const INK = (n: number) => Array(n).fill('Mickey Mouse - True Friend');

test.describe('Cascading Choices - Sequential Decision Points @triggered', () => {
    test.beforeEach(async ({ gamePage }) => {
        await gamePage.loadTestGame();
    });

    test('should present choices in correct sequence (Draw then Discard)', async ({ gamePage }) => {
        const tinkerBell = 'Tinker Bell - Tiny Tactician'; // cost 3, BATTLE PLANS ⟳
        const discardMe = 'Stitch - New Dog';

        // Tinker Bell is injected already in play with turnPlayed: 0 — a character
        // played this turn is still "drying" and cannot pay a ⟳ activation cost.
        await gamePage.injectState({
            player1: {
                hand: [discardMe],
                inkwell: INK(4),
                play: [{ name: tinkerBell, ready: true, turnPlayed: 0 }],
                deck: ['Mickey Mouse - True Friend', 'Mickey Mouse - True Friend']
            },
            player2: { deck: ['Mickey Mouse - True Friend'] }
        });

        await gamePage.expectHandSize(1);

        // The action-menu button reads `✨ Ability "⟳ — Draw a card, then choose
        // and discard a card."` — it does NOT read the ability's name ("BATTLE PLANS").
        await gamePage.clickCardInPlay(tinkerBell);
        await gamePage.clickAction('Draw a card, then choose and discard');

        // Step 1: the draw resolves automatically — hand goes 1 -> 2.
        await gamePage.expectHandSize(2);

        // Step 2: the discard picker opens, listing the whole (post-draw) hand.
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toBeVisible();
        await expect(modal).toContainText(/Choose a card to discard/i);

        await gamePage.selectTarget(discardMe);

        // The chosen card leaves hand for the discard; Tinker Bell is exerted.
        await gamePage.expectHandSize(1);
        await gamePage.expectCardInDiscardState(discardMe, 1);

        const state = await gamePage.getEngineState();
        const p1 = state.players.player1;
        expect(p1.hand.some((c: any) => (c.fullName || c.name) === discardMe),
            `${discardMe} should have left hand`).toBe(false);
        const tink = p1.play.find((c: any) => (c.fullName || c.name) === tinkerBell);
        expect(tink.ready, 'Tinker Bell should be exerted by the ⟳ cost').toBe(false);
    });

    test('should handle conditional cascading (Julieta Madrigal)', async ({ gamePage }) => {
        // SIGNATURE RECIPE: "When you play this character, you may remove up to 2
        // damage from chosen character. If you removed damage this way, you may
        // draw a card." Julieta costs 3 (verified in allCards.json).
        const julieta = 'Julieta Madrigal - Excellent Cook';
        const targetName = 'Mickey Mouse - True Friend';

        await gamePage.injectState({
            player1: {
                hand: [julieta],
                inkwell: INK(4),
                play: [{ name: targetName, damage: 2 }],
                deck: ['Mickey Mouse - True Friend', 'Mickey Mouse - True Friend']
            },
            player2: { deck: ['Mickey Mouse - True Friend'] }
        });

        await gamePage.playCardFromHand(julieta);

        // Decision 1: choose the character to heal (multi-select picker — the
        // selection must be confirmed).
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toBeVisible();
        await expect(modal).toContainText(/SIGNATURE RECIPE/i);
        await modal.getByRole('button', { name: targetName, exact: false }).first().click();
        await modal.locator('button').filter({ hasText: /Confirm/i }).first().click();

        // Decision 2: because damage WAS removed, the optional draw prompt appears.
        await expect(modal).toContainText(/Do you want to draw 1 card/i);

        // Damage is already gone by the time the second prompt is offered.
        const mid = await gamePage.getEngineState();
        const healed = mid.players.player1.play
            .find((c: any) => (c.fullName || c.name) === targetName);
        expect(healed.damage ?? 0, 'up to 2 damage should have been removed').toBe(0);

        await gamePage.confirmModal(); // "Yes"

        // Julieta was played out of hand, so the drawn card leaves the hand at 1.
        await gamePage.expectHandSize(1);
        await gamePage.expectCardInPlayState(julieta, 1);
    });
});
