import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Tests for Phase 2: Board State Variations
 *
 * Data-driven test suite verifying specific ability types and their
 * effects on the board state.
 *
 * NOTE ON INTERACTION PATTERNS:
 * - Spell/character "chosen ..." targeting is done through the modal target picker
 *   via gamePage.selectTarget(name) — NOT by clicking the board card (which sits
 *   behind the modal overlay).
 * - Activated abilities are triggered by clicking the source card in play to open
 *   its action menu, then clicking the ability button. That button is labeled with
 *   the ability's EFFECT TEXT (e.g. "⟳ — Exert chosen opposing character."), not
 *   the flavor name, so we match on the effect text scoped to the dialog.
 * - The UI game log does NOT record damage/banish/heal (APP-002), so outcomes are
 *   asserted against engine state, not log messages.
 */

/** Trigger an activated ability by clicking its effect-text button in the action menu. */
async function useAbility(gamePage: any, sourceName: string, effectText: RegExp) {
    await gamePage.clickCardInPlay(sourceName);
    const dialog = gamePage.page.locator('[role="dialog"]').first();
    const abilityBtn = dialog.locator('button').filter({ hasText: effectText }).first();
    await expect(abilityBtn, `Ability button matching ${effectText} should appear`).toBeVisible();
    await abilityBtn.click();
}

interface VariationTestCase {
    name: string;
    card: string;
    setup: (gamePage: any) => Promise<void>;
    action: (gamePage: any) => Promise<void>;
    assertion: (gamePage: any) => Promise<void>;
}

const testCases: VariationTestCase[] = [
    {
        name: 'Banish Character (Dragon Fire)',
        card: 'Dragon Fire',
        setup: async (gamePage) => {
            // Dragon Fire is a cost-5 Action: "Banish chosen character."
            await gamePage.injectState({
                player1: {
                    hand: ['Dragon Fire'],
                    inkwell: Array(5).fill('Mickey Mouse - True Friend'),
                    deck: ['Mickey Mouse - True Friend']
                },
                player2: {
                    play: [{ name: 'Mickey Mouse - True Friend' }],
                    deck: ['Mickey Mouse - True Friend']
                }
            });
        },
        action: async (gamePage) => {
            await gamePage.playCardFromHand('Dragon Fire');
            await gamePage.selectTarget('Mickey Mouse - True Friend');
        },
        assertion: async (gamePage) => {
            // Banish is not logged (APP-002) — assert engine state instead.
            await gamePage.expectCardNotInPlay('Mickey Mouse - True Friend', 2);
            await gamePage.expectCardInDiscardState('Mickey Mouse - True Friend', 2);
        }
    },
    {
        name: 'Heal (Dinglehopper)',
        card: 'Dinglehopper',
        setup: async (gamePage) => {
            // Dinglehopper cost 1 item: "STRAIGHTEN HAIR ⟳ — Remove up to 1 damage from chosen character."
            await gamePage.injectState({
                player1: {
                    hand: ['Dinglehopper'],
                    inkwell: Array(2).fill('Mickey Mouse - True Friend'),
                    play: [{ name: 'Goofy - Musketeer', damage: 2, turnPlayed: 0 }], // Goofy has 2 damage
                    deck: ['Mickey Mouse - True Friend']
                },
                player2: { deck: ['Mickey Mouse - True Friend'] }
            });
        },
        action: async (gamePage) => {
            await gamePage.playCardFromHand('Dinglehopper');
            // Item ability (items have no summoning sickness): Exert -> Remove 1 damage.
            await useAbility(gamePage, 'Dinglehopper', /Remove up to 1 damage/i);
            await gamePage.selectTarget('Goofy - Musketeer');
        },
        assertion: async (gamePage) => {
            // Heal is not logged (APP-002) — verify damage dropped 2 -> 1 via state.
            const state = await gamePage.getEngineState();
            const goofy = (state.players.player1.play || []).find((c: any) =>
                (c.fullName || c.name || '').includes('Goofy - Musketeer'));
            expect(goofy, 'Goofy should still be in play').toBeTruthy();
            expect(goofy.damage, 'Goofy should have 1 damage after healing 1').toBe(1);
        }
    },
    {
        name: 'Exert (Elsa - Snow Queen)',
        card: 'Elsa - Snow Queen',
        setup: async (gamePage) => {
            // FREEZE ⟳ — Exert chosen opposing character. turnPlayed:0 clears summoning sickness.
            await gamePage.injectState({
                player1: {
                    play: [{ name: 'Elsa - Snow Queen', ready: true, turnPlayed: 0 }],
                    inkwell: Array(4).fill('Mickey Mouse - True Friend'),
                    deck: ['Mickey Mouse - True Friend']
                },
                player2: {
                    play: [{ name: 'Simba - Future King', ready: true, turnPlayed: 0 }],
                    deck: ['Mickey Mouse - True Friend']
                }
            });
        },
        action: async (gamePage) => {
            await useAbility(gamePage, 'Elsa - Snow Queen', /Exert chosen opposing character/i);
            await gamePage.selectTarget('Simba - Future King');
        },
        assertion: async (gamePage) => {
            const state = await gamePage.getEngineState();
            const simba = (state.players.player2.play || []).find((c: any) =>
                (c.fullName || c.name || '').includes('Simba - Future King'));
            expect(simba, 'Simba should still be in play').toBeTruthy();
            expect(simba.ready, 'Simba should be exerted (not ready)').toBe(false);
        }
    },
    {
        name: 'Ready (Shield of Virtue)',
        card: 'Shield of Virtue',
        setup: async (gamePage) => {
            // FIREPROOF ⟳, 3 ⬡ — Ready chosen character. Item has no summoning sickness.
            await gamePage.injectState({
                player1: {
                    play: [
                        { name: 'Shield of Virtue', ready: true, turnPlayed: 0 },
                        { name: 'Aladdin - Heroic Outlaw', exerted: true, turnPlayed: 0 } // Exerted target
                    ],
                    inkwell: Array(5).fill('Mickey Mouse - True Friend'), // needs 3 ink to use
                    deck: ['Mickey Mouse - True Friend']
                },
                player2: { deck: ['Mickey Mouse - True Friend'] }
            });
        },
        action: async (gamePage) => {
            await useAbility(gamePage, 'Shield of Virtue', /Ready chosen character/i);
            await gamePage.selectTarget('Aladdin - Heroic Outlaw');
        },
        assertion: async (gamePage) => {
            const state = await gamePage.getEngineState();
            const aladdin = (state.players.player1.play || []).find((c: any) =>
                (c.fullName || c.name || '').includes('Aladdin - Heroic Outlaw'));
            expect(aladdin, 'Aladdin should still be in play').toBeTruthy();
            expect(aladdin.ready, 'Aladdin should be readied').toBe(true);
        }
    },
    {
        name: 'Return to Hand (Genie - On the Job)',
        card: 'Genie - On the Job',
        setup: async (gamePage) => {
            // DISAPPEAR: "When you play this character, you may return chosen character to their player's hand."
            await gamePage.injectState({
                player1: {
                    hand: ['Genie - On the Job'],
                    inkwell: Array(6).fill('Mickey Mouse - True Friend'), // cost 6
                    deck: ['Mickey Mouse - True Friend']
                },
                player2: {
                    play: [{ name: 'Stitch - Rock Star' }],
                    deck: ['Mickey Mouse - True Friend']
                }
            });
        },
        action: async (gamePage) => {
            await gamePage.playCardFromHand('Genie - On the Job');
            // Genie presents the optional "Yes!/No, Skip" prompt FIRST, then the target picker.
            await gamePage.selectModalOption('Yes');
            await gamePage.selectTarget('Stitch - Rock Star');
        },
        assertion: async (gamePage) => {
            // Returned to owner's (player2) hand -> no longer in play.
            await gamePage.expectCardNotInPlay('Stitch - Rock Star', 2);
            const state = await gamePage.getEngineState();
            const inHand = (state.players.player2.hand || []).some((c: any) =>
                (c.fullName || c.name || '').includes('Stitch - Rock Star'));
            expect(inHand, 'Stitch - Rock Star should be returned to player 2 hand').toBe(true);
        }
    },
    {
        name: 'Lore Loss (Aladdin - Street Rat)',
        card: 'Aladdin - Street Rat',
        setup: async (gamePage) => {
            // IMPROVISE: "When you play this character, each opponent loses 1 lore." Cost 3.
            await gamePage.injectState({
                player1: {
                    hand: ['Aladdin - Street Rat'],
                    inkwell: Array(3).fill('Mickey Mouse - True Friend'),
                    deck: ['Mickey Mouse - True Friend']
                },
                player2: {
                    lore: 1, // Opponent has 1 lore
                    deck: ['Mickey Mouse - True Friend']
                }
            });
        },
        action: async (gamePage) => {
            await gamePage.playCardFromHand('Aladdin - Street Rat');
        },
        assertion: async (gamePage) => {
            await gamePage.expectLore(2, 0); // Opponent (P2) should have 0 lore
        }
    },
    {
        name: 'Inkwell/Ramp (One Jump Ahead)',
        card: 'One Jump Ahead',
        setup: async (gamePage) => {
            // One Jump Ahead cost 2: "Put the top card of your deck into your inkwell facedown and exerted."
            await gamePage.injectState({
                player1: {
                    hand: ['One Jump Ahead'],
                    inkwell: ['Mickey Mouse - True Friend', 'Mickey Mouse - True Friend'], // 2 ink
                    deck: ['Mickey Mouse - True Friend', 'Mickey Mouse - True Friend'] // Cards to jump
                },
                player2: { deck: ['Mickey Mouse - True Friend'] }
            });
        },
        action: async (gamePage) => {
            await gamePage.playCardFromHand('One Jump Ahead');
        },
        assertion: async (gamePage) => {
            // Inkwell should grow from 2 -> 3 (top of deck goes into inkwell).
            await expect.poll(async () => {
                const state = await gamePage.getEngineState();
                return state.players.player1.inkwell?.length ?? 0;
            }, { timeout: 8000 }).toBe(3);
        }
    }
];

test.describe('Board State Variations @triggered', () => {
    test.beforeEach(async ({ gamePage }) => {
        await gamePage.loadTestGame();
    });

    for (const testCase of testCases) {
        test(`should handle ${testCase.name}`, async ({ gamePage }) => {
            await testCase.setup(gamePage);
            await testCase.action(gamePage);
            await testCase.assertion(gamePage);
        });
    }
});
