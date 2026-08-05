import { test as base, expect, Page, Locator } from '@playwright/test';

/**
 * Game Page Object Model
 * 
 * Provides clean API for interacting with the game UI in E2E tests.
 * Mirrors patterns from engine TestHarness for consistency.
 */
export class GamePage {
    readonly page: Page;

    constructor(page: Page) {
        this.page = page;
        // Forward browser console to stdout. Errors and warnings are always
        // surfaced (they're signal); chatty `log`/`info`/`debug` output is
        // suppressed unless VERBOSE_E2E is set. This replaces a fragile
        // substring filter that only matched one of several noisy prefixes.
        const verbose = !!process.env.VERBOSE_E2E;
        page.on('console', msg => {
            const type = msg.type();
            if (type === 'error' || type === 'warning' || verbose) {
                console.log(`BROWSER: [${type}] ${msg.text()}`);
            }
        });
        // Surface uncaught page errors regardless of verbosity.
        page.on('pageerror', err => {
            console.log(`BROWSER: [pageerror] ${err.message}`);
        });
    }

    // ==================== NAVIGATION ====================

    /**
     * Load game with test mode and auto-mulligan
     */
    async loadTestGame() {
        await this.page.goto('/game?test=true&autoMulligan=true&debug=true');
        await this.waitForGameReady();
    }

    /**
     * Load game with specific starting hand
     */
    async loadWithStartingHand(cardNames: string[]) {
        const cardsParam = cardNames.join(',');
        await this.page.goto(`/game?test=true&autoMulligan=true&debug=true&startingHand=${encodeURIComponent(cardsParam)}`);
        await this.waitForGameReady();
    }

    /**
     * Wait for game to be fully loaded and ready
     */
    async waitForGameReady() {
        // Wait for the page to settle
        await this.page.waitForLoadState('networkidle', { timeout: 30000 });

        // Disable all CSS animations and transitions for stable testing
        await this.disableAnimations();

        // Give React time to hydrate and initialize game engine
        await this.page.waitForTimeout(2000);
        // Try to wait for lorcanaDebug - fallback if not available
        try {
            await this.page.waitForFunction(
                () => (window as any).lorcanaDebug !== undefined,
                { timeout: 10000, polling: 500 }
            );
        } catch {
            // Debug API may not be available - continue anyway
        }
    }

    /**
     * Disable all CSS animations and transitions for stable E2E testing.
     * This prevents timing issues with Playwright visibility detection.
     */
    async disableAnimations() {
        await this.page.addStyleTag({
            content: `
                *, *::before, *::after {
                    animation-duration: 0s !important;
                    animation-delay: 0s !important;
                    transition-duration: 0s !important;
                    transition-delay: 0s !important;
                }
            `
        });
    }

    // ==================== STATE INJECTION ====================

    /**
     * Inject a preset via the debug panel
     */
    async loadPreset(presetId: string) {
        await this.openDebugPanel();
        await this.page.click(`[data-preset-id="${presetId}"]`);
        await this.closeDebugPanel();
        await this.page.waitForTimeout(500); // Allow state to update
    }

    /**
     * Inject custom state via debug panel API
     */
    async injectState(config: GameStateConfig) {
        // Inject state via debug interface
        await this.page.evaluate((cfg) => {
            console.warn('[INJECT] injectState called inside page context');
            const debug = (window as any).lorcanaDebug;
            if (debug) {
                console.warn('[INJECT] Found lorcanaDebug, loading preset...');
                const success = debug.loadPreset({
                    id: 'injected',
                    name: 'Injected State',
                    description: 'Injected via E2E test',
                    category: 'general',
                    setup: cfg
                });
                console.warn(`[INJECT] loadPreset result: ${success}`);
                if (!success) throw new Error("Failed to load preset");
            } else {
                console.warn('[INJECT] lorcanaDebug NOT FOUND on window');
                throw new Error("Debug interface not found");
            }
        }, config);

        // Wait until the engine actually reflects the injected board, instead of
        // a fixed sleep. We poll the serialized state for the expected player1
        // hand/play sizes (the zones tests most commonly assert on). Falls back
        // gracefully if the debug API or state shape is unavailable.
        const expected = {
            hand: config.player1?.hand?.length ?? null,
            play: config.player1?.play?.length ?? null,
        };
        if (expected.hand !== null || expected.play !== null) {
            try {
                await this.page.waitForFunction((exp) => {
                    const dbg = (window as any).lorcanaDebug;
                    if (!dbg?.getState) return false;
                    let state: any;
                    try { state = JSON.parse(dbg.getState()); } catch { return false; }
                    const p1 = state?.players?.player1;
                    if (!p1) return false;
                    if (exp.hand !== null && (p1.hand?.length ?? 0) !== exp.hand) return false;
                    if (exp.play !== null && (p1.play?.length ?? 0) !== exp.play) return false;
                    return true;
                }, expected, { timeout: 8000, polling: 100 });
            } catch {
                // Fall through — assertions in the test will surface a real failure
                // with better context than a timeout here.
            }
        }
        // No fixed sleep needed: once the engine reflects the injected state,
        // Playwright's locator actions/assertions auto-wait for the DOM to render.
    }

    /**
     * Add a card to player's hand via debug panel
     */
    async addCardToHand(cardName: string, player: 1 | 2 = 1) {
        await this.page.evaluate(({ name, p }) => {
            const debug = (window as any).lorcanaDebug;
            const playerId = p === 1 ? debug?.player1Id : debug?.player2Id;
            debug?.addToHand(playerId, name);
        }, { name: cardName, p: player });
    }

    /**
     * Add a card to play area via debug panel
     */
    async addCardToPlay(
        cardName: string,
        player: 1 | 2 = 1,
        ready: boolean = true,
        bypassSummoningSickness: boolean = false,
        extra: { damage?: number; turnPlayed?: number } = {}
    ) {
        await this.page.evaluate(({ name, p, r, bypass, ex }) => {
            const debug = (window as any).lorcanaDebug;
            const playerId = p === 1 ? debug?.player1Id : debug?.player2Id;
            // StateManipulator.addToPlay accepts { ready, damage, turnPlayed }.
            const options: any = { ready: r, ...ex };
            if (bypass && options.turnPlayed === undefined) {
                // turnPlayed=0 clears summoning sickness so the card can act immediately.
                options.turnPlayed = 0;
            }
            debug?.addToPlay(playerId, name, options);
        }, { name: cardName, p: player, r: ready, bypass: bypassSummoningSickness, ex: extra });
    }

    /**
     * Set player's lore
     */
    async setLore(player: 1 | 2, amount: number) {
        await this.page.evaluate(({ p, lore }) => {
            const debug = (window as any).lorcanaDebug;
            const playerId = p === 1 ? debug?.player1Id : debug?.player2Id;
            debug?.setLore(playerId, lore);
        }, { p: player, lore: amount });
    }

    // ==================== DEBUG PANEL ====================

    async openDebugPanel() {
        const debugButton = this.page.locator('button:has-text("🔧")');
        if (await debugButton.isVisible()) {
            await debugButton.click();
        }
    }

    async closeDebugPanel() {
        const closeButton = this.page.locator('[data-testid="debug-panel-close"]');
        if (await closeButton.isVisible()) {
            await closeButton.click();
        }
    }

    // ==================== CARD INTERACTIONS ====================

    /**
     * Click a card in hand by name (partial match)
     */
    /**
     * Click a card in hand by name (partial match)
     */
    async clickCardInHand(cardName: string) {
        // Scope to player hand to avoid clicking matching cards in play
        const hand = this.page.locator('[data-testid="player-hand"]');
        const card = hand.locator(`[data-card-name*="${cardName}"], [title*="${cardName}"], img[alt*="${cardName}"]`).first();
        try {
            await card.click({ timeout: 5000 });
        } catch (e) {
            console.log(`Failed to click card in hand "${cardName}".`);
            // Try to find what's covering it
            const overlays = this.page.locator('.fixed.inset-0');
            const count = await overlays.count();
            console.log(`Found ${count} overlays potentially blocking.`);
            for (let i = 0; i < count; i++) {
                if (await overlays.nth(i).isVisible()) {
                    console.log(`Overlay ${i} HTML:`, await overlays.nth(i).innerHTML());
                    console.log(`Overlay ${i} Class:`, await overlays.nth(i).getAttribute('class'));
                    console.log(`Overlay ${i} Z-Index:`, await overlays.nth(i).evaluate(el => window.getComputedStyle(el).zIndex));
                }
            }
            throw e;
        }
    }

    /**
     * Click a card in play area by name
     */
    async clickCardInPlay(cardName: string) {
        // Use broader selector since data-testid may not exist
        const card = this.page.locator(`[data-card-name*="${cardName}"], [title*="${cardName}"], img[alt*="${cardName}"]`).first();
        await card.click();
    }

    /**
     * Play a card from hand via the UI
     */
    async playCardFromHand(cardName: string) {
        await this.clickCardInHand(cardName);

        // Clicking a card opens its detail dialog (role="dialog") containing the
        // action buttons. Scope to that dialog so we don't accidentally match the
        // inline board "▶ PLAY" affordance, which can be covered by the dialog
        // overlay and cause a 30s click timeout.
        const dialog = this.page.locator('[role="dialog"]').filter({ hasText: cardName }).first();

        // When the player can't afford the card, the play button is disabled and
        // reads "Need N More ◆" instead of "Play Card". Detect that explicitly and
        // fail fast with a clear message rather than timing out on a label that
        // will never appear (usually a test injecting too little ink for the
        // card's real cost).
        const insufficient = dialog.locator('button').filter({ hasText: /Need\s+\d+\s+More/i }).first();
        if (await insufficient.isVisible().catch(() => false)) {
            const label = (await insufficient.textContent().catch(() => ''))?.trim();
            throw new Error(
                `Cannot play "${cardName}": play button is disabled ("${label}"). ` +
                `The injected board likely has insufficient ink for this card's cost. ` +
                `Verify the card's real cost and inject enough ready ink.`
            );
        }

        // The affordable play button reads "Play Card (N◆)".
        const playBtn = dialog.locator('button').filter({ hasText: /Play Card/i }).first();
        await expect(playBtn, `Play button for "${cardName}" should appear in the action menu`).toBeVisible();
        await expect(playBtn, `Play button for "${cardName}" should be enabled`).toBeEnabled();
        await playBtn.click();
    }

    /**
     * Click an action button in the card action menu
     */
    async clickAction(actionName: string) {
        const menuButton = this.page.locator(`[data-testid="card-action-menu"] button:has-text("${actionName}")`).first();
        try {
            await menuButton.click({ force: true });
        } catch (e) {
            console.log(`Failed to click action "${actionName}".`);
            // Try to find what's covering it
            // standard check handled by playwright error, but let's be explicit
            const overlays = this.page.locator('.fixed.inset-0');
            const count = await overlays.count();
            console.log(`Found ${count} overlays potentially blocking.`);
            for (let i = 0; i < count; i++) {
                console.log(`Overlay ${i} HTML:`, await overlays.nth(i).innerHTML());
                console.log(`Overlay ${i} Class:`, await overlays.nth(i).getAttribute('class'));
            }
            throw e;
        }
    }

    /**
     * End the current turn
     */
    async endTurn() {
        // Try multiple possible button texts
        const endTurnButton = this.page.locator('button:has-text("Pass"), button:has-text("End Turn"), button:has-text("End")').first();
        await endTurnButton.click();
        // Wait for turn to change
        await this.page.waitForTimeout(1000);
    }

    // ==================== MODAL INTERACTIONS ====================

    /**
     * Wait for and interact with choice modal
     */
    async expectModal(modalType?: string) {
        // Priority: Choice Modal (most common for game flow)
        // We use first() to avoid strict mode errors if multiple dialogs overlap (e.g. action menu closing)
        const choiceModal = this.page.locator('[data-testid="choice-modal"]');
        try {
            await expect(choiceModal).toBeVisible({ timeout: 5000 });
            return choiceModal;
        } catch (e) {
            // Fallback: Generic Dialog or Action Menu if that was the intent
            const genericModal = this.page.locator('[role="dialog"]').first();
            try {
                await expect(genericModal).toBeVisible({ timeout: 2000 });
                return genericModal;
            } catch (e2) {
                // Debug: Print what we found
                console.log('Modal not found. Searching for any fixed overlay...');
                const overlays = this.page.locator('.fixed.inset-0');
                const count = await overlays.count();
                console.log(`Found ${count} overlays.`);
                if (count > 0) {
                    console.log('Overlay HTML:', await overlays.first().innerHTML());
                } else {
                    console.log('No overlays found.');
                }
                throw e; // Throw original error
            }
        }
    }

    /**
     * Select an option in a choice modal
     */
    async selectModalOption(optionText: string) {
        // pattern for regex matching
        const pattern = new RegExp(optionText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

        // Priority 1: Standard Button / Accessible Role
        try {
            const btn = this.page.getByRole('button', { name: pattern }).first();
            // Wait briefly to see if it appears
            await btn.waitFor({ state: 'visible', timeout: 2000 });
            await btn.click();
            return;
        } catch (e) {
            // Ignore, try next
        }

        // Priority 2: CardSelectionChoice custom option (manual iteration)
        // This bypasses issues with hasText and sr-only visibility
        try {
            const options = this.page.locator('[data-testid="choice-option"]');
            const count = await options.count();

            for (let i = 0; i < count; i++) {
                const opt = options.nth(i);
                const label = await opt.getAttribute('aria-label');
                const text = await opt.textContent();

                if ((label && pattern.test(label)) || (text && pattern.test(text))) {
                    await opt.click();
                    return;
                }
            }
        } catch (e) {
            // Ignore
        }

        // Priority 3: Locator fallback (button tag or role="button")
        await this.page.locator('button, [role="button"]').filter({ hasText: pattern }).first().click({ timeout: 5000 });
    }

    /**
     * Confirm a modal (click OK/Confirm/Yes)
     */
    async confirmModal() {
        // Use filter with regex for flexibility
        const confirmBtn = this.page.locator('button').filter({ hasText: /Confirm|OK|Yes|Select/i }).first();
        try {
            await confirmBtn.click();
        } catch (e) {
            // If generalized confirm fails, specific button might exist?
            // Usually this is fine.
            throw e;
        }
    }

    /**
     * Cancel a modal
     */
    async cancelModal() {
        const cancelBtn = this.page.getByRole('button', { name: /Cancel|No|Decline/i }).first();
        await cancelBtn.click();
    }

    /**
     * Select a target in the modal target picker, then confirm.
     *
     * Targeting effects (e.g. "Deal 3 damage to chosen character") render a modal
     * with the valid targets as buttons and an explicit confirm button ("Select a
     * target" / "Confirm"). This is the correct way to pick a target — do NOT use
     * clickCardInPlay(), which clicks the board card behind the modal overlay and
     * times out.
     */
    async selectTarget(cardName: string, opts: { confirm?: boolean } = {}) {
        const { confirm = true } = opts;
        const modal = this.page.locator('[data-testid="choice-modal"], [role="dialog"]').first();
        const pattern = new RegExp(cardName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

        const option = modal.getByRole('button', { name: pattern }).first();
        await expect(option, `Target "${cardName}" should be selectable in the picker`)
            .toBeVisible({ timeout: 5000 });
        await option.click();

        if (confirm) {
            // Some pickers require an explicit confirm; others resolve on click.
            const confirmBtn = modal.locator('button')
                .filter({ hasText: /Confirm|Select a target|Select target|Done|OK\b/i }).first();
            if (await confirmBtn.isVisible().catch(() => false)
                && await confirmBtn.isEnabled().catch(() => false)) {
                await confirmBtn.click();
            }
        }
    }

    /**
     * True when the named action is not available on the open action menu.
     *
     * "Not available" covers both shapes the UI uses: the button is absent, or it is
     * present but disabled / rendered as an explanatory blocker. Reckless, for example,
     * renders "🚫 Reckless - Cannot Quest" — which still CONTAINS the word "Quest", so
     * a naive name match would wrongly conclude questing is offered.
     */
    async expectActionMissing(actionName: string): Promise<boolean> {
        const pattern = new RegExp(actionName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        const candidates = this.page.getByRole('button', { name: pattern });
        const count = await candidates.count();

        for (let i = 0; i < count; i++) {
            const btn = candidates.nth(i);
            if (!(await btn.isVisible().catch(() => false))) continue;
            if (await btn.isDisabled().catch(() => false)) continue;
            const label = (await btn.textContent().catch(() => '')) || '';
            // A blocker chip explains why the action can't be taken; it isn't the action.
            if (/🚫|can'?t|cannot|unavailable/i.test(label)) continue;
            return false; // a genuinely usable action button exists
        }
        return true;
    }

    /**
     * Pick a defender in the challenge overlay.
     *
     * After clicking "Challenge", the UI shows a "Challenge with <attacker>…" panel
     * listing each legal defender as a button labelled with the card name. There is
     * NO `challenge-target-<name>` test id — several specs invented one and failed
     * against a working app. Use this helper instead of hand-rolling a locator.
     */
    async selectChallengeTarget(cardName: string) {
        const pattern = new RegExp(cardName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        const target = this.page.getByRole('button', { name: pattern }).first();
        await expect(target, `"${cardName}" should be offered as a challenge target`)
            .toBeVisible({ timeout: 5000 });
        await target.click();
    }

    /**
     * Assert a card is NOT offered as a legal challenge defender (e.g. Evasive
     * blocking a non-Evasive attacker).
     */
    async expectNotChallengeable(cardName: string) {
        const pattern = new RegExp(cardName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        await expect(this.page.getByRole('button', { name: pattern }),
            `"${cardName}" should NOT be a legal challenge target`).toHaveCount(0);
    }

    /**
     * Assert that a card is NOT offered as a selectable target in the current
     * picker (e.g. verifying type restrictions — a character shouldn't appear when
     * only items are valid).
     */
    async expectNotTargetable(cardName: string) {
        const modal = this.page.locator('[data-testid="choice-modal"], [role="dialog"]').first();
        const pattern = new RegExp(cardName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        await expect(modal.getByRole('button', { name: pattern }),
            `"${cardName}" should NOT be a selectable target`).toHaveCount(0);
    }

    // ==================== ASSERTIONS ====================

    /**
     * Read the engine's serialized state (source of truth). Useful for asserting
     * outcomes the UI game log doesn't surface (e.g. damage/banish — see APP-002).
     */
    async getEngineState(): Promise<any> {
        return await this.page.evaluate(() => {
            const dbg = (window as any).lorcanaDebug;
            return JSON.parse(dbg.getState());
        });
    }

    private cardMatches(c: any, cardName: string): boolean {
        const n = (c.fullName || c.name || '').toLowerCase();
        return n.includes(cardName.toLowerCase());
    }

    /**
     * Poll the engine state until `predicate` holds, or time out.
     *
     * State assertions used to read the state exactly once, so any effect that
     * resolves asynchronously — challenges in particular, which play a ~1.8s
     * animation — failed unless the spec happened to sleep long enough first.
     * That produced flaky "should NOT be in play" failures that were timing
     * artifacts, not real bugs. Polling removes the guesswork: a correct outcome
     * passes as soon as it lands, and a genuinely wrong one still fails.
     */
    private async waitForState(
        predicate: (state: any) => boolean,
        message: string,
        timeout = 8000
    ): Promise<void> {
        const deadline = Date.now() + timeout;
        let last: any;
        while (Date.now() < deadline) {
            last = await this.getEngineState();
            if (predicate(last)) return;
            await this.page.waitForTimeout(150);
        }
        expect(predicate(last), `${message} (still false after ${timeout}ms)`).toBe(true);
    }

    private zone(state: any, player: 1 | 2, zone: 'play' | 'discard' | 'hand'): any[] {
        const pid = player === 1 ? 'player1' : 'player2';
        return state.players?.[pid]?.[zone] || [];
    }

    /** Assert a card IS in the given player's play area (engine state). */
    async expectCardInPlayState(cardName: string, player: 1 | 2 = 1) {
        await this.waitForState(
            s => this.zone(s, player, 'play').some((c: any) => this.cardMatches(c, cardName)),
            `"${cardName}" should be in player ${player}'s play`
        );
    }

    /** Assert a card is NOT in the given player's play area (e.g. banished). */
    async expectCardNotInPlay(cardName: string, player: 1 | 2 = 1) {
        await this.waitForState(
            s => !this.zone(s, player, 'play').some((c: any) => this.cardMatches(c, cardName)),
            `"${cardName}" should NOT be in player ${player}'s play`
        );
    }

    /** Assert a card is in the given player's discard pile (engine state). */
    async expectCardInDiscardState(cardName: string, player: 1 | 2 = 1) {
        await this.waitForState(
            s => this.zone(s, player, 'discard').some((c: any) => this.cardMatches(c, cardName)),
            `"${cardName}" should be in player ${player}'s discard`
        );
    }

    /**
     * Assert player's lore amount
     */
    async expectLore(player: 1 | 2, amount: number) {
        const loreSelector = player === 1 ? '[data-testid="player-lore"]' : '[data-testid="opponent-lore"]';
        const loreDisplay = this.page.locator(loreSelector);
        await expect(loreDisplay).toContainText(String(amount));
    }

    /**
     * Assert card is in play area
     */
    async expectCardInPlay(cardName: string, player: 1 | 2 = 1) {
        // Broad search for the card
        const escapedCardName = cardName.replace(/"/g, '\\"');
        // Substring match: specs address cards by short name ('Sergeant Tibbs') while the DOM
        // carries the fullName ('Sergeant Tibbs - Courageous Cat'). Exact match breaks them.
        const cards = this.page.locator(`[data-card-name*="${escapedCardName}"], [title*="${escapedCardName}"], img[alt*="${escapedCardName}"]`);
        const count = await cards.count();
        let found = false;

        for (let i = 0; i < count; i++) {
            if (await cards.nth(i).isVisible()) {
                found = true;
                break;
            }
        }
        expect(found, `Card "${cardName}" should be visible in play`).toBe(true);

        // If checking player 1, ensure it's NOT in hand (since playing moves it)
        // Note: Hand usually hides cards or removes them. We just want to ensure we found a visible one (above).
        // If we want to strictly check it's NOT in hand, we need a reliable hand selector.
        // Given we don't have one, the visibility check above is the best proxy.
    }

    /**
     * Assert card is in hand
     */
    async expectCardInHand(cardName: string) {
        const hand = this.page.locator('[data-testid="player-hand"]');
        const escapedCardName = cardName.replace(/"/g, '\\"');
        // Substring match — see expectCardInPlay. Specs address cards by short name.
        const card = hand.locator(`[data-card-name*="${escapedCardName}"]`).first();
        await expect(card).toBeVisible();
    }

    /**
     * Assert card count in hand
     */
    async expectHandSize(size: number) {
        const hand = this.page.locator('[data-testid="player-hand"]');
        const cards = hand.locator('[data-card-name]');
        await expect(cards).toHaveCount(size);
    }

    /**
     * Assert game log contains message (searches page body)
     */
    async expectLogMessage(message: string | RegExp) {
        // Ensure log is open
        const logHeader = this.page.locator('h3:has-text("Game Log")');
        if (!(await logHeader.isVisible())) {
            const toggleBtn = this.page.locator('button[title="Open Game Log"]');
            if (await toggleBtn.isVisible()) {
                await toggleBtn.click();
                await expect(logHeader).toBeVisible();
            }
        }

        // Search the entire page (now including the open modal)
        await expect(this.page.locator('body')).toContainText(message, { timeout: 5000 });
    }
    /**
     * Click "Sing with Character" in the action menu
     */
    async clickSingOption() {
        const singBtn = this.page.locator('button')
            .filter({ hasText: /Sing with/i })
            .first();
        await expect(singBtn).toBeVisible();
        await singBtn.click();
    }

    /**
     * Assert card is in discard pile
     */
    async expectCardInDiscard(cardName: string, player: 1 | 2 = 1) {
        // We might not see the discard pile contents directly unless we open it.
        // But usually "Graveyard" or "Discard" count is visible.
        // If we want to verify specific card, we should check if the discard modal can be opened or if the card is logged.
        // For now, let's assume valid implementation requires opening the discard pile if not visible,
        // OR just check the log if that's sufficient. 
        // BUT strict E2E usually wants to see the UI state.
        // Let's check if there's a discard pile element we can interact with.

        // Actually, let's just check the integration/model or log for now if UI is complex.
        // But wait, the test calls it, so I should implement it safely.

        // Simplified approach: Open discard pile if possible, or check log.
        // Let's assume we can click the discard pile to see contents.
        const discardBtn = this.page.locator(player === 1 ? '[data-testid="player-discard"]' : '[data-testid="opponent-discard"]');
        await expect(discardBtn).toBeVisible();
        await discardBtn.click();

        const modal = this.page.locator('[data-testid="discard-modal"], [role="dialog"]');
        await expect(modal).toBeVisible();
        const cardImg = modal.locator(`img[alt*="${cardName}"]`).first();
        await expect(cardImg).toBeVisible();

        // Close it
        await this.page.keyboard.press('Escape');
    }

    async expectCardNotInDiscard(cardName: string, player: 1 | 2 = 1) {
        const discardBtn = this.page.locator(player === 1 ? '[data-testid="player-discard"]' : '[data-testid="opponent-discard"]');
        
        // If discard is completely empty, it won't have the card
        if (await discardBtn.textContent() === 'Empty') {
            return;
        }

        await expect(discardBtn).toBeVisible();
        await discardBtn.click();

        const modal = this.page.locator('[data-testid="discard-modal"], [role="dialog"]');
        await expect(modal).toBeVisible();
        const cardImg = modal.locator(`img[alt*="${cardName}"]`).first();
        await expect(cardImg).not.toBeVisible();

        // Close it
        await this.page.keyboard.press('Escape');
    }

}

// ==================== STATE CONFIG TYPE ====================

export interface GameStateConfig {
    player1?: PlayerConfig;
    player2?: PlayerConfig;
    turnPlayer?: 'player1' | 'player2';
}

export interface PlayerConfig {
    hand?: string[];
    play?: (string | { name: string; ready?: boolean; exerted?: boolean; damage?: number; turnPlayed?: number })[];
    inkwell?: string[];
    deck?: string[];
    discard?: string[];
    lore?: number;
}

// ==================== FIXTURE ====================

type GameFixtures = {
    gamePage: GamePage;
};

/**
 * Extended test fixture with GamePage
 */
export const test = base.extend<GameFixtures>({
    gamePage: async ({ page }, use) => {
        const gamePage = new GamePage(page);
        await use(gamePage);
    },
});

export { expect };
