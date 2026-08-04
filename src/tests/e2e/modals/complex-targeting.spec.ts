import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Test: Modal - COMPLEX_TARGETING
 *
 * Tests "Choose up to X targets" functionality.
 * Card: Elsa - Spirit of Winter (cost 8)
 * Ability: "DEEP FREEZE: When you play this character, exert up to 2 chosen
 * characters. They can't ready at the start of their next turn."
 */

test.describe('Modal: Complex Targeting (Elsa)', () => {

    test('should allow choosing 2 opposing characters to exert', async ({ gamePage }) => {
        // APP-201: Elsa's DEEP FREEZE ("exert up to 2 chosen characters") does not
        // fire on play — no target picker appears, pendingChoice stays undefined,
        // and the opposing characters are never exerted. Driven correctly (play
        // Elsa with enough ink), the effect simply never executes.
        test.fixme(true, 'APP-201: Elsa DEEP FREEZE effect does not fire on play');

        await gamePage.loadTestGame();

        // P1: Elsa in hand (cost 8). P2: two ready characters to exert.
        await gamePage.injectState({
            player1: {
                hand: ['Elsa - Spirit of Winter'],
                inkwell: Array(8).fill('Mickey Mouse - True Friend'), // Elsa costs 8
                deck: ['Mickey Mouse - True Friend'],
                lore: 0
            },
            player2: {
                play: [
                    { name: 'Minnie Mouse - Always Classy', ready: true },
                    { name: 'Donald Duck - Musketeer', ready: true }
                ],
                deck: ['Mickey Mouse - True Friend'],
                lore: 0
            },
            turnPlayer: 'player1'
        });

        await gamePage.page.waitForTimeout(1000);

        await gamePage.playCardFromHand('Elsa - Spirit of Winter');

        // DEEP FREEZE opens a target picker (up to 2). Pick both, then confirm.
        await gamePage.selectTarget('Minnie Mouse', { confirm: false });
        await gamePage.selectTarget('Donald Duck');

        // Both chosen characters should now be exerted (ready === false).
        const state = await gamePage.getEngineState();
        const p2 = state.players.player2.play;
        const minnie = p2.find((c: any) => (c.fullName || c.name || '').includes('Minnie Mouse'));
        const donald = p2.find((c: any) => (c.fullName || c.name || '').includes('Donald Duck'));
        expect(minnie?.ready, 'Minnie should be exerted by DEEP FREEZE').toBe(false);
        expect(donald?.ready, 'Donald should be exerted by DEEP FREEZE').toBe(false);
    });

    test('should allow choosing 0 or 1 target (up to 2)', async ({ gamePage }) => {
        // APP-201: same root cause — DEEP FREEZE never produces a picker, so a
        // single-target selection can't be exercised either.
        test.fixme(true, 'APP-201: Elsa DEEP FREEZE effect does not fire on play');

        await gamePage.loadTestGame();

        await gamePage.injectState({
            player1: {
                hand: ['Elsa - Spirit of Winter'],
                inkwell: Array(8).fill('Mickey Mouse - True Friend'), // Elsa costs 8
                deck: ['Mickey Mouse - True Friend']
            },
            player2: {
                play: [{ name: 'Minnie Mouse - Always Classy', ready: true }],
                deck: ['Mickey Mouse - True Friend']
            },
            turnPlayer: 'player1'
        });

        await gamePage.page.waitForTimeout(1000);

        await gamePage.playCardFromHand('Elsa - Spirit of Winter');

        // Choose the single available target.
        await gamePage.selectTarget('Minnie Mouse');

        const state = await gamePage.getEngineState();
        const minnie = state.players.player2.play
            .find((c: any) => (c.fullName || c.name || '').includes('Minnie Mouse'));
        expect(minnie?.ready, 'Minnie should be exerted by DEEP FREEZE').toBe(false);
    });
});
