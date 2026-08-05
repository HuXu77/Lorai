import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Tests for Single Target Selection Pattern (Category 3)
 */

test.describe('Single Target Selection - "Chosen Character" Effects @triggered', () => {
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

        await gamePage.playCardFromHand('Part of Your World');

        // The song opens a picker listing the eligible characters in the discard.
        const modal = await gamePage.expectModal();
        await expect(modal).toContainText(/Return a character card from your discard/i);
        await gamePage.selectTarget(discardName);

        // The chosen character moves discard -> hand.
        const state = await gamePage.getEngineState();
        const p1 = state.players.player1;
        const inHand = p1.hand.some((c: any) => (c.fullName || c.name) === discardName);
        expect(inHand, `${discardName} should be returned to hand`).toBe(true);
        const stillInDiscard = p1.discard.some((c: any) => (c.fullName || c.name) === discardName);
        expect(stillInDiscard, `${discardName} should have left the discard`).toBe(false);
    });
});

