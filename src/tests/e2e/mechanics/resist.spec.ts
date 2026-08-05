import { test, expect } from '../fixtures/game-fixture';
import { withInk, enoughFor } from '../utils/scenarios';

test.describe('Mechanic: Resist @keyword', () => {

    test('Resist +2 reduces damage taken by 2', async ({ gamePage }) => {
        // Tiana - Celebrating Princess has Resist +2 (Strength 1, Willpower 4)
        // Target: Simba - Protective Cub has Strength 2, Willpower 3
        // Simba hits Tiana for 2, Resist +2 reduces it to 0.

        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [
                    { name: 'Tiana - Celebrating Princess', ready: true, turnPlayed: 0 }
                ],
                deck: Array(10).fill('Generic Ink')
            },
            player2: {
                play: [
                    { name: 'Simba - Protective Cub', ready: false, turnPlayed: 0 }
                ],
                deck: Array(10).fill('Generic Ink')
            },
            turnPlayer: 'player1'
        });

        await gamePage.page.waitForTimeout(3000);

        // Challenge Simba
        await gamePage.clickCardInPlay('Tiana - Celebrating Princess', 1);
        await gamePage.clickAction('Challenge');

        await gamePage.selectChallengeTarget('Simba - Protective Cub');

        await gamePage.page.waitForTimeout(1000);

        // Verify Tiana took 0 damage from Pongo (due to Resist +2)
        const state = await gamePage.getEngineState();
        const tiana = state.players.player1.play.find((c: any) => c.name.includes('Tiana'));
        expect(tiana.damage).toBe(0); // 2 damage reduced by 2
    });
});
