import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Tests for Modal Choice Pattern (Category 5)
 *
 * Subject: Maui's Fish Hook (Item, cost 3)
 *   IT'S MAUI TIME!  (static) If you have a character named Maui in play, you may
 *                    use this item's Shapeshift ability for free.
 *   SHAPESHIFT       (activated) ⟳, 2 ⬡ — Choose one:
 *                    • Chosen character gains Evasive until the start of your next turn.
 *                    • Chosen character gets +3 ¤ this turn.
 *
 * Costs verified against allCards.json: the item is 3 ink (the old comment said 2),
 * and SHAPESHIFT costs a further 2 ink, so 5+ ready ink is required.
 *
 * Both tests are blocked on real game bugs — see APP-401 / APP-402 below.
 */

const INK = (n: number) => Array(n).fill('Mickey Mouse - True Friend');

/**
 * Open the action menu for a card in play and click its activated ability.
 * The button does NOT read the ability's name — it reads
 * `✨ Ability "⟳, 2 ⬡ — Choose one: …"` — so match on the effect text.
 */
async function useShapeshift(gamePage: any) {
    await gamePage.clickCardInPlay("Maui's Fish Hook");
    await gamePage.clickAction('Choose one');
}

test.describe('Modal Choices - "Choose One" Effects', () => {
    test.beforeEach(async ({ gamePage }) => {
        await gamePage.loadTestGame();
    });

    test('should display all available options in modal', async ({ gamePage }) => {
        test.fixme(true, 'APP-401: activated-ability index off-by-one — clicking SHAPESHIFT dispatches the static ability and does nothing');

        await gamePage.injectState({
            player1: {
                hand: ["Maui's Fish Hook"],
                // Item costs 3, SHAPESHIFT costs 2 more.
                inkwell: INK(6),
                play: [{ name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 }],
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                deck: ['Mickey Mouse - True Friend']
            }
        });

        await gamePage.playCardFromHand("Maui's Fish Hook");
        await useShapeshift(gamePage);

        // The "Choose one" modal should list both bullets before any targeting.
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toBeVisible();
        await expect(modal).toContainText(/Choose one/i);
        await expect(modal).toContainText(/Evasive/i);
        await expect(modal).toContainText(/\+3/);
    });

    test('should execute selected option and ignore others', async ({ gamePage }) => {
        test.fixme(true, 'APP-401 / APP-402: SHAPESHIFT never fires, and activated "Choose one" bullets are flattened instead of offered as a choice');

        const targetName = 'Mickey Mouse - True Friend'; // 3 strength base

        await gamePage.injectState({
            player1: {
                hand: ["Maui's Fish Hook"],
                inkwell: INK(6),
                play: [{ name: targetName, ready: true, turnPlayed: 0 }],
                deck: ['Mickey Mouse - True Friend']
            },
            player2: { deck: ['Mickey Mouse - True Friend'] }
        });

        await gamePage.playCardFromHand("Maui's Fish Hook");
        await useShapeshift(gamePage);

        // Pick the second bullet (+3 strength), then choose the character.
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toBeVisible();
        await modal.locator('button').filter({ hasText: /\+3/ }).first().click();
        await gamePage.selectTarget(targetName);

        // Only the chosen bullet applies: +3 strength, and NO Evasive granted.
        const state = await gamePage.getEngineState();
        const target = state.players.player1.play
            .find((c: any) => (c.fullName || c.name) === targetName);
        expect(target, `${targetName} should still be in play`).toBeTruthy();
        expect(target.strength, 'chosen character should get +3 strength').toBe(6);

        const keywords = JSON.stringify(target.keywords ?? []);
        expect(keywords, 'the unchosen bullet (Evasive) must NOT apply').not.toMatch(/evasive/i);
    });
});
