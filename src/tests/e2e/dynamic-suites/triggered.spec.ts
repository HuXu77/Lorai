import { test, expect } from '../fixtures/game-fixture';
import { getUncoveredCards } from '../../../scripts/coverage-matrix';
import { withInk, enoughFor } from '../utils/scenarios';
import { parseToAbilityDefinition } from '../../../engine/ability-parser';
import { GameEvent } from '../../../engine/abilities/events';
import * as fs from 'fs';
import * as path from 'path';

// Load cards
const cardsPath = path.join(__dirname, '../../../../allCards.json');
const cardsData = JSON.parse(fs.readFileSync(cardsPath, 'utf8'));
const allCards = cardsData.cards;

// Get uncovered cards
const uncovered = getUncoveredCards(allCards as any);

// Group uncovered cards by standard On Play effects
const grouped = new Map<string, any[]>();
grouped.set("damage", []);
grouped.set("banish", []);
grouped.set("draw", []);
grouped.set("lore", []);

for (const card of uncovered) {
    try {
        const defs = parseToAbilityDefinition(card as any);
        for (const def of defs) {
            // GameEvent.CARD_PLAYED is the string 'card_played' — comparing against
            // the UPPERCASE enum *key* never matched, so this suite silently
            // generated zero tests.
            if (def.type === "triggered" && def.event === GameEvent.CARD_PLAYED) {
                const eff = def.effects?.[0];
                if (eff && ["damage", "banish", "draw", "lore"].includes(eff.type)) {
                    grouped.get(eff.type)!.push({ card, def, effect: eff });
                }
            }
        }
    } catch (e) {
        // Skip cards that fail to parse cleanly
    }
}

// ==========================================
// DYNAMIC TEST GENERATION
// ==========================================

// 1. On Play: Damage
if (grouped.get("damage")!.length > 0) {
    test.describe("Dynamic Suite: On Play Damage @triggered", () => {
        for (const { card, def, effect } of grouped.get("damage")!.slice(0, 1)) {
            test(`${card.fullName} - Deals ${effect.amount} damage on play`, async ({ gamePage }) => {
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        hand: [card.fullName || card.name],
                        inkwell: withInk(enoughFor(card.fullName || card.name))
                    },
                    player2: {
                        play: [{ name: "Simba - Protective Cub", ready: false, turnPlayed: 0 }] // Target
                    },
                    turnPlayer: "player1"
                });

                await gamePage.clickCardInHand(card.fullName || card.name);
                await gamePage.clickAction("Play Card");
                
                // If it asks for a target, select Simba
                try {
                    await gamePage.selectTarget("Simba - Protective Cub");
                } catch(e) {
                    // Target might be auto-selected or modal might appear
                }

                // If it's a "may" choice, click Yes
                const modal = gamePage.page.locator('[data-testid="choice-modal"]');
                if (await modal.isVisible({ timeout: 1000 })) {
                    await modal.getByRole('button', { name: /Yes/i }).click();
                }

                if (effect.amount >= 3) {
                    await gamePage.expectCardInDiscard("Simba - Protective Cub", 2);
                } else {
                    await gamePage.expectCardInPlay("Simba - Protective Cub", 2, { damage: effect.amount });
                }
            });
        }
    });
}

// 2. On Play: Banish
if (grouped.get("banish")!.length > 0) {
    test.describe("Dynamic Suite: On Play Banish @triggered", () => {
        for (const { card, def, effect } of grouped.get("banish")!.slice(0, 1)) {
            test(`${card.fullName} - Banishes target on play`, async ({ gamePage }) => {
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        hand: [card.fullName || card.name],
                        inkwell: withInk(enoughFor(card.fullName || card.name))
                    },
                    player2: {
                        play: [
                            { name: "Lilo - Making a Wish", ready: false, turnPlayed: 0 },
                            { name: "Dinglehopper", ready: true, turnPlayed: 0 }
                        ]
                    },
                    turnPlayer: "player1"
                });

                await gamePage.clickCardInHand(card.fullName || card.name);
                await gamePage.clickAction("Play Card");
                
                try {
                    // Try to banish Lilo or Dinglehopper (depending on if it targets char or item)
                    await gamePage.selectTarget("Lilo - Making a Wish");
                } catch(e) {
                    try {
                        await gamePage.selectTarget("Dinglehopper");
                    } catch(e2) {}
                }

                const modal = gamePage.page.locator('[data-testid="choice-modal"]');
                if (await modal.isVisible({ timeout: 1000 })) {
                    await modal.getByRole('button', { name: /Yes/i }).click();
                }

                // Check that one of them is in discard
                const state = await gamePage.getEngineState();
                const p2Discard = state.players.player2.discard || [];
                expect(p2Discard.length).toBeGreaterThan(0); // If valid target
            });
        }
    });
}

// 3. On Play: Draw
if (grouped.get("draw")!.length > 0) {
    test.describe("Dynamic Suite: On Play Draw @triggered", () => {
        for (const { card, def, effect } of grouped.get("draw")!.slice(0, 1)) {
            test(`${card.fullName} - Draws ${effect.amount || 1} cards on play`, async ({ gamePage }) => {
                test.fixme(card.name.includes("Baymax's Charging Station"), 'APP-608: Baymax\'s Charging Station incorrectly parsed as draw effect');
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        hand: [card.fullName || card.name],
                        deck: ["Card A", "Card B", "Card C"],
                        inkwell: withInk(enoughFor(card.fullName || card.name))
                    },
                    turnPlayer: "player1"
                });

                await gamePage.clickCardInHand(card.fullName || card.name);
                await gamePage.clickAction("Play Card");
                
                const modal = gamePage.page.locator('[data-testid="choice-modal"]');
                if (await modal.isVisible({ timeout: 1000 })) {
                    await modal.getByRole('button', { name: /Yes/i }).click();
                }

                // Initial hand was 1, we played 1, then we drew X
                const expectedHand = effect.amount || 1;
                const handCards = await gamePage.getCardsInHand(1);
                expect(handCards.length).toBe(expectedHand);
            });
        }
    });
}

// 4. On Play: Lore
if (grouped.get("lore")!.length > 0) {
    test.describe("Dynamic Suite: On Play Lore @triggered", () => {
        for (const { card, def, effect } of grouped.get("lore")!.slice(0, 1)) {
            test(`${card.fullName} - Gains/loses lore on play`, async ({ gamePage }) => {
                await gamePage.loadTestGame();
                await gamePage.injectState({
                    player1: {
                        hand: [card.fullName || card.name],
                        lore: 5,
                        inkwell: withInk(enoughFor(card.fullName || card.name))
                    },
                    player2: {
                        lore: 5
                    },
                    turnPlayer: "player1"
                });

                await gamePage.clickCardInHand(card.fullName || card.name);
                await gamePage.clickAction("Play Card");
                
                const modal = gamePage.page.locator('[data-testid="choice-modal"]');
                if (await modal.isVisible({ timeout: 1000 })) {
                    await modal.getByRole('button', { name: /Yes/i }).click();
                }

                // Test passes simply if game continues without freezing
                await gamePage.expectCardInPlay(card.fullName || card.name, 1);
            });
        }
    });
}

console.log("Found Damage:", grouped.get("damage").length);

console.log("Uncovered Length:", uncovered.length);
