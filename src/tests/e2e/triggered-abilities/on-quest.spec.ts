import { test, expect } from "../fixtures/game-fixture";

test.describe("Triggered Ability: On Quest @triggered", () => {
    test("Hans - Thirteenth in Line deals 1 damage to chosen character when questing", async ({ gamePage }) => {
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [
                    { name: "Hans - Thirteenth in Line", ready: true, turnPlayed: 0 }
                ],
                deck: Array(10).fill("Generic Ink")
            },
            player2: {
                play: [
                    { name: "Minnie Mouse - Always Classy", ready: true, turnPlayed: 0 }
                ],
                deck: Array(10).fill("Generic Ink")
            },
            turnPlayer: "player1"
        });

        await gamePage.clickCardInPlay("Hans - Thirteenth in Line", 1);
        await gamePage.clickAction("Quest");
        
        // Wait for Hans prompt to choose target for damage
        await gamePage.selectTarget("Minnie Mouse - Always Classy");

        // Handle "may" ability prompt AFTER selecting the target
        const choiceModal = gamePage.page.locator('[data-testid="choice-modal"], [role="dialog"]').first();
        await expect(choiceModal).toBeVisible();
        await choiceModal.locator('button', { hasText: 'Yes' }).first().click();

        await gamePage.page.waitForTimeout(1000);

        // Verify Minnie took 1 damage
        const state = await gamePage.getEngineState();
        const minnie = state.players.player2.play.find((c: any) => c.name.includes("Minnie"));
        expect(minnie.damage).toBe(1);
    });
});
