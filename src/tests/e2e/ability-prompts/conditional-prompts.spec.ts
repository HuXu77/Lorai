import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Tests for Conditional Prompt Pattern (Category 6)
 *
 * Subject: "World's Greatest Criminal Mind" (Action/Song, cost 3 — verified in
 * allCards.json; the old comment claiming cost 2 was wrong):
 *   "Banish chosen character with 5 ¤ or more."
 *
 * Real UI behaviour:
 *   - When at least one legal target exists, playing the song opens the target
 *     picker (`[data-testid="choice-modal"]`) listing ONLY the legal targets.
 *   - When no legal target exists the effect fizzles silently: no modal is shown
 *     and the song goes straight to the discard.
 */

const SONG = "World's Greatest Criminal Mind";
const INK = (n: number) => Array(n).fill('Mickey Mouse - True Friend');

test.describe('Conditional Prompts - Condition-Based Effects @triggered', () => {
    test.beforeEach(async ({ gamePage }) => {
        await gamePage.loadTestGame();
    });

    test('should prompt when condition IS met', async ({ gamePage }) => {
        const validTarget = 'Maui - Hero to All';        // 6 ¤ — legal
        const invalidTarget = 'Mickey Mouse - True Friend'; // 3 ¤ — illegal

        await gamePage.injectState({
            player1: {
                hand: [SONG],
                inkwell: INK(4),
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                play: [{ name: validTarget }, { name: invalidTarget }],
                deck: ['Mickey Mouse - True Friend']
            }
        });

        await gamePage.playCardFromHand(SONG);

        // The picker offers only characters with 5 or more strength.
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toBeVisible();
        await expect(modal).toContainText(/Banish chosen character with 5/i);
        await gamePage.expectNotTargetable(invalidTarget);

        await gamePage.selectTarget(validTarget);

        // The legal target is banished; the sub-5-strength character is untouched.
        await gamePage.expectCardNotInPlay(validTarget, 2);
        await gamePage.expectCardInDiscardState(validTarget, 2);
        await gamePage.expectCardInPlayState(invalidTarget, 2);
    });

    test('should NOT allow targeting when condition is not met', async ({ gamePage }) => {
        const invalidTarget = 'Mickey Mouse - True Friend'; // 3/3 — below the 5 ¤ threshold

        await gamePage.injectState({
            player1: {
                hand: [SONG],
                inkwell: INK(4),
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                play: [{ name: invalidTarget }],
                deck: ['Mickey Mouse - True Friend']
            }
        });

        await gamePage.playCardFromHand(SONG);

        // With no legal target the song resolves with no effect and is discarded.
        await expect
            .poll(async () => {
                const state = await gamePage.getEngineState();
                return state.players.player1.discard
                    .some((c: any) => (c.fullName || c.name) === SONG);
            }, { message: `${SONG} should resolve and go to the discard` })
            .toBe(true);

        // No target picker is ever offered.
        await expect(gamePage.page.locator('[data-testid="choice-modal"]')).toHaveCount(0);

        // The illegal target survives.
        await gamePage.expectCardInPlayState(invalidTarget, 2);
        const state = await gamePage.getEngineState();
        const survivor = state.players.player2.play
            .find((c: any) => (c.fullName || c.name) === invalidTarget);
        expect(survivor.damage ?? 0, 'the illegal target should be untouched').toBe(0);
    });
});
