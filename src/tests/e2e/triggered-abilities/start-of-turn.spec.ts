import { test, expect } from "../fixtures/game-fixture";

test.describe("Triggered Ability: Start of Turn @triggered", () => {
    test("Pluto - Determined Defender removes up to 3 damage at start of turn", async ({ gamePage }) => {
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [
                    { name: "Pluto - Determined Defender", ready: true, turnPlayed: 0, damage: 4 }
                ],
                deck: Array(10).fill("Generic Ink")
            },
            player2: {
                deck: Array(10).fill("Generic Ink")
            },
            turnPlayer: "player2" // Start on player 2 turn, pass to player 1 to trigger start of turn
        });

        await gamePage.page.getByRole('button', { name: '🔄' }).click();
        await gamePage.page.waitForTimeout(1000);

        // Wait for Pluto prompt to remove up to 3 damage
        await gamePage.selectTarget("Pluto - Determined Defender");

        await gamePage.page.waitForTimeout(1000);

        // Verify Pluto has 1 damage (4 - 3)
        const state = await gamePage.getEngineState();
        const pluto = state.players.player1.play.find((c: any) => c.name.includes("Pluto"));
        expect(pluto.damage).toBe(1);
    });
});
