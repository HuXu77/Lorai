import { test, expect } from '../fixtures/game-fixture';

/**
 * E2E Test: Core Flow - Ink Card
 *
 * Tests the basic action of adding a card to inkwell.
 * This is the foundation action that enables all other plays.
 *
 * ⚠️ This spec previously used two broad locators — `.card, [class*="card"]` for the card and
 * `button:has-text("Ink")` for the action — and wrapped every step in `if (isVisible)`. That
 * made it fail against an unrelated disabled button while ALSO being unable to fail if the
 * button vanished entirely: with nothing visible, the ifs were skipped and the test passed
 * having asserted nothing. Both problems are fixed below — the locators are scoped by
 * test id, and the assertions are unconditional.
 */
test.describe('Core Flow: Ink Card', () => {

    test('should ink a card from hand', async ({ gamePage }) => {
        await gamePage.loadTestGame();

        // Pick a real inkable card from hand rather than whatever matches a class substring.
        const inkable = await gamePage.page.evaluate(() => {
            const debug = (window as any).lorcanaDebug;
            const state = JSON.parse(debug?.getState() || '{}');
            const hand = state.players?.player1?.hand ?? [];
            const card = hand.find((c: any) => c.inkwell === true) ?? hand[0];
            return {
                name: card?.fullName ?? card?.name ?? null,
                handSize: hand.length,
                inkwellSize: (state.players?.player1?.inkwell ?? []).length,
            };
        });

        expect(inkable.name, 'expected at least one card in hand to ink').toBeTruthy();

        await gamePage.clickCardInHand(inkable.name!);

        // Scope to the action menu. A bare `button:has-text("Ink")` also matches other
        // controls whose subtree contains the word.
        const menu = gamePage.page.locator('[data-testid="card-action-menu"]');
        await expect(menu).toBeVisible();

        const inkButton = menu.getByRole('button', { name: /Ink This Card/i });
        await expect(inkButton, 'the Ink action should be offered for an inkable card').toBeEnabled();
        await inkButton.click();

        // Assert the state actually moved. The old spec only matched /ink/i against the log,
        // which the word "Inkable" alone could satisfy.
        await expect
            .poll(async () => gamePage.page.evaluate(() => {
                const debug = (window as any).lorcanaDebug;
                const state = JSON.parse(debug?.getState() || '{}');
                return (state.players?.player1?.inkwell ?? []).length;
            }), { timeout: 10_000, message: 'card should have moved into the inkwell' })
            .toBe(inkable.inkwellSize + 1);

        const handSize = await gamePage.page.evaluate(() => {
            const debug = (window as any).lorcanaDebug;
            const state = JSON.parse(debug?.getState() || '{}');
            return (state.players?.player1?.hand ?? []).length;
        });
        expect(handSize, 'the inked card should have left the hand').toBe(inkable.handSize - 1);
    });

});
