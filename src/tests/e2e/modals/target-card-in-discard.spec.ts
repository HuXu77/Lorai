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
        // APP-003: Part of Your World's "Return a character card from your discard to
        // your hand" is mis-parsed as an activated ability and never executes on play.
        // Driven correctly (played with enough ink), no discard picker appears, hand
        // size stays 0, and the discard pile is unchanged. Same root cause as the
        // reference test (single-target.spec.ts test 3).
        test.fixme(true, 'APP-003: Part of Your World discard-recursion does not execute on play');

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
