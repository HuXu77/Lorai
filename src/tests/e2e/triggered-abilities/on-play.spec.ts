import { test, expect } from "../fixtures/game-fixture";
import { withInk, enoughFor } from "../utils/scenarios";

test.describe("Triggered Ability: On Play @triggered", () => {
    test("Hades - Lord of the Underworld returns a character from discard to hand", async ({ gamePage }) => {
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                hand: ["Hades - Lord of the Underworld"],
                inkwell: withInk(enoughFor("Hades - Lord of the Underworld")),
                discard: ["Mickey Mouse - True Friend"],
                deck: Array(10).fill("Generic Ink")
            },
            player2: {
                deck: Array(10).fill("Generic Ink")
            },
            turnPlayer: "player1"
        });

        await gamePage.playCardFromHand("Hades - Lord of the Underworld");
        
        // Wait for Hades prompt: "WELL OF SOULS"
        await gamePage.selectTarget("Mickey Mouse - True Friend");

        await gamePage.page.waitForTimeout(1000);

        // Verify Mickey Mouse is in hand
        await gamePage.expectCardInHand("Mickey Mouse - True Friend", 1);
        await gamePage.expectCardNotInDiscard("Mickey Mouse - True Friend", 1);
    });
});
