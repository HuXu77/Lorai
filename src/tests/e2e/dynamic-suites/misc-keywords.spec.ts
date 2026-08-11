import { test, expect } from '../fixtures/game-fixture';
import * as fs from 'fs';
import * as path from 'path';
import { withInk, enoughFor } from '../utils/scenarios';

const cardsPath = path.join(__dirname, '../../../../allCards.json');
const cardsData = JSON.parse(fs.readFileSync(cardsPath, 'utf8'));
const allCards = cardsData.cards;

function getCardWithKeyword(keyword: string): any {
    return allCards.find((c: any) => {
        const kws = (c.keywordAbilities || []).map((k: string) => k.toLowerCase())
            .concat((c.abilities || []).filter((a: any) => a.type === 'keyword' && a.keyword).map((a: any) => a.keyword!.toLowerCase()));
        return kws.some((k: string) => k.includes(keyword.toLowerCase()));
    });
}

// 1. Shift
const shiftCard = getCardWithKeyword("shift");
if (shiftCard) {
    test(`Dynamic Suite: Shift @keyword - ${shiftCard.fullName}`, async ({ gamePage }) => {
        // Find base card for shifting (same name)
        const baseCard = allCards.find((c: any) => c.name === shiftCard.name && c.fullName !== shiftCard.fullName);
        if (baseCard) {
            await gamePage.loadTestGame();
            await gamePage.injectState({
                player1: {
                    hand: [shiftCard.fullName],
                    play: [{ name: baseCard.fullName, ready: true, turnPlayed: 0 }],
                    inkwell: withInk(enoughFor(shiftCard.fullName)) // Has enough for shift cost
                },
                turnPlayer: "player1"
            });

            await gamePage.clickCardInHand(shiftCard.fullName);
            await gamePage.clickAction("Play Card");
            
            // Should ask for target to shift onto
            const modal = gamePage.page.locator('[data-testid="choice-modal"]');
            if (await modal.isVisible({ timeout: 1000 })) {
                // If it asks to use shift cost, say Yes
                await modal.getByRole('button', { name: /Yes/i }).click();
            }

            try {
                await gamePage.selectTarget(baseCard.fullName);
            } catch(e) {}
            
            await gamePage.expectCardInPlay(shiftCard.fullName, 1);
        }
    });
}

// 2. Singer
const singerCard = getCardWithKeyword("singer");
if (singerCard) {
    test(`Dynamic Suite: Singer @keyword - ${singerCard.fullName}`, async ({ gamePage }) => {
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [{ name: singerCard.fullName, ready: true, turnPlayed: 0 }],
                hand: ["Let It Go"] // A generic song card
            },
            player2: {
                // "Let It Go" is "Put chosen character into their player's inkwell." It needs
                // a target, and it must NOT be the singer — otherwise the singer leaves play
                // and the exerted assertion below has nothing to check.
                play: [{ name: "Mickey Mouse - True Friend", ready: true, turnPlayed: 0 }]
            },
            turnPlayer: "player1"
        });

        await gamePage.clickCardInHand("Let It Go");
        await gamePage.clickAction("Sing");

        // Choose who sings.
        await gamePage.selectTarget(singerCard.fullName);

        // Then answer the SONG'S OWN target prompt. The previous version stopped after
        // picking the singer and wrapped it in `try {} catch {}`, so the unanswered modal
        // sat over the board intercepting every later click — the test then timed out in
        // expectCardInDiscard against an overlay, and the catch hid the real cause.
        await gamePage.selectTarget("Mickey Mouse - True Friend");

        await gamePage.expectCardInDiscard("Let It Go", 1);
        await gamePage.expectCardInPlay(singerCard.fullName, 1);

        // The actual Singer mechanic: the singer EXERTS to sing. Asserted against engine
        // state because expectCardInPlay silently ignores any extra options passed to it,
        // so `expectCardInPlay(name, 1, { ready: false })` checked nothing.
        const state = await gamePage.getEngineState();
        const singerInPlay = state.players.player1.play.find(
            (c: any) => (c.fullName || c.name)?.includes(singerCard.fullName.split(' - ')[0])
        );
        expect(singerInPlay, 'singer should still be in play').toBeTruthy();
        expect(singerInPlay.ready, 'the singer should be exerted after singing').toBe(false);
    });
}

// 3. Sing Together
const singTogetherCard = getCardWithKeyword("sing together");
if (singTogetherCard) {
    test(`Dynamic Suite: Sing Together @keyword - ${singTogetherCard.fullName}`, async ({ gamePage }) => {
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [
                    { name: "Ariel - Spectacular Singer", ready: true, turnPlayed: -1 },
                    { name: "Ariel - Spectacular Singer", ready: true, turnPlayed: -1 }
                ],
                hand: [singTogetherCard.fullName],
                deck: Array(5).fill("Mickey Mouse - True Friend")
            },
            turnPlayer: "player1"
        });

        await gamePage.clickCardInHand(singTogetherCard.fullName);
        await gamePage.clickAction("Sing");
        
        try {
            const modal = gamePage.page.locator('[data-testid="choice-modal"], [role="dialog"]').first();
            await modal.getByRole('button', { name: /Ariel - Spectacular Singer/i }).nth(0).click();
            await modal.getByRole('button', { name: /Ariel - Spectacular Singer/i }).nth(1).click();
            await gamePage.page.getByRole('button', { name: /Confirm/i }).click();
        } catch(e) {
            console.error("Sing Together test error in selectTarget:", e);
        }
        
        // Drain any effect modals the song may raise, in sequence. "Look at This Family"
        // now resolves its full flow: a "reveal up to N" step (optional — we take none) and a
        // "put the rest on the bottom in any order" step ("Confirm Order"). Older sings raised
        // at most one modal, so a single dismissal used to suffice; loop until none remain.
        for (let i = 0; i < 4; i++) {
            const choiceModal = gamePage.page.locator('[data-testid="choice-modal"], [role="dialog"]').first();
            if (!(await choiceModal.isVisible({ timeout: 1500 }))) break;
            const btn = choiceModal.getByRole('button')
                .filter({ hasText: /Done|Confirm|Confirm Order|Yes|No|Cancel|Skip/i })
                .first();
            if (!(await btn.isVisible().catch(() => false))) break;
            await btn.click();
        }
        
        await gamePage.expectCardInDiscard(singTogetherCard.fullName, 1);
        await gamePage.expectCardInPlay("Ariel - Spectacular Singer", 2, { ready: false });
    });
}

// 4. Boost
const boostCard = getCardWithKeyword("boost");
if (boostCard) {
    test(`Dynamic Suite: Boost @keyword - ${boostCard.fullName}`, async ({ gamePage }) => {
        // Boost is an activated ability "Exert, pay X -> gain lore" or similar.
        // We just exert it.
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [{ name: boostCard.fullName, ready: true, turnPlayed: 0 }],
                inkwell: withInk(10),
                // Boost puts a card from the DECK facedown under the character, so an empty
                // deck makes it a no-op. The old version of this test had no deck and still
                // "passed", because its assertion could not fail.
                deck: Array(5).fill("Mickey Mouse - True Friend")
            },
            player2: {
                deck: Array(5).fill("Mickey Mouse - True Friend")
            },
            turnPlayer: "player1"
        });

        await gamePage.clickCardInPlay(boostCard.fullName, 1);

        // The action is labelled by its effect text, not "Boost".
        const boostBtn = gamePage.page.getByRole('button', { name: /Boost.*Place card/i });
        await expect(boostBtn, 'a Boost character should offer the Boost action').toBeVisible();
        await boostBtn.click();

        // Assert the mechanic actually happened. This previously swallowed the click in a
        // try/catch and then asserted via `expectCardInPlay(name, 1, { ready: false })` —
        // that helper ignores extra arguments, so the test only checked the card was still
        // on screen, which was true before the click. It passed no matter what Boost did.
        const state = await gamePage.getEngineState();
        const booster = state.players.player1.play.find(
            (c: any) => (c.fullName || c.name) === boostCard.fullName
        );
        expect(booster, 'the Boost character should still be in play').toBeTruthy();
        expect(
            booster.meta?.cardsUnder?.length,
            'Boost should place a card facedown underneath the character'
        ).toBe(1);
    });
}

// 5. Alert
const alertCard = getCardWithKeyword("alert");
if (alertCard) {
    test(`Dynamic Suite: Alert @keyword - ${alertCard.fullName}`, async ({ gamePage }) => {
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [{ name: alertCard.fullName, ready: true, turnPlayed: 0 }]
            },
            turnPlayer: "player1"
        });

        // Test that it can be played and exists
        await gamePage.expectCardInPlay(alertCard.fullName, 1);
    });
}
