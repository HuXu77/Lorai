import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Tests for Single Target Selection Pattern (Category 3)
 */

test.describe('Single Target Selection - "Chosen Character" Effects', () => {
    test.beforeEach(async ({ gamePage }) => {
        await gamePage.loadTestGame();
    });

    test('should highlight valid targets for damage effect', async ({ gamePage }) => {
        // Setup: Smash (Deal 3 damage to chosen character)
        const targetName = 'Mickey Mouse - True Friend';
        await gamePage.injectState({
            player1: {
                hand: ['Smash'],
                inkwell: ['Mickey Mouse - True Friend', 'Mickey Mouse - True Friend', 'Mickey Mouse - True Friend'],
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                play: [{ name: targetName }],
                deck: ['Mickey Mouse - True Friend']
            }
        });

        await gamePage.playCardFromHand('Smash');

        // Playing Smash opens a target picker modal; select the target there.
        await gamePage.selectTarget(targetName);

        // Smash deals 3 damage; the target (3 willpower) is banished.
        await gamePage.expectCardNotInPlay(targetName, 2);
        await gamePage.expectCardInDiscardState(targetName, 2);
    });

    test('should restrict targeting by type (Item vs Character)', async ({ gamePage }) => {
        // Setup: Break (Banish chosen item)
        // Opponent has a character AND an item
        const charName = 'Mickey Mouse - True Friend';
        const itemName = 'Frying Pan';

        await gamePage.injectState({
            player1: {
                hand: ['Break'],
                inkwell: ['Mickey Mouse - True Friend', 'Mickey Mouse - True Friend'],
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                play: [{ name: charName }, { name: itemName }],
                deck: ['Mickey Mouse - True Friend']
            }
        });

        await gamePage.playCardFromHand('Break');

        // Break targets an item: the picker must offer the item but NOT the character.
        await gamePage.expectNotTargetable(charName);
        await gamePage.selectTarget(itemName);

        // Item is banished; the character is untouched.
        await gamePage.expectCardNotInPlay(itemName, 2);
        await gamePage.expectCardInPlayState(charName, 2);
    });

    test('should handle Recursion (Select from Discard)', async ({ gamePage }) => {
        // KNOWN FAILURE — APP-003: Part of Your World's "Return a character card from
        // your discard to your hand" effect is mis-parsed as an `activated` ability and
        // never executes on play (no picker appears, nothing returns). Remove this
        // annotation once APP-003 is fixed. See docs/e2e-bug-log.md.
        test.fixme(true, 'APP-003: song discard-recursion effect does not execute on play');

        // Setup: Part of Your World (Return character from discard)
        // Use a different card to ensure no ID conflicts or specific card issues
        const discardName = 'Stitch - New Dog';

        await gamePage.injectState({
            player1: {
                hand: ['Part of Your World'],
                discard: [discardName],
                inkwell: ['Mickey Mouse - True Friend', 'Mickey Mouse - True Friend', 'Mickey Mouse - True Friend'],
                deck: ['Mickey Mouse - True Friend']
            },
            player2: { deck: ['Mickey Mouse - True Friend'] }
        });

        // Add a small wait to ensure state is fully settled and indexed
        await gamePage.page.waitForTimeout(2000);

        await gamePage.playCardFromHand('Part of Your World');

        // Verify Discard Modal appears
        const modal = await gamePage.expectModal('discard-browser');
        await expect(modal).toBeVisible();

        // Select card from discard
        // Targeted fix: Find card in modal
        const cardInModal = modal.locator(`img[alt="${discardName}"]`).first();
        await expect(cardInModal).toBeVisible({ timeout: 5000 });
        await cardInModal.click();

        // Verify returned to hand
        await gamePage.expectLogMessage(`Part of Your World returns ${discardName} to hand`);
        await gamePage.expectHandSize(1); // 0 -> 1
    });
});

