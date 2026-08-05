import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Tests for Multiple Target Selection Pattern (Category 4)
 *
 * Elsa - Spirit of Winter (cost 8): DEEP FREEZE — "When you play this character,
 * exert up to 2 chosen characters." The picker is a multi-select ("Select 0 to 2
 * cards"): click each target button, then Confirm. Exert is verified via engine
 * state (ready === false), since the UI log is unreliable for state effects.
 */

/** Click a target button inside the multi-select choice modal (without confirming). */
async function pickMultiTarget(gamePage: any, name: string) {
    const modal = gamePage.page.locator('[data-testid="choice-modal"]');
    const pattern = new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    await modal.getByRole('button', { name: pattern }).first().click();
}

function findInPlay(state: any, player: 'player1' | 'player2', name: string) {
    return (state.players[player].play || []).find((c: any) =>
        (c.fullName || c.name || '').includes(name));
}

test.describe('Multiple Target Selection - "Choose Up To X" Effects @triggered', () => {
    test.beforeEach(async ({ gamePage }) => {
        await gamePage.loadTestGame();
    });

    test('should allow selecting multiple targets up to maximum', async ({ gamePage }) => {
        // Setup: Elsa - Spirit of Winter (cost 8, exert up to 2 chosen characters).
        await gamePage.injectState({
            player1: {
                hand: ['Elsa - Spirit of Winter'],
                inkwell: Array(8).fill('Mickey Mouse - True Friend'), // cost 8
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                play: [{ name: 'Mickey Mouse - True Friend' }, { name: 'Minnie Mouse - Always Classy' }],
                deck: ['Mickey Mouse - True Friend']
            }
        });

        await gamePage.playCardFromHand('Elsa - Spirit of Winter');

        // Multi-select: pick both targets, then confirm.
        await pickMultiTarget(gamePage, 'Mickey Mouse - True Friend');
        await pickMultiTarget(gamePage, 'Minnie Mouse - Always Classy');
        await gamePage.confirmModal();

        // Both opponent characters should be exerted (ready === false).
        const state = await gamePage.getEngineState();
        const mickey = findInPlay(state, 'player2', 'Mickey Mouse - True Friend');
        const minnie = findInPlay(state, 'player2', 'Minnie Mouse - Always Classy');
        expect(mickey?.ready, 'Mickey should be exerted').toBe(false);
        expect(minnie?.ready, 'Minnie should be exerted').toBe(false);
    });

    test('should allow selecting fewer than max targets (0 or 1)', async ({ gamePage }) => {
        // Same setup
        await gamePage.injectState({
            player1: {
                hand: ['Elsa - Spirit of Winter'],
                inkwell: Array(8).fill('Mickey Mouse - True Friend'), // cost 8
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                play: [{ name: 'Mickey Mouse - True Friend' }, { name: 'Minnie Mouse - Always Classy' }],
                deck: ['Mickey Mouse - True Friend']
            }
        });

        await gamePage.playCardFromHand('Elsa - Spirit of Winter');

        // Select ONLY one target, then confirm.
        await pickMultiTarget(gamePage, 'Mickey Mouse - True Friend');
        await gamePage.confirmModal();

        // Only Mickey exerted; Minnie remains ready.
        const state = await gamePage.getEngineState();
        const mickey = findInPlay(state, 'player2', 'Mickey Mouse - True Friend');
        const minnie = findInPlay(state, 'player2', 'Minnie Mouse - Always Classy');
        expect(mickey?.ready, 'Mickey should be exerted').toBe(false);
        expect(minnie?.ready, 'Minnie should NOT be exerted').toBe(true);
    });
});
