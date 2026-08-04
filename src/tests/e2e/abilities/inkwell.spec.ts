import { test, expect } from '../fixtures/game-fixture';

test.describe('Ability: Inkwell Interaction', () => {
    test.beforeEach(async ({ gamePage }) => {
        await gamePage.loadTestGame();
    });

    test('should allow putting a card into inkwell via Fishbone Quill', async ({ gamePage }) => {

        // Fishbone Quill: Item, cost 3 (verified in allCards.json).
        // GO AHEAD AND SIGN: "⟳ — Put any card from your hand into your inkwell facedown."
        const cardName = 'Fishbone Quill';
        const cardToInk = 'Mickey Mouse - Detective';
        const cardToKeep = 'Donald Duck - Boisterous Fowl';

        await gamePage.injectState({
            player1: {
                // Already in play, so its cost is irrelevant; the ability costs only an exert.
                play: [{ name: cardName, ready: true, turnPlayed: 0 }],
                hand: [cardToInk, cardToKeep],
                inkwell: [],
                deck: ['Mickey Mouse - True Friend'],
                lore: 0
            },
            player2: {
                hand: [],
                deck: ['Mickey Mouse - True Friend'],
                lore: 0
            },
            turnPlayer: 'player1'
        });

        await gamePage.expectCardInPlay(cardName);
        await gamePage.expectHandSize(2);

        // Activated item ability: click the card in play to open its action menu.
        await gamePage.clickCardInPlay(cardName);
        const actionMenu = gamePage.page.locator('[role="dialog"]').first();
        await expect(actionMenu).toBeVisible();

        // The action-menu button is labelled with the ability's *effect text*
        // ("Ability" + the reminder text), not the ability name GO AHEAD AND SIGN.
        const abilityBtn = actionMenu.locator('button')
            .filter({ hasText: /Put any card from your hand into your inkwell/i }).first();
        await expect(abilityBtn).toBeVisible();
        await abilityBtn.click();

        // The ability opens a "choose a card from hand" picker.
        const modal = gamePage.page.locator('[data-testid="choice-modal"]');
        await expect(modal).toBeVisible();
        await expect(modal).toContainText(/Choose a card to put into your inkwell/i);

        await gamePage.selectTarget(cardToInk);

        // Outcome in engine state: the chosen card moved hand -> inkwell, the other
        // stayed in hand, and the Quill exerted to pay the cost.
        const state = await gamePage.getEngineState();
        const p1 = state.players.player1;

        expect(p1.inkwell.map((c: any) => c.fullName || c.name)).toEqual([cardToInk]);
        expect(p1.hand.map((c: any) => c.fullName || c.name)).toEqual([cardToKeep]);

        const quill = p1.play.find((c: any) => (c.fullName || c.name) === cardName);
        expect(quill, 'Fishbone Quill should still be in play').toBeTruthy();
        expect(quill.ready, 'Fishbone Quill should be exerted after using its ability').toBe(false);
    });
});
