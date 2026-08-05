# Lorai E2E Test Suite

Welcome to the E2E testing framework for the Lorai game engine! We use Playwright to run end-to-end browser tests against a simulated UI connected to the core engine.

## Running Tests

We have specific scripts configured in `package.json` for E2E testing:

- `npm run test:e2e` - Run all E2E tests headlessly
- `npm run test:e2e:ui` - Run all E2E tests in the Playwright UI mode (great for debugging)
- `npm run test:e2e:debug` - Run tests headlessly but keep trace logs and videos for failures

**Tags:**
You can run specific groups of tests using grep tags:
- `npx playwright test --grep "@keyword"` - Keyword ability tests (e.g. Rush, Ward)
- `npx playwright test --grep "@triggered"` - Triggered ability tests (e.g. On Play, On Quest)
- `npx playwright test --grep "@smoke"` - Auto-generated smoke coverage tests for long-tail cards

## Authoring Guide

### 1. The `GamePage` Fixture

Every E2E test should use the `gamePage` fixture. It wraps common Playwright operations into Lorcana-specific concepts.

```typescript
import { test, expect } from '../fixtures/game-fixture';

test('My awesome test', async ({ gamePage }) => {
    // 1. Setup
    await gamePage.loadTestGame();
    await gamePage.injectState({ ... });

    // 2. Action
    await gamePage.clickCardInHand('Elsa - Snow Queen');
    await gamePage.clickAction('Play Card');
});
```

### 2. State Injection

Never play through 10 turns of setup. Use `injectState()` to instantly create the exact board state you need.

```typescript
import { withInk, enoughFor } from '../utils/scenarios';

await gamePage.injectState({
    player1: {
        hand: ['Hades - Lord of the Underworld'],
        // Dynamically calculate enough ink to play the card
        inkwell: withInk(enoughFor('Hades - Lord of the Underworld')),
        discard: ['Mickey Mouse - True Friend'],
        play: []
    },
    player2: {
        play: [{ name: 'Elsa - Spirit of Winter', ready: true }]
    },
    turnPlayer: 'player1'
});
```

### 3. Handling Modals & Targeting (Crucial!)

**Do not use manual `.click()` locators for the Choice Modal or Target Picker**. The UI often uses complex z-indexes and overlay transitions that will cause raw Playwright `.click()` commands to fail or timeout.

Always use the built-in `gamePage` helpers:

#### Target Pickers
Whenever an ability says "chosen character" or similar, the engine opens a Target Picker.
```typescript
// Good: Wait for the target picker and select the card
await gamePage.selectTarget("Mickey Mouse - Brave Little Tailor");

// Bad: Do not try to manually query the choice modal
// await gamePage.page.locator('[data-testid="choice-modal"]').getByRole('button').click();
```

#### "May" Abilities (Yes/No Dialogs)
If an ability says "you may...", the engine will ask for confirmation.
```typescript
const choiceModal = gamePage.page.locator('[data-testid="choice-modal"], [role="dialog"]').first();
await expect(choiceModal).toBeVisible();
await choiceModal.locator('button', { hasText: 'Yes' }).first().click();
```

*Note: If an ability is both optional AND requires a target (e.g., "you may deal 1 damage to chosen character"), the engine usually opens the **Target Picker first**, and then asks for Yes/No confirmation afterwards!*

### 4. Passing the Turn

Do not try to manually locate the "End Turn" button on the UI (it changes dynamically).
Use the debug UI button wrapper provided by the fixture:

```typescript
await gamePage.endTurn();
```

### 5. Debugging Failures

If your test fails, always check the `test-results` folder. Playwright automatically saves a screenshot and a video of the failure.

**Common Failure Modes:**
- **"play button is disabled (Need X More ◆)"**: You forgot to inject enough ready ink. Use `withInk(enoughFor(cardName))`.
- **"Test timeout of 30000ms exceeded" on a `.click()`**: You are likely trying to click a Yes/No button when a Target Picker is open, or vice-versa. Look at the screenshot to see which modal is actually active.
- **Card targeting fails**: Make sure the card name matches exactly, including punctuation (e.g. `Marshmallow - Persistent Guardian`).

---

### File Structure
- `src/tests/e2e/fixtures/` - Core Playwright page objects and fixtures (`GamePage`).
- `src/tests/e2e/utils/` - Helper scripts like `scenarios.ts` for `withInk` and `enoughFor`.
- `src/tests/e2e/keywords/` - Tests for static keywords (Rush, Ward, Bodyguard, etc).
- `src/tests/e2e/triggered-abilities/` - Tests for event-driven abilities (On Play, Start of Turn, etc).
