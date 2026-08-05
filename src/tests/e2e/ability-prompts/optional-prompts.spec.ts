import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Tests for Optional Prompt Interaction Pattern (Category 2)
 *
 * Tests verify that "you may" effects correctly display prompts to the user
 * and that the UI responds appropriately to user choices.
 */

test.describe('Optional Prompts - "You May" Effects @triggered', () => {
    test.beforeEach(async ({ gamePage }) => {
        await gamePage.loadTestGame();
    });

    test('should display Yes/No modal for "you may draw" effect', async ({ gamePage }) => {
        // Setup: Maleficent - Sorceress (Cost 3, when played you may draw 1)
        await gamePage.injectState({
            player1: {
                hand: ['Maleficent - Sorceress'],
                inkwell: Array(3).fill('Mickey Mouse - True Friend'), // cost 3
                deck: ['Mickey Mouse - True Friend'] // Card to draw
            },
            player2: {
                deck: ['Mickey Mouse - True Friend']
            }
        });

        // Play the character
        await gamePage.playCardFromHand('Maleficent - Sorceress');

        // Verify modal appears (shows the ability text and a Yes/No prompt)
        const modal = await gamePage.expectModal();
        await expect(modal).toContainText(/draw a card/i);

        // Click Yes
        await gamePage.confirmModal(); // Handles "Yes", "Confirm", etc.

        // Verify effect: Hand size should be 1 (0 after play + 1 drawn)
        await gamePage.expectHandSize(1);
    });

    test('should respect "No" choice and not execute effect', async ({ gamePage }) => {
        await gamePage.injectState({
            player1: {
                hand: ['Maleficent - Sorceress'],
                inkwell: Array(3).fill('Mickey Mouse - True Friend'), // cost 3
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                deck: ['Mickey Mouse - True Friend']
            }
        });

        await gamePage.playCardFromHand('Maleficent - Sorceress');

        // Verify modal appears
        await gamePage.expectModal();

        // Click No
        await gamePage.cancelModal();

        // Verify effect: Hand size should be 0 (0 after play + 0 drawn)
        await gamePage.expectHandSize(0);
    });

    test('should handle optional damage effect (Switch to Targeting)', async ({ gamePage }) => {
        // Setup: Stitch - Team Underdog (Cost 4, when played may deal 2 damage to chosen char)
        const targetName = 'Mickey Mouse - True Friend';
        await gamePage.injectState({
            player1: {
                hand: ['Stitch - Team Underdog'],
                inkwell: Array(4).fill('Mickey Mouse - True Friend'), // cost 4
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                play: [{ name: targetName }], // Target (3 willpower, survives 2 damage)
                deck: ['Mickey Mouse - True Friend']
            }
        });

        await gamePage.playCardFromHand('Stitch - Team Underdog');

        // "You may deal 2 damage to chosen character" opens a target picker FIRST;
        // pick the opponent's Mickey via the modal (do NOT click the board card)...
        await gamePage.selectTarget(targetName);
        // ...then the optional "Yes!/No, Skip" confirm appears — accept it.
        await gamePage.selectModalOption('Yes');

        // The UI log does not record damage (APP-002); assert the outcome via engine
        // state instead. Mickey has 3 willpower, so 2 damage leaves it in play with
        // damage === 2.
        const state = await gamePage.getEngineState();
        const mickey = (state.players.player2.play || []).find((c: any) =>
            (c.fullName || c.name || '').includes(targetName));
        expect(mickey, `"${targetName}" should still be in play`).toBeTruthy();
        expect(mickey.damage, `"${targetName}" should have taken 2 damage`).toBe(2);
    });
});
