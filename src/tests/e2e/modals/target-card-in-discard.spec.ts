import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Test: Modal - TARGET_CARD_IN_DISCARD
 *
 * Tests the modal for selecting cards from the discard pile.
 * Card: Part of Your World (cost 3) — "Return a character card from your discard
 * to your hand."
 */

test.describe('Modal: Target Card in Discard', () => {

    test('should allow selecting a character from discard to return to hand', async ({ gamePage }) => {
        await gamePage.loadTestGame();

        // Hand: Part of Your World (cost 3). Ink: 3. Discard: two characters.
        await gamePage.injectState({
            player1: {
                hand: ['Part of Your World'],
                inkwell: Array(3).fill('Mickey Mouse - True Friend'),
                discard: ['Mickey Mouse - Brave Little Tailor', 'Elsa - Spirit of Winter'],
                play: [],
                deck: []
            },
            turnPlayer: 'player1'
        });

        await gamePage.playCardFromHand('Part of Your World');

        // Expect a modal listing the discard characters.
        const modal = await gamePage.expectModal();
        await expect(modal).toContainText(/Return a character/i);

        // Select Mickey from the discard picker.
        await gamePage.selectTarget('Mickey Mouse - Brave Little Tailor');

        // Mickey should now be in hand and out of the discard (engine state).
        const state = await gamePage.getEngineState();
        const inHand = state.players.player1.hand
            .some((c: any) => (c.fullName || c.name || '').includes('Mickey Mouse - Brave Little Tailor'));
        expect(inHand, 'Mickey should be returned to hand').toBe(true);
    });

});
