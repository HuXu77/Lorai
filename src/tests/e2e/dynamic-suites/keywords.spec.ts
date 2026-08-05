import { test, expect } from '../fixtures/game-fixture';
import { getUncoveredCards } from '../../../scripts/coverage-matrix';
import { withInk, enoughFor } from '../utils/scenarios';
import * as fs from 'fs';
import * as path from 'path';

// Load cards
const cardsPath = path.join(__dirname, '../../../../allCards.json');
const cardsData = JSON.parse(fs.readFileSync(cardsPath, 'utf8'));
const allCards = cardsData.cards;

// Get uncovered cards
const uncovered = getUncoveredCards(allCards as any);

// Helper to get keywords for a card
function getKeywords(card: any): Set<string> {
    return new Set<string>([
        ...(card.keywordAbilities || []),
        ...((card.abilities || []).filter((a: any) => a.type === 'keyword' && a.keyword).map((a: any) => a.keyword)),
    ]);
}

// Group uncovered cards by keyword
const keywordsToTest = ['Evasive', 'Rush', 'Ward', 'Bodyguard', 'Support', 'Resist', 'Challenger', 'Reckless', 'Vanish'];
const grouped = new Map<string, any[]>();

for (const card of uncovered) {
    const kws = getKeywords(card);
    for (const kw of keywordsToTest) {
        if (kws.has(kw)) {
            if (!grouped.has(kw)) grouped.set(kw, []);
            grouped.get(kw)!.push(card);
        }
    }
}

// ==========================================
// DYNAMIC TEST GENERATION
// ==========================================

// 1. Evasive
if (grouped.has('Evasive')) {
    test.describe('Dynamic Suite: Evasive @keyword', () => {
        for (const card of grouped.get('Evasive')!.slice(0, 1)) {
            test(`${card.fullName} - Cannot be challenged without Evasive`, async ({ gamePage }) => {
                test.fixme(true, 'APP-615: setup fails — injectState leaves an empty board, so this test times out in clickAction before Evasive is ever exercised. The original APP-605 reason was never reproduced.');
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        play: [{ name: "Maui - Hero to All", ready: true, turnPlayed: 0 }]
                    },
                    player2: {
                        play: [{ name: card.fullName || card.name, ready: false, turnPlayed: 0 }]
                    },
                    turnPlayer: 'player1'
                });

                // Maui tries to challenge the Evasive card
                await gamePage.clickCardInPlay("Maui - Hero to All", 1);
                await gamePage.clickAction("Challenge");
                await gamePage.expectNotChallengeable(card.fullName || card.name);
            });
        }
    });
}

// 2. Rush
if (grouped.has("Rush")) {
    test.describe("Dynamic Suite: Rush @keyword", () => {
        for (const card of grouped.get("Rush")!.slice(0, 1)) {
            test(card.fullName + " - Can challenge on the turn it is played", async ({ gamePage }) => {
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        hand: [card.fullName || card.name],
                        inkwell: withInk(enoughFor(card.fullName || card.name)),
                        play: []
                    },
                    player2: {
                        play: [{ name: "Mickey Mouse - True Friend", ready: false, turnPlayed: 0 }]
                    },
                    turnPlayer: "player1"
                });

                // Play the card
                await gamePage.clickCardInHand(card.fullName || card.name);
                await gamePage.clickAction("Play Card");

                // Immediately challenge!
                await gamePage.clickCardInPlay(card.fullName || card.name, 1);
                await gamePage.clickAction("Challenge");
                await gamePage.selectChallengeTarget("Mickey Mouse - True Friend");
                await gamePage.expectCardInPlayState("Mickey Mouse - True Friend", 2);
            });
        }
    });
}

// 3. Ward
if (grouped.has("Ward")) {
    test.describe("Dynamic Suite: Ward @keyword", () => {
        for (const card of grouped.get("Ward")!.slice(0, 1)) {
            test(card.fullName + " - Cannot be targeted by opponents", async ({ gamePage }) => {
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        hand: ["Fire the Cannons!"],
                        inkwell: withInk(10),
                    },
                    player2: {
                        play: [{ name: card.fullName || card.name, ready: true, turnPlayed: 0 }]
                    },
                    turnPlayer: "player1"
                });

                await gamePage.clickCardInHand("Fire the Cannons!");
                await gamePage.clickAction("Play Card");
                await gamePage.expectNotTargetable(card.fullName || card.name);
            });
        }
    });
}

// 4. Reckless
if (grouped.has("Reckless")) {
    test.describe("Dynamic Suite: Reckless @keyword", () => {
        for (const card of grouped.get("Reckless")!.slice(0, 1)) {
            test(card.fullName + " - Cannot quest", async ({ gamePage }) => {
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        play: [{ name: card.fullName || card.name, ready: true, turnPlayed: 0 }]
                    },
                    turnPlayer: "player1"
                });

                await gamePage.clickCardInPlay(card.fullName || card.name, 1);
                const isMissing = await gamePage.expectActionMissing("Quest");
                expect(isMissing).toBe(true);
            });
        }
    });
}

// 5. Bodyguard
if (grouped.has("Bodyguard")) {
    test.describe("Dynamic Suite: Bodyguard @keyword", () => {
        for (const card of grouped.get("Bodyguard")!.slice(0, 1)) {
            test(card.fullName + " - Protects other exerted characters", async ({ gamePage }) => {
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        play: [{ name: "Maui - Hero to All", ready: true, turnPlayed: 0 }]
                    },
                    player2: {
                        play: [
                            { name: card.fullName || card.name, ready: false, turnPlayed: 0 },
                            { name: "Lilo - Making a Wish", ready: false, turnPlayed: 0 }
                        ]
                    },
                    turnPlayer: "player1"
                });

                await gamePage.clickCardInPlay("Maui - Hero to All", 1);
                await gamePage.clickAction("Challenge");
                // Cannot target Lilo because Bodyguard is exerted
                await gamePage.expectNotTargetable("Lilo - Making a Wish");
            });
        }
    });
}

// 6. Support
if (grouped.has("Support")) {
    test.describe("Dynamic Suite: Support @keyword", () => {
        for (const card of grouped.get("Support")!.slice(0, 1)) {
            test(card.fullName + " - Can give strength to another character when questing", async ({ gamePage }) => {
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        play: [
                            { name: card.fullName || card.name, ready: true, turnPlayed: 0 },
                            { name: "Lilo - Making a Wish", ready: true, turnPlayed: 0 }
                        ]
                    },
                    turnPlayer: "player1"
                });

                await gamePage.clickCardInPlay(card.fullName || card.name, 1);
                await gamePage.clickAction("Quest");
                
                // Select Lilo for support
                await gamePage.selectTarget("Lilo - Making a Wish");

                // Assuming Lilo is 1/1, her strength should become 1 + card.strength
                const expectedStrength = 1 + (card.strength || 0);
                await gamePage.expectCardInPlay("Lilo - Making a Wish", 1, { strength: expectedStrength });
            });
        }
    });
}

// 7. Resist
if (grouped.has("Resist")) {
    test.describe("Dynamic Suite: Resist @keyword", () => {
        for (const card of grouped.get("Resist")!.slice(0, 1)) {
            test(card.fullName + " - Reduces incoming damage", async ({ gamePage }) => {
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        play: [{ name: "Maui - Hero to All", ready: true, turnPlayed: 0 }]
                    },
                    player2: {
                        play: [{ name: card.fullName || card.name, ready: false, turnPlayed: 0 }]
                    },
                    turnPlayer: "player1"
                });

                // Parse resist amount
                const match = (card.fullText || "").match(/Resist \+(\d+)/);
                const resist = match ? parseInt(match[1]) : 1;

                // Maui attacks (6 damage)
                await gamePage.clickCardInPlay("Maui - Hero to All", 1);
                await gamePage.clickAction("Challenge");
                await gamePage.selectChallengeTarget(card.fullName || card.name);

                // Expected damage taken by the resist card
                const dmg = Math.max(0, 6 - resist);
                if (dmg >= (card.willpower || 1)) {
                    // It should be banished
                    await gamePage.expectCardInDiscardState(card.fullName || card.name, 2);
                } else {
                    // It should survive with damage
                    await gamePage.expectCardInPlayState(card.fullName || card.name, 2);
                    const state = await gamePage.getEngineState();
                    const target = state.players.player2.play.find((c: any) => (c.fullName || c.name).includes(card.fullName || card.name));
                    expect(target?.damage || 0).toBe(dmg);
                }
            });
        }
    });
}

// 8. Challenger
if (grouped.has("Challenger")) {
    test.describe("Dynamic Suite: Challenger @keyword", () => {
        for (const card of grouped.get("Challenger")!.slice(0, 1)) {
            test(card.fullName + " - Gets strength bonus when challenging", async ({ gamePage }) => {
                test.fixme(true, 'APP-615: setup fails — same empty-board symptom as the Evasive test. The original APP-606 reason was never reproduced.');
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        play: [{ name: card.fullName || card.name, ready: true, turnPlayed: 0 }]
                    },
                    player2: {
                        play: [{ name: "Simba - Protective Cub", ready: false, turnPlayed: 0 }] // 2/3
                    },
                    turnPlayer: "player1"
                });

                const match = (card.fullText || "").match(/Challenger \+(\d+)/);
                const challengerBonus = match ? parseInt(match[1]) : 1;
                const baseStrength = card.strength || 0;
                const totalStrength = baseStrength + challengerBonus;

                await gamePage.clickCardInPlay(card.fullName || card.name, 1);
                await gamePage.clickAction("Challenge");
                await gamePage.selectChallengeTarget("Simba - Protective Cub");

                // Simba takes totalStrength damage
                if (totalStrength >= 3) {
                    await gamePage.expectCardInDiscardState("Simba - Protective Cub", 2);
                } else {
                    await gamePage.expectCardInPlayState("Simba - Protective Cub", 2);
                    const state = await gamePage.getEngineState();
                    const target = state.players.player2.play.find((c: any) => (c.fullName || c.name).includes("Simba"));
                    expect(target?.damage || 0).toBe(totalStrength);
                }
            });
        }
    });
}

// 9. Vanish
if (grouped.has("Vanish")) {
    test.describe("Dynamic Suite: Vanish @keyword", () => {
        for (const card of grouped.get("Vanish")!.slice(0, 1)) {
            test(card.fullName + " - Returns to hand when banished in a challenge", async ({ gamePage }) => {
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        play: [{ name: card.fullName || card.name, ready: true, turnPlayed: 0 }]
                    },
                    player2: {
                        // Maui will banish basically anything with 6 damage
                        play: [{ name: "Maui - Hero to All", ready: false, turnPlayed: 0 }]
                    },
                    turnPlayer: "player1"
                });

                await gamePage.clickCardInPlay(card.fullName || card.name, 1);
                await gamePage.clickAction("Challenge");
                await gamePage.selectChallengeTarget("Maui - Hero to All");

                // The card should return to hand, not discard
                await gamePage.expectCardInHand(card.fullName || card.name);
            });
        }
    });
}
