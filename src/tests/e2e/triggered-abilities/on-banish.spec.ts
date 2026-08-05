import { test, expect } from "../fixtures/game-fixture";

test.describe("Triggered Ability: On Banish @triggered", () => {
    test("Marshmallow - Persistent Guardian goes to hand when banished", async ({ gamePage }) => {
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [
                    { name: "Maui - Hero to All", ready: true, turnPlayed: 0 } 
                ],
                deck: Array(10).fill("Generic Ink")
            },
            player2: {
                play: [
                    { name: "Marshmallow - Persistent Guardian", ready: false, turnPlayed: 0 } 
                ],
                inkwell: Array(2).fill("Generic Ink"),
                deck: Array(10).fill("Generic Ink")
            },
            turnPlayer: "player1"
        });

        // Player 1 challenges Marshmallow
        await gamePage.clickCardInPlay("Maui - Hero to All", 1);
        await gamePage.clickAction("Challenge");
        await gamePage.selectTarget("Marshmallow - Persistent Guardian");

        // Wait for Marshmallow prompt
        const choiceModal = gamePage.page.locator('[data-testid="choice-modal"], [role="dialog"]').first();
        await expect(choiceModal).toBeVisible();
        
        const option = choiceModal.getByRole("button", { name: /Marshmallow|Yes|Confirm/i }).first();
        await option.click();

        await gamePage.page.waitForTimeout(1000);

        // Verify Marshmallow is in the hand and not in discard
        await gamePage.expectCardInHand("Marshmallow - Persistent Guardian", 2);
        await gamePage.expectCardNotInDiscard("Marshmallow - Persistent Guardian", 2);
    });
});
