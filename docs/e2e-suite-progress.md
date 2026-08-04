# E2E Test Suite Buildout — Progress & Handoff

**Purpose:** single source of truth for this effort. Designed so a fresh AI (or human) can pick
up cold, mid-stream, without re-deriving context. **Update this file at the end of every task.**

- **Branch:** `test/e2e-suite-buildout`
- **Goal:** prove every ability in the game works, at every layer (engine / turn-manager / UI),
  with tests as the evidence. Target: ~99% verified, provable via a green suite + coverage report.
- **Last updated:** 2026-08-03 (after batch-1 spec repair)

---

## How to work on this (READ FIRST)

1. **One task at a time.** Take the top unchecked item in "Task queue" below. Finish it, verify
   it, tick the box, append a line to the "Progress log", then commit.
2. **Never fix game code and tests in the same task.** If a test fails because the *game* is
   wrong, mark the test `test.fixme(true, 'APP-xxx: …')`, log the bug in
   [`e2e-bug-log.md`](e2e-bug-log.md), and keep moving. Game fixes are their own tasks.
3. **Verify before ticking.** A task is done only when its command below runs green
   (or the failures are `test.fixme`-tracked with a logged bug).
4. **Commit per task** with a message naming the task.

### Essential context
- **Test layers:** vitest (`*.test.ts`, engine/unit, ~4,763 tests) and Playwright
  (`src/tests/e2e/**/*.spec.ts`, UI). Playwright is scoped to `src/tests/e2e` ONLY — never put a
  vitest file there, and never name a vitest file `.spec.ts`.
- **Page Object:** `src/tests/e2e/fixtures/game-fixture.ts` (`GamePage`). Read it before writing
  any spec. Board state is injected via `window.lorcanaDebug` (`src/devtools/StateManipulator.ts`).
- **Reference spec (copy this style):** `src/tests/e2e/ability-prompts/single-target.spec.ts`.
- **Card data is the source of truth:** `allCards.json` (match on `fullName`). **Test comments
  about costs are frequently WRONG** — always verify.

### Key helpers (already implemented — don't reinvent)
`injectState(...)` · `playCardFromHand(name)` (fails fast on insufficient ink) ·
`selectTarget(name)` (**the** way to pick targets — never `clickCardInPlay` for targeting) ·
`expectNotTargetable(name)` · `selectModalOption` / `confirmModal` / `cancelModal` ·
`getEngineState()` · `expectCardInPlayState` / `expectCardNotInPlay` / `expectCardInDiscardState` ·
`expectHandSize` / `expectLore`.

### Debugging a failing spec
```bash
npx playwright test <file>:<line> --reporter=line --workers=1
```
Then read `test-results/<dir>/error-context.md` — a YAML accessibility snapshot of the page at
failure. It shows exactly what was on screen. Drive *that*, don't guess.
Use `VERBOSE_E2E=1` to see all browser console output.

### The 4 repair patterns (cover ~90% of failures)
1. **Targeting:** `clickCardInPlay(target)` → `selectTarget(target)`.
2. **Insufficient ink:** `playCardFromHand` throws "Need N More" → look up real cost in
   `allCards.json`, inject enough `'Mickey Mouse - True Friend'` filler ink.
3. **Strict-mode locator violation:** scope `getByText` to
   `page.locator('[data-testid="choice-modal"]')`.
4. **Prefer engine-state assertions over log text.** Effect outcomes now DO appear in the game
   log (APP-002 fixed — e.g. `Bot: Damage (Mickey Mouse took 3 damage)`), so `expectLogMessage`
   is usable again. But state helpers (`expectCardNotInPlay`, `expectCardInDiscardState`,
   `getEngineState`) remain more precise and less brittle than matching log wording.

---

## Current state

| Metric | Value |
|---|---|
| Playwright suite | **483 passing / 0 failing / 0 `test.fixme` / 9 skipped** |
| vitest suite | 4,765 passing (green) |
| Open game bugs | **0** |
| Fixed game bugs | **11** (APP-001, 001b, 002, 003, 004, 005, 401, 402, 501, 502) |
| Withdrawn (false positive) | 1 (APP-201) |

**Section A is complete and the Playwright suite is green with no `test.fixme` markers.**
Card *reference* coverage is 69.8% (see [`coverage-matrix.md`](coverage-matrix.md)) — that is the
remaining gap toward "99% proven", and it is now an additive job (write tests for uncovered
cards) rather than a debugging one.

Baseline was 446 passed / 37 failed. See [`e2e-baseline.md`](e2e-baseline.md) for the original
snapshot and [`e2e-bug-log.md`](e2e-bug-log.md) for all bugs.

---

## Task queue

### A. Finish batch-1 spec repair (12 failing tests, 9 files)
Apply the 4 repair patterns. Each is independent — do one file per task.

- [x] `ability-prompts/conditional-prompts.spec.ts` (2) — **DONE** (agent). Wrong cost + board-click
      targeting; now proves the condition gate with `expectNotTargetable`.
- [x] `ability-prompts/cascading-choices.spec.ts` (2) — **DONE** (agent). Card was drying; action
      button reads the effect text, not the ability name.
- [x] `ability-prompts/modal-choices.spec.ts` (2) — **DONE.** Was blocked by APP-401 + APP-402;
      both fixed, `test.fixme`s removed, 2/2 passing.
- [x] `mechanics/shift.spec.ts` + `cards/complex/stitch-rock-star.spec.ts` — **DONE.** Shift
      itself worked; the blocker was **two real engine bugs** (APP-004 double-execution on the
      shift path bypassing trigger filters, APP-005 cost filters never enforced). Both fixed;
      shift.spec rewritten to assert engine state (card in play, exactly 4 ink exerted) and that
      ADORING FANS does *not* fire for a cost-6 card.
- [x] `mechanics/support.spec.ts` (1) — **DONE.** Root cause was bigger than the locator: the
      test assumed a Yes/No prompt, but Support goes **straight to a target picker**. Rewrote to
      scope text to the modal, use `selectTarget`, and assert outcomes in engine state
      (HeiHei exerted, +1 lore, Stitch strength 3→4). Passes in ~4.5s.
- [x] `modals/scry.spec.ts` (1) — **DONE.** Was blocked by APP-502 (3 chained defects); fixed.
- [x] `abilities/inkwell.spec.ts` (1) — **DONE.** Was blocked by APP-501 (softlock); fixed.
- [x] `abilities/challenge.spec.ts` (1) — **DONE** (agent). No game bug — POOR SOULS works;
      the test needed to wait out the ~1.8s challenge animation.

### B. Fix verified game bugs (highest product value)
Each likely fixes a whole *class* of cards, not just one.

- [x] **APP-003 — DONE.** Root cause was NOT the `activated` mislabel (red herring — those do
      execute). It was `fullType.split(' character')` in `static-effect-parser.ts`: for a plain
      "a character card" the leading space meant no split, so the filter became
      `subtype:'character'` — a card type, never a subtype — matching 0 cards. Fixed by
      splitting on the bare word. 13 card entries (9 unique) repaired. Both tests un-`fixme`d
      and green; full vitest suite green (4,765).
- [x] **APP-201 — WITHDRAWN, not a bug.** DEEP FREEZE works correctly; the original diagnosis
      asserted on engine state **without answering the prompt**. Runtime trace shows the trigger
      firing and a correct "Select 0 to 2 cards" picker. Both tests un-`fixme`d and green with no
      engine change. **Lesson: never conclude "effect doesn't fire" from state alone — drive the
      prompt first.**
- [x] **APP-002 — DONE.** The page passes a custom `browserLogger` plain object to TurnManager;
      its `effect()` only did `console.log` (while `action()` routed to the UI log), and it has
      no `subscribe`, so the structured log bridge was dead. `effect()` now calls `addLogEntry`
      with an inferred category. Log shows damage/banish again. No new regressions.
      *Optional follow-up:* `browserLogger` still lacks `subscribe`, leaving the
      `logger.subscribe` effect in page.tsx as dead code — implement or delete it.
- [x] **APP-001b — DONE.** Confirm requests now pass `source` so modals can render the ability
      name; also added `role="dialog"`/`aria-modal` to the shared `ChoiceContainer` + 3 more
      modals (6 choice modals had no dialog role — a11y + test-reliability gap).
- [x] **APP-501 — DONE.** `ink_from_hand` options lacked `valid`, disabling every option in a
      REQUIRED modal → **softlock**. Only 1 of 39 option sites was affected.
- [x] **APP-502 — DONE.** Scry silently dropped: stray `action` key blocked executor routing,
      executor had no `scry` case, and options used `label` instead of `display`.
- [x] **APP-401 — DONE.** `getActivatedAbilities` already recorded each ability's true
      `parsedEffects` index; the component was passing the filtered map index instead. One-line fix.
- [x] **APP-402 — DONE.** Upstream preprocessing strips the "Choose one:" lead-in, so the
      activated parser saw a bare bullet list and each pattern claimed one bullet. Now rebuilds the
      modal node before the specific patterns run. 5 cards repaired.

### C. Coverage model (the "prove it" deliverable)
- [x] **DONE — `src/scripts/coverage-matrix.ts`** (`npm run coverage:matrix`) → emits
      [`coverage-matrix.md`](coverage-matrix.md). Cross-references all 2,253 ability-bearing
      cards against the test corpus per layer (engine vitest / UI Playwright).
      **Baseline: 69.8% covered by either layer, 681 cards (30.2%) untested anywhere.**
      Re-run it after adding tests to measure progress — this is the "prove it" artifact.
- [ ] Audit turn-manager coverage specifically (phases, priority, ready/set/draw, trigger order).
      The matrix covers *cards*, not turn-flow rules — that gap is still unmeasured.

#### Biggest gaps the matrix found (use to pick the next batch)
- **UI coverage is far behind engine coverage everywhere** — e.g. Shift 141 engine vs **45 UI**,
  Evasive 103 vs **29**. Every UI-covered card is also engine-covered, so UI is a strict subset.
- **Boost** — 32 cards, **0 UI coverage** (56% overall). Largest keyword with zero UI testing.
- **Alert** — 9 cards, **22.2%** covered: the worst-covered mainstream keyword.
- **Shift variants** — Temporary/Combo/Madrigal/Potato/Duo/Floodborn/Temporary Red Panda Shift
  are all at **0%** (10 cards total).

### D. Suite scale-out (after A–C)
- [ ] Scenario helpers (`src/tests/e2e/utils/scenarios.ts`) — e.g. `withInk(enoughFor(card))`.
- [ ] Tag convention (`@keyword` / `@triggered` / `@smoke`) + tagged npm scripts.
- [ ] Curated keyword specs by inventory impact: Evasive (348 cards), Bodyguard (140),
      Support (136), Rush (124), Ward (124), Resist, Reckless, Challenger, Alert, Singer, Vanish.
- [ ] Curated triggered-ability specs: on-play, on-quest, on-banish, start/end-of-turn.
- [ ] Extend `src/scripts/generate-e2e-tests.ts` for `@smoke` long-tail coverage.
- [ ] `src/tests/e2e/README.md` authoring guide.
- [ ] (Deferred by choice) CI wiring — smoke-on-PR, full nightly, `--shard`.

---

## Progress log

| Date | Task | Outcome |
|------|------|---------|
| 2026-08-03 | Phase 0: make suite runnable | **Critical:** `playwright.config` pointed at `src/tests` and collected vitest files → whole suite crashed at collection. Scoped to `src/tests/e2e`; relocated 4 keyword specs; renamed 2 vitest files. First real baseline: 446/37/9. |
| 2026-08-03 | Phase 0: harden fixture | Console filter (`VERBOSE_E2E`), condition-based `injectState` wait (no fixed sleeps), `addCardToPlay` damage/turnPlayed opts, fail-fast insufficient-ink diagnostic, discard test-ids. |
| 2026-08-03 | Triage all 37 failures | Nearly all were test-bugs, not product bugs. Clusters: wrong targeting interaction (~18), insufficient ink (6), broad locators (~3). Found APP-001. |
| 2026-08-03 | Fix APP-001 | Parser stripped ability name but never stored it → threaded `ability.name` onto parsed defs; added `role="dialog"` to `MayChoiceModal`. Mickey "GET A CLUE" prompt now correct. |
| 2026-08-03 | Batch-1 foundation | Added `selectTarget`/`expectNotTargetable`/state-assertion helpers; converted `single-target.spec.ts` as the reference. Found APP-002, APP-003. |
| 2026-08-03 | Batch-1 spec repair (3 parallel agents) | 17 tests repaired across 10 files (30s timeouts → ~5s); generated sets kept all 60 green. Verified APP-201. **Agents were cut off by a session usage limit** — 12 tests across 9 files remain (section A). |
| 2026-08-03 | A: `mechanics/support.spec.ts` | Green. Test wrongly assumed a Yes/No prompt; Support actually opens a target picker directly. No game bug — Support works correctly (exert, lore, +1 strength all verified in state). 11 tests remain in section A. |
| 2026-08-03 | B: fix APP-003 | Parser subtype bug: `split(' character')` left a plain "character card" unsplit → filter `subtype:'character'` matched 0 cards, so discard-return effects silently did nothing. Fixed; 13 card entries repaired; 2 tests un-fixme'd; vitest 4,765 green. |
| 2026-08-03 | B: APP-201 | **Withdrawn — false positive.** DEEP FREEZE works; the earlier repro read state without answering the prompt. Runtime trace + modal dump proved a correct "Select 0 to 2 cards" picker. `complex-targeting` 2/2 green, no engine change. |
| 2026-08-03 | B: fix APP-002 | Page passes a custom `browserLogger` object whose `effect()` only console.logged (and which has no `subscribe`, so the structured bridge was dead). Routed `effect()` to `addLogEntry` with category inference. Damage/banish now visible in-game. 63 passed / 10 failed, all 10 pre-existing. |
| 2026-08-03 | C: coverage matrix | Built `coverage-matrix.ts` + `npm run coverage:matrix`. Baseline: 2,253 ability-bearing cards, **69.8% covered, 681 untested anywhere**. Key gaps: UI coverage is a strict subset of engine coverage (Shift 141 engine / 45 UI); Boost 0% UI; Alert 22%; 7 Shift variants at 0%. Verified accurate against grep ground truth. |
| 2026-08-03 | A/B: Shift investigation | Shift works — but found **two real engine bugs**: APP-004 (shift path re-ran on-play triggers via a legacy loop, bypassing triggerFilter; affects all 187 Shift cards with on-play triggers) and APP-005 (event bus never enforced maxCost/minCost). Both fixed; `lady-shift.test.ts` updated from asserting an implementation detail to asserting behaviour. vitest 4,765 green. |
| 2026-08-03 | A+B: 2 agents + validation | Agents repaired 5 specs and reported 4 bugs. I independently confirmed each before acting: **APP-501** (softlock — only 1 of 39 option sites missing `valid`), **APP-502** (3 chained defects), **APP-401** (index contract mismatch — confirmed, left open), **APP-402** (left open, needs re-verify). Also closed **APP-001b** and gave 6 choice modals a `role="dialog"`. vitest 4,765 green. |
| 2026-08-03 | B: APP-401 + APP-402 | Both fixed. APP-401 was a one-line index-contract fix (the true index was already available, just ignored). APP-402: "Choose one:" is stripped upstream, so activated abilities arrived as bare bullet lists and each pattern claimed a bullet — now rebuilt into a `choose_one` node first (5 cards). `modal-choices` un-fixme'd, 2/2 green. **Zero `test.fixme` markers remain; zero known open game bugs.** |
