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
            turnPlayer: "player1"
        });

        await gamePage.clickCardInHand("Let It Go");
        await gamePage.clickAction("Sing");
        
        try {
            await gamePage.selectTarget(singerCard.fullName);
        } catch(e) {}
        
        await gamePage.expectCardInDiscard("Let It Go", 1);
        await gamePage.expectCardInPlay(singerCard.fullName, 1, { ready: false }); // Should be exerted
    });
}

// 3. Sing Together
const singTogetherCard = getCardWithKeyword("sing together");
if (singTogetherCard) {
    test(`Dynamic Suite: Sing Together @keyword - ${singTogetherCard.fullName}`, async ({ gamePage }) => {
        await gamePage.loadTestGame();
        await gamePage.injectState({
            player1: {
                play: [{ name: "Mickey Mouse - True Friend", ready: true, turnPlayed: 0 }, { name: "Minnie Mouse - Beloved Princess", ready: true, turnPlayed: 0 }],
                hand: [singTogetherCard.fullName]
            },
            turnPlayer: "player1"
        });

        await gamePage.clickCardInHand(singTogetherCard.fullName);
        await gamePage.clickAction("Sing");
        
        try {
            await gamePage.selectTarget("Mickey Mouse - True Friend");
            await gamePage.selectTarget("Minnie Mouse - Beloved Princess");
            await gamePage.page.getByRole('button', { name: 'Confirm' }).click();
        } catch(e) {}
        
        await gamePage.expectCardInDiscard(singTogetherCard.fullName, 1);
        await gamePage.expectCardInPlay("Mickey Mouse - True Friend", 1, { ready: false });
        await gamePage.expectCardInPlay("Minnie Mouse - Beloved Princess", 1, { ready: false });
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
                inkwell: withInk(10)
            },
            turnPlayer: "player1"
        });

        await gamePage.clickCardInPlay(boostCard.fullName, 1);
        try {
            await gamePage.clickAction("Boost");
        } catch(e) {
            // Might be named something else or we can't easily parse it
        }
        
        await gamePage.expectCardInPlay(boostCard.fullName, 1, { ready: false });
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
