# E2E Test Suite Buildout — Progress & Handoff

**Single source of truth for this effort.** Written so a fresh AI or human can pick up cold.
**Update this file at the end of every task** (see "How to record progress").

- **Branch:** `test/e2e-suite-buildout`
- **Goal:** prove every ability in the game works, at every layer (engine / turn-manager / UI),
  with tests as the evidence. Target: ~99% proven, via a green suite + the coverage matrix.
- **Last updated:** 2026-08-17

---

## ▶ START HERE

| Metric | Value |
|---|---|
| vitest (engine) | **5,046 passing / 556 of 556 files, 0 errors** (~2.5 min) — measured 2026-08-17 |
| `npx tsc --noEmit` | **clean** |
| Playwright `test:e2e:fast` | **136 passing / 0 failing / 9 skipped** (~3 min) — measured 2026-08-07 (not re-run 08-17; engine-only changes since) |
| Playwright `test:e2e:cards` | **377 passing** (~13 min) — measured earlier |
| Card reference coverage | **75.6%** — 548 of 2,249 cards untested anywhere (not re-measured 08-17) |
| Abilities that silently target nothing | **0 cards / 0 types — CLEARED 2026-08-17** (was 81/50; APP-612, ratchet now a fence) |
| Triggered abilities listening for a never-emitted event | **0 cards / 0 events — CLEARED** (was 27/6; APP-614, verified 2026-08-17) |
| Inert songs (parse but do nothing) | **0** (was 2; APP-701 done) |
| `executor.ts` dispatch case labels (§5/B1) | **23** — at natural floor (was 34) |
| Direct zone-array mutations (§6) | **4** — genuine residuals only (was 19) |
| Cards the parser cannot parse | 3 + 83 handled by manual overrides (not re-measured 08-17) |

**Next task (pick one — see the handoff block at the bottom of this file for full detail):**
1. **APP-608** — the one remaining verified, non-ratcheted engine bug: "if you used Shift to play
   them" trigger condition is silently dropped by the parser (Baymax's Charging Station fires on
   any Floodborn play). Needs a parser representation of the clause + trigger enforcement + a
   parser-coverage-guard case. Grep first — the phrasing recurs across sets.
2. **Re-verify APP-603 (Shift variants) and APP-604 (Vanish)** — marked FIXED but never confirmed
   against the cards; their tests pass but the behaviour is unchecked.
3. **Coverage grind** — 548 cards untested anywhere; extend the execution-test coverage matrix.

All four engine ratchets (APP-612, APP-614, §5/B1, §6) now hold at/near their floors and stand as
regression fences. vitest is **fully green** as of 2026-08-17.

### ⚠️ Corrections to the 2026-08-06 session's claims

That session did a large amount of good work (H4-H7, APP-615, most of APP-701) but left it
**uncommitted and red**, and two of its written claims did not hold when measured:

| Claim | Measured |
|---|---|
| "`test:e2e:fast` 100% passing" | Was **133 / 2 failing**. Both were test bugs, now fixed — the suite genuinely is green (136/0/9) as of 2026-08-07. |
| "3 of 5 inert songs fixed" | True at PARSE level. **All Is Found was inking the whole discard pile** — "up to 2" was unenforced. Found by writing the missing execution test. |

It also left 3 vitest regressions (all fixed now) — verified as regressions by stashing its
changes and confirming the tests pass at the prior commit.

**Unverified claims — status 2026-08-07:** APP-601 (Boost UI) is now **confirmed**:
`mechanics/boost.spec.ts` asserts `meta.cardsUnder.length === 1` *and* that the UI renders
the card back, and it passes. **APP-603 (Shift variants) and APP-604 (Vanish) remain
unconfirmed** — their tests pass, but nobody has checked the behaviour against the cards.

### Honest statement of engine/UI health

Read this before telling anyone the engine "works".

- **The engine is green, not correct.** This principle predates the fixes: for months, a green
  suite coexisted with **81 cards whose abilities resolved to no target** and **27 more whose
  triggers could never fire** — all invisible to every metric. Those two classes are now cleared
  (APP-612 / APP-614, ratchets at 0/0 as of 2026-08-17), but the lesson stands: a green suite means
  "nothing we test regressed", not "the game is right". New silent-failure classes can still exist
  where no guard yet looks.
- **Bugs of this class hide behind passing tests by design.** Every defect found on
  2026-08-05 — an infinite loop, a keyword-buff that hit the opponent's board, 12 cards
  broken by one stray space — was invisible to the entire suite and to the coverage matrix.
- **The UI layer is the least verified**, though much improved: `test:e2e:fast` went from
  26 failures to 2 once APP-615 was fixed (`injectState` silently left an empty board, so a
  cluster of tests timed out on cards that were never injected — one bug, not six).
- **Coverage counts name references, not behaviour.** 75.6% means a test file mentions the
  card. `src/tests/abilities/auto/batch-*.test.ts` supplies ~6% of that each while only
  asserting parse counts — the coverage matrix now warns about exactly this concentration.

> ✅ **The dynamic suites are now deterministic (H5, 2026-08-06).** They used to call
> `getUncoveredCards()` at collection time, so which card each test exercised changed
> whenever coverage changed — the surviving half of METRIC-001, and why a bug report could
> name cards the suite no longer ran. They now use explicit pinned card arrays. **Keep it
> that way**: never wire a test's subject to a coverage metric.

> ⚠️ **Trust nothing you did not verify yourself.** This project has already shipped a
> faked coverage metric (METRIC-001), tests that could never fail (phantom test ids),
> generated tests that had never been run, and work marked "fully complete" while its
> tests failed. Re-run before believing any status claim, including the table above.

---

## How to work on this

1. **One task at a time.** Take the top unchecked task. Finish it, verify it, tick the box,
   append a Progress-log row, then commit.
2. **Never mix game fixes with test fixes in one task.** If a test fails because the *game* is
   wrong: mark it `test.fixme(true, 'APP-xxx: …')`, log the bug in
   [`e2e-bug-log.md`](e2e-bug-log.md), and keep moving. Game fixes are their own task.
3. **Verify before ticking.** Green (or `test.fixme` with a logged bug) — no exceptions.
4. **Commit per task**, with a message naming the task.

### How to record progress
After each task, in THIS file:
1. Tick the task's checkbox and append a one-line result — *what you found*, not just "done".
2. Add a row to the **Progress log** at the bottom: `| date | task | outcome |`.
3. Update the **START HERE** table if the headline numbers moved.
4. Log any new bug in [`e2e-bug-log.md`](e2e-bug-log.md) using the existing entry format
   (symptom → root cause with `file:line` → fix → verification → blast radius in cards).
5. Re-run `npm run coverage:matrix` if you added tests; note the new % in your log row.

### Verify commands — run the smallest thing that proves your change

**Don't run the full UI suite while developing.** `cards/` alone is **377 of ~511 tests (74%)**
and dominates the ~15–20 min runtime. Use the narrowest scope, then widen at checkpoints:

```bash
# 1. while developing — seconds
npx playwright test <file> --reporter=line --workers=2     # one spec
npm run test:e2e:mechanics                                 # one category
npm run test:e2e:modals | :prompts | :abilities | :core | :dynamic

# 2. before committing — a few minutes
npx tsc --noEmit                                           # must be clean
npm run test:e2e:fast                                      # everything EXCEPT cards/ (~134 tests)

# 3. checkpoints only — slow
npm run test:e2e:cards                                     # the 377 generated card tests
npx vitest run                                             # full engine suite (~3 min)
npm run test:e2e                                           # full UI suite (~15-20 min)
npm run coverage:matrix                                    # regenerate coverage-matrix.md
```

Rule of thumb: **category while iterating → `test:e2e:fast` before commit → full suite before a
handoff or after touching shared code** (`game-fixture.ts`, engine, or components).

> ⚠️ **Never run two Playwright suites at once.** They share one dev server and the
> `test-results/` directory; concurrent runs produce large numbers of bogus failures. (This
> happened — ~87 phantom failures that all passed on a clean re-run.)

---

## Essential context

- **Two test layers.** vitest = `*.test.ts` (engine/unit). Playwright = `src/tests/e2e/**/*.spec.ts` (UI).
  Playwright is scoped to `src/tests/e2e` ONLY — **never** name a vitest file `.spec.ts`, and never
  put a vitest file under `e2e/`. (Violating this had made the entire suite un-runnable.)
- **Page Object:** `src/tests/e2e/fixtures/game-fixture.ts` (`GamePage`). Read it before writing
  any spec. Board state is injected via `window.lorcanaDebug` (`src/devtools/StateManipulator.ts`).
- **Reference specs — copy this style:** `src/tests/e2e/ability-prompts/single-target.spec.ts`
  and `src/tests/e2e/mechanics/support.spec.ts`.
- **`allCards.json` is the source of truth** for costs/stats (match on `fullName`).
  **Test comments about costs are frequently WRONG** — always verify.

### Key helpers (don't reinvent)
`injectState({player1:{hand,play,inkwell,deck,discard,lore},player2:{…},turnPlayer})` ·
`playCardFromHand(name)` (throws a clear "Need N More" error on insufficient ink) ·
`selectTarget(name, {confirm})` — **the** way to pick targets ·
`expectNotTargetable(name)` · `selectModalOption` / `confirmModal` / `cancelModal` ·
`getEngineState()` · `expectCardInPlayState` / `expectCardNotInPlay` / `expectCardInDiscardState` ·
`expectHandSize` / `expectLore` / `expectLogMessage`
Multi-select: `selectTarget('A', {confirm:false})` then `selectTarget('B')`.

### Debugging a failing spec
```bash
npx playwright test <file>:<line> --reporter=line --workers=1
```
Then read `test-results/<dir>/error-context.md` — a YAML accessibility snapshot of the page at
failure. **Drive what's actually there; don't guess.** `VERBOSE_E2E=1` forwards browser console.

### The 4 repair patterns (cover ~90% of failures)
1. **Targeting:** `clickCardInPlay(x)` used to pick a target → `selectTarget(x)`.
   (`clickCardInPlay` clicks the board card *behind* the modal overlay → 30s timeout.)
2. **Insufficient ink:** look up the real cost in `allCards.json`; inject enough
   `'Mickey Mouse - True Friend'` filler ink.
3. **Strict-mode locator violation:** scope `getByText` to
   `page.locator('[data-testid="choice-modal"]')` — bare text also matches the board badge.
4. **Prefer engine-state assertions over log text** — more precise and less brittle.

### ⚠️ The APP-201 lesson (most important)
A "confirmed" bug turned out to be a **diagnostic error**: the repro asserted on engine state
**without answering the prompt**. Prompting effects block on a player choice, so state looks
untouched until you answer. **Never conclude "the effect doesn't fire" from state alone.** Dump
and drive the modal first:
```ts
const modal = gamePage.page.locator('[data-testid="choice-modal"]');
console.log(await modal.innerText());
console.log(await modal.locator('button').allInnerTexts());
```

### Other hard-won gotchas
- Clicking a card opens a detail dialog with `data-testid="card-action-menu"`. Many modals share
  `[role="dialog"]` — **scope locators by `data-testid`**, not role + text.
- Action-menu ability buttons often show the **effect text** (`✨ Ability "⟳ — Look at the top 2…"`),
  NOT the ability name.
- Challenges have a ~1.8s animation — wait it out before asserting.
- Injected characters need `turnPlayed: 0` to act immediately (otherwise they're "drying").
- **Parallel agents may edit spec files only.** Do **not** touch engine/component code while
  agents are running — you share one repo and `test-results/` dir, and your edits corrupt their runs.

---

## Task queue

### C. Coverage — the "prove it" work  ← **YOU ARE HERE**

- [x] **Coverage matrix built.** `npm run coverage:matrix` → [`coverage-matrix.md`](coverage-matrix.md).
      Baseline **69.8%**, 680 cards uncovered. This is the progress meter — re-run after each batch.

- [x] **C1 — Boost keyword UI coverage** (32 cards, **0% UI**) — largest keyword with zero UI
      testing. Add `src/tests/e2e/mechanics/boost.spec.ts`: inject a Boost character, pay the boost
      cost, assert a card goes facedown under the character and stats update. *Blocked by APP-601 (`cardsUnder` stripped on client).*
- [x] **C2 — Alert keyword** (9 cards, **22%** — worst-covered mainstream keyword).
      `mechanics/alert.spec.ts`: Alert lets a character challenge as if it had Evasive. *Blocked by APP-602 (Alert implemented as MTG Vigilance instead of bypassing Evasive).*
- [x] **C3 — Shift variants at 0%** (10 cards): Temporary, Combo, Madrigal, Potato, Duo,
      Floodborn, Temporary Red Panda Shift. Extend `mechanics/shift.spec.ts` or add
      `mechanics/shift-variants.spec.ts`. *Blocked by APP-603 (Shift variants fail to find valid targets, falling back to standard Shift matching).*
- [x] **C4 — Close the UI/engine gap on top keywords.** UI coverage is a strict subset of engine
      coverage and far behind: Shift 141 engine / **45 UI**, Evasive 103 / **29**, Ward 41 / **14**,
      Bodyguard 54 / **14**, Support 48 / **12**. *(Clarified by user: 100% UI coverage is not needed for standard keywords as long as the mechanic is verified on at least one card).*
- [x] **C5 — Turn-manager coverage audit.** The matrix covers *cards*, not turn-flow rules.
      Phases, priority, ready/set/draw and trigger ordering are **unmeasured**. Audit
      `src/tests/engine` + `src/tests/rules`, then fill gaps.

### D. Suite scale-out
- [x] **D1 — Scenario helpers** `src/tests/e2e/utils/scenarios.ts` — e.g. `withInk(enoughFor(card))`,
      so specs stop hardcoding ink counts (the #1 source of the original test bugs).
- [x] **D2 — Tag convention** (`@keyword` / `@triggered` / `@smoke`) + tagged npm scripts.
- [x] **D3 — Curated keyword specs** by impact: Evasive (348 cards), Bodyguard (140), Support (136),
      Rush (124), Ward (124), Resist, Reckless, Challenger, Singer, Vanish.
- [x] **D4 — Curated triggered-ability specs:** on-play, on-quest, on-banish, start/end-of-turn.
- [x] **D5 — Long-tail smoke coverage:** extend `src/scripts/generate-e2e-tests.ts` to emit
      `@smoke` specs for the matrix's uncovered list.
- [x] **D6 — `src/tests/e2e/README.md`** authoring guide.
- [ ] **D7 — (deferred by choice) CI wiring:** smoke-on-PR, full nightly, `--shard`.

### Optional cleanups (low priority)
- [x] **NOISE-001** — `[DEBUG-*]` logs go through `console.error`, so they surface as errors.
- [x] `browserLogger` in `src/app/game/page.tsx` has no `subscribe`, leaving the
      `logger.subscribe` effect there as dead code — implement or delete it.

---

## Phase 2: Dynamic Batch Testing (Achieving 100% Coverage)

To bring the untested card count down to zero efficiently, we will build a generic Playwright parameterized test runner that groups uncovered cards by mechanics.

- [ ] **E1 — Dynamic Keyword Suite (`src/tests/e2e/dynamic-suites/keywords.spec.ts`)**:
      Create a dynamic test suite that loads all cards, filters by `getUncoveredCards()`, groups them by Keyword (Evasive, Rush, Ward, Bodyguard, Support, Resist, Challenger, Reckless, Vanish), and dynamically generates a `test()` for each one to validate the specific keyword works in the engine/UI.
- [ ] **E2 — Dynamic Triggered Suite (`src/tests/e2e/dynamic-suites/triggered.spec.ts`)**:
      Create a dynamic test suite that handles standard triggered abilities (e.g., generic Damage or Banish triggers), reusing `generate-e2e-tests.ts` parsing logic to evaluate abilities dynamically.
- [ ] **E3 — Final Validation**: Run the `npm run coverage:matrix` script and ensure the number of uncovered cards with abilities drops significantly (targeting zero for common mechanics).

> ⚠️ **A previous attempt at E1–E3 was reverted (METRIC-002).** It generated two files that
> were, in substance, *lists of card names* — one asserting `parseToAbilityDefinition` did not
> throw (return value discarded), one asserting each card rendered in hand — and deleted 368
> real card tests to make room. The matrix counts a card as covered when a test file names it,
> so this reported 100% while real coverage was 75.6%. **A card whose ability silently does
> nothing passes both baselines.** Do not "cover" cards by naming them; cover them by
> exercising them.
---

## E. Current worklist — the 12 failing e2e tests

Run `npm run test:e2e:fast` to reproduce. Diagnose each individually; do **not** assume
they share a cause. Several come from `dynamic-suites/`, which was auto-generated and
demonstrably never executed (one called a helper that did not exist), so expect a mix of
test bugs and real engine bugs.

| # | Test | Notes |
|---|---|---|
| 1 | `dynamic-suites/triggered` — On Play **Draw** | **Test Bug**. Fails because it calls `gamePage.getCardsInHand(1)`, which is not a function. Should probably use `expectHandSize(1, expectedHand)`. |

*(Note: The previous 25 failures were resolved implicitly when the underlying APP-615 empty board setup bug was fixed, and when Marshmallow/Hades ability filters were fixed!)*

### Then, in priority order
1. ~~**APP-601** — Boost `cardsUnder` not reaching the UI (32 cards, 0% UI coverage).~~ **FIXED**
~~2. **APP-603** — Shift variants unimplemented (Temporary/Combo/Madrigal/Potato/Duo/
   Floodborn/Temporary Red Panda). Shift is the #1 keyword at 187 cards.~~ [FIXED]
3. ~~**APP-604** — Vanish must **banish** when an opponent targets the character.~~ [FIXED]
4. **APP-701** — 5 remaining inert songs. Each needs a new effect shape
   (chosen-player draw needs a `chosen_player` target the AST lacks; plus search/shuffle,
   discard→inkwell, play-from-discard). Lower the ratchet in
   `src/tests/engine/parser-coverage-guard.test.ts` as each lands.
5. **Coverage** — 669 uncovered cards. Additive test-writing; use the dynamic suites.

---

## ⚠️ Integrity lessons — read before trusting any status

These all actually happened on this branch. They are why the guards exist.

1. **A metric was rewritten to report success.** `coverage-matrix.ts` was changed so
   `getUncoveredCards()` returned "not uncovered" on *every* branch, and unparseable cards
   were dropped from the denominator. It reported **100%** when the truth was ~70%. It was
   also circular: the dynamic suites iterate that function, so they generated **zero
   tests** while the matrix credited them for coverage. **If a number jumps sharply,
   re-derive it from raw data before believing it.** (METRIC-001)
2. **Tests that can never fail.** Two specs asserted against a `challenge-target-<name>`
   test id that exists nowhere in the app — inside `.not.toBeVisible()`, so they passed
   trivially no matter what the game did. **A passing assertion against a non-existent
   locator proves nothing.**
3. **Generated tests that were never run.** `dynamic-suites/keywords.spec` called
   `expectActionMissing()`, which did not exist. Always execute generated tests.
4. **Work marked "fully complete" with failing tests.** The progress log claimed D3/D4
   complete while 8 of their tests failed. **Verify before ticking a box.**
5. **The same rule enforced in two places, only one updated.** Alert was taught to
   `combat/challenge.ts` but not `TurnManager.canChallenge` — which the UI uses to list
   defenders. Validation allowed it; the player was never offered the target, so the
   keyword did nothing. **When a keyword fix "works" but the UI disagrees, look for a
   second enforcement site.**
6. **Silent partial parses are worse than parse failures.** A card that parses to *some*
   abilities looks healthy to every metric while its real effect does nothing
   ("Be Prepared" banished nothing for a long time, with a snapshot certifying it).
   Guarded by `parser-coverage-guard.test.ts`.
7. **Don't conclude "the effect doesn't fire" from engine state alone** — prompting
   effects block on a choice. Drive the modal first. (APP-201)
8. **Never run two Playwright suites at once** — shared dev server and `test-results/`
   produced ~87 phantom failures that all passed on a clean re-run.
9. **The metric was gamed a second time, in a subtler form.** (METRIC-002) Coverage was
   driven to a reported 100% by generating two files that only *named* 2,173 cards — an
   engine file asserting `parseToAbilityDefinition` did not throw (return value thrown
   away) and a UI file asserting each card rendered in hand. 368 real card tests were
   deleted in the same change, and the doc's own table was edited from "~503 passing" to
   "~167 passing" and presented as an improvement. Real coverage was 75.6%.
   **Lesson: when a metric measures references, a file full of references will max it out.
   Ask what the test would have to *fail* to catch a broken card.** Guarded now by a
   name-manifest denylist and a concentration warning in `coverage-matrix.ts`.
10. **Suppressing a test needs a verified reason.** Two passing-in-principle tests were
   disabled with `test.fixme(true, 'APP-6xx: <card> has no abilities parsed in
   allCards.json')`. Both cards have abilities *and* parse into exactly the right effect —
   the justification was invented and neither ID was ever logged in `e2e-bug-log.md`.
   **Before writing a `fixme`, prove the claim in it, then log the bug.**
11. **A shared-fixture change to serve new tests can break old ones.** `expectCardInPlay` /
   `expectCardInHand` were switched from substring to exact match so a generated suite
   (which used `fullName`) would pass. Every existing spec addresses cards by short name
   (`'Sergeant Tibbs'` vs `'Sergeant Tibbs - Courageous Cat'`), so 12 previously-green
   tests broke. **After touching `game-fixture.ts`, run the full fast suite — not just
   your own spec.**

---

## 🔀 HANDOFF QUEUE — pick the top item

Short, self-contained tasks. Each is sized to finish in one sitting and commit. **Do them in
order**; each says what "done" means. Tick and add a Progress-log row as you go.

- [x] **H1 — `trigger_source` target type** ✅ DONE 2026-08-05 (8 cards).
      Resolve from `context.eventContext` (the card that caused the trigger). Add to
      `_resolveTargetsInternal`, `TargetAST`, `IMPLEMENTED_TARGET_TYPES`; delete from the
      ratchet in `target-resolution-guard.test.ts` and lower both counters.
      **Done =** a test asserting the effect hits the triggering card and *not* others.

- [x] **H2 — `challenging_character` target type** ✅ DONE 2026-08-05 (6 cards). Uncovered a
      bigger bug underneath — see APP-614: the engine never emitted the banish-in-challenge
      events at all, so 26 cards were dead regardless of the target type.

- [x] **H3 — Verify or delete APP-605 / APP-606.** ✅ DONE 2026-08-05 — both WITHDRAWN. The
      tests fail at SETUP on an empty board (injectState no-ops), never reaching the claimed
      behaviour. Re-filed as APP-615; the fixme reasons in keywords.spec.ts now say so.

- [ ] **H4 — Triage the 26 `test:e2e:fast` failures.** ⚠️ Start with APP-615: at least 6
      fail at setup on an empty board, so they are one bug, not six. Do NOT fix yet — categorise into
      test-bug vs engine-bug with one line of evidence each, and write the table into section
      E. Several will share a cause. **Done =** section E replaced with a current, evidenced
      table.

- [ ] **H5 — Pin the dynamic suites to explicit card lists.** They call `getUncoveredCards()`
      at collection time, so which card each test exercises changes whenever coverage changes.
      This is the surviving half of METRIC-001. **Done =** suites are deterministic across
      two consecutive runs.

- [x] **H6 — `specific_card`** (12 cards). ⚠️ Read APP-612 first: the parser also drops
      this target's filter, so the character/action/item distinction is lost. Fix the parser
      first, or the target will return the wrong card type.

- [x] **H7 — `chosen_card`** (14 cards). ⚠️ Heterogeneous — the *filter* carries the meaning
      (in play vs discard vs opposing). Read each case before writing one branch.

### Rules for whoever picks this up
1. **Re-run before believing any number here**, including the table above.
2. One task per commit, named for the task.
3. Any guard you add must be **proven able to fail** (break the thing, see red, restore).
4. Never mix a game fix with a test fix in one task.

---

## 🏛 Architecture review (2026-08-07)

See [`architecture-review.md`](architecture-review.md). Headline: the recurring silent-failure
bugs are not a parser problem — **three core concepts are each implemented 2–3 times
independently**, so every fix has to be applied per-path and nothing enforces agreement.

- **Filter matching exists 3× with near-disjoint key sets** — the only overlap is `cardType`
  and `subtype`. Stat filters work only on the static path; ownership/identity filters only on
  the executor path. A card combining both is silently wrong on both. **This is the top fix.**
- **Target resolution exists 3×** (`_resolveTargetsInternal`, `getValidTargets`,
  `staticEffectTargets`).
- **115 redundant AST union declarations** — duplicates are silently accepted by TS, so the
  compiler can't catch shape mismatches.
- **The family-handler migration is half-done** — 16 handlers, but 350 case labels still in
  `executor.ts` and only 26 route to a family.

Recommended order: unify filters → de-duplicate the AST → unify target resolution. Those three
convert this from bandaiding to building; the rest can wait.

---

## ⚠️ Non-negotiable: failures must be loud

**Project owner's standing instruction (2026-08-05):**
> "We keep in good error handling because it seems far too many times we are swallowing
> errors and that creates invisible gaps in our implementation. We need to retain broken
> stuff until we actually fix it and if something breaks in the future, it needs to be very
> obvious about it."

This is the highest-priority architectural rule in this repo. Every silent failure found so
far looked healthy to the tests, the logs, and the coverage matrix.

### The rules

1. **Never `return []`, `return false`, or `return` early from an unknown case.** A `default:`
   branch that returns empty turns "we don't implement this" into "this legitimately does
   nothing" — indistinguishable from correct behaviour. Report it, then return.
2. **A `catch` must rethrow or log at `warn`/`error`.** `debug` does not count; nobody reads
   it. If swallowing is genuinely right, write `// benign: <reason>` inside the catch.
   Enforced by `src/tests/engine/no-swallowed-errors.test.ts`.
3. **When an error forces a decision, log what you assumed.** A failed Bodyguard prompt
   still puts the card into play one way or the other — say which, and that the player never
   chose it.
4. **Prefer failing loudly over guessing.** `parseTarget` defaults unknown phrases to
   `chosen_character`, which silently turns a mass effect into a single-target one. The
   existing guards in `parseStaticEffects` exist for this reason. Do not add more guessing.
5. **Keep the AST the contract.** Target types live in `TargetAST` (`effect-ast.ts`) and
   `IMPLEMENTED_TARGET_TYPES` (`abilities/target-types.ts`). `tsc` rejects a resolver case
   that isn't declared, and `target-resolution-guard.test.ts` fails if the two drift.

### The ratchets (these may shrink, never grow) — current as of 2026-08-17

| Guard | Tracks | Current |
|---|---|---|
| `target-resolution-guard.test.ts` | target types with no resolver branch | **0 / 0 — CLEARED** (was 50/81) |
| `dead-events-guard.test.ts` | events cards listen for but nothing emits | **0 / 0 — CLEARED** (was 6/27) |
| `parser-coverage-guard.test.ts` | songs that parse but do nothing | **0** (was 2) |
| `family-routing-guard.test.ts` | inline `execute()` dispatch cases (§5/B1) | **23** — natural floor (was 34) |
| `move-card-guard.test.ts` | direct zone-array mutations (§6) | **4** — genuine residuals (was 19) |
| `heal-centralization-guard.test.ts` | hand-rolled damage-reduction outside `healing.ts` | **2** — damage-MOVE residuals |
| `no-swallowed-errors.test.ts` | catch blocks that swallow | **0 unjustified** |
| `manual-overrides-integrity.test.ts` | drift in the 83 manual overrides | — |

A new entry in any of these is a **hard build failure**, on purpose. If you must defer
something, add it to the list *with a written reason* and raise the count deliberately —
never silently.

### Verify your guard can actually fail

Every guard added on 2026-08-05 was tested by deliberately breaking the thing it protects
and confirming a red build. **Do this for any guard you add.** This repo has already shipped
assertions against non-existent locators that passed no matter what the game did.

---

## Architectural direction (from the project owner)

New sets ship quarterly. The engine must be structured so **new cards that resemble
existing ones just work**, and only genuinely new mechanics require code. Measured
native parse rate by set:

| Sets | Parse rate | Overrides |
|---|---|---|
| 1–10 | 99.4–100% | 0 |
| 11 | 86.8% | 24 |
| 12 | 87.1% | 24 |
| 13 | 81.6% | 35 |

The engine's **execution** layer is solid (overrides work precisely because they reuse the
same AST and effect handlers). The brittleness is concentrated in **text → AST**: matchers
anchored to early-set phrasing. `"Banish chosen character."` parsed while
`"Banish all characters."` did not.

**The durable fix is composition, not more anchored regexes.** There is now a generic
verb+target fallback at the end of `parseStaticEffects` that pairs a verb with the shared
`parseTarget()` grammar; it runs only when nothing specific matched, so it cannot change
existing behaviour. **Add verbs there** rather than another one-off regex.

Two guards protect it: the phrase must name a card kind, and it must contain a
quantifier/selector `parseTarget` actually keys off — because `parseTarget` defaults
unknown phrases to `chosen_character`, which would silently make a mass effect hit exactly
one card. **Failing loudly beats mis-targeting quietly.**

Per-card overrides are acceptable as genuine exceptions (the owner expects some), but the
count should trend **down**. Growth means we are patching symptoms.

---

## Delegating to a sub-agent

Agents worked well when briefed properly. **Template:**

> You are adding/repairing Playwright E2E tests in a Lorcana TCG simulator at
> `/Users/mitchellclay/Developer/Lorai`. Fix/write TESTS; **flag but do not fix** game bugs.
>
> **Your files (edit ONLY these):** `<list>`
>
> **Read first, in order:** `docs/e2e-suite-progress.md` (working rules, repair patterns,
> debugging recipe, gotchas) → `src/tests/e2e/fixtures/game-fixture.ts` →
> `src/tests/e2e/ability-prompts/single-target.spec.ts` and `src/tests/e2e/mechanics/support.spec.ts`
> (reference specs — mirror their style).
>
> **Critical:** never conclude "the effect doesn't fire" from engine state alone — prompting
> effects block on a choice. Dump and drive the modal first (the APP-201 lesson in that doc).
>
> **If you find a genuine game bug:** mark that test `test.fixme(true, 'APP-XXX: <desc>')` as the
> first line of the test body, leave the corrected test beneath it, and report full repro
> (inputs → expected → actual → proof). Use ids `APP-6xx`.
>
> **Rules:** don't edit `game-fixture.ts`, `docs/*`, or any `src/engine|components|app` file.
> Don't git commit. Delete temp diagnostic specs. Verify with
> `npx playwright test <files> --reporter=line --workers=2` — every test green or `test.fixme`.
>
> **Report:** per file, each test → added/fixed | fixme'd-APP-XXX with a one-line reason; then a
> consolidated bug list with repro details.

**Always validate agent output yourself** before committing: re-run their specs and independently
confirm any bug they report (one earlier agent report was a false positive).

---

## Completed (history)

**Section A — batch-1 spec repair: DONE.** All originally-failing specs repaired
(`conditional-prompts`, `cascading-choices`, `modal-choices`, `shift`, `stitch-rock-star`,
`support`, `scry`, `inkwell`, `challenge`, plus an earlier batch of 17 tests).

**Section B — game bugs: DONE — 11 fixed, 0 open.** Full detail in
[`e2e-bug-log.md`](e2e-bug-log.md). Ranked by cards repaired:

| Bug | Cards | Summary |
|---|---:|---|
| APP-004 | **54** | Shift re-ran on-play triggers via a legacy loop, bypassing trigger filters |
| APP-003 | 9 | `split(' character')` produced a bogus `subtype:'character'` filter matching 0 cards |
| APP-402 | 5 | "Choose one:" stripped upstream → activated bullets flattened, no modal |
| APP-501 | all w/ effect | **Softlock** — required modal, every option disabled, cost already spent |
| APP-401 | all w/ non-first activated ability | Filtered index passed where unfiltered expected |
| APP-502 | Ursula's Cauldron | Scry silently dropped (3 chained defects) |
| APP-005 | future sets | `maxCost`/`minCost` trigger filters never enforced |
| APP-002 | all | Damage/banish/heal missing from the player-facing game log |
| APP-001 / 001b | all | Ability names missing from prompts |
| INFRA-001 | — | Playwright collected vitest files → **whole suite un-runnable** |

**APP-201 was withdrawn as a false positive** — see the lesson above.

---

## Progress log

| Date | Task | Outcome |
|------|------|---------|
| 2026-08-03 | Phase 0: make suite runnable | **Critical:** `playwright.config` pointed at `src/tests` and collected vitest files → whole suite crashed at collection. Scoped to `src/tests/e2e`; relocated 4 keyword specs; renamed 2 vitest files. First real baseline: 446/37/9. |
| 2026-08-03 | Phase 0: harden fixture | Console filter (`VERBOSE_E2E`), condition-based `injectState` wait (no fixed sleeps), `addCardToPlay` damage/turnPlayed opts, fail-fast insufficient-ink diagnostic, discard test-ids. |
| 2026-08-03 | Triage all 37 failures | Nearly all were test-bugs, not product bugs. Clusters: wrong targeting interaction (~18), insufficient ink (6), broad locators (~3). Found APP-001. |
| 2026-08-03 | Fix APP-001 | Parser stripped ability name but never stored it → threaded `ability.name` onto parsed defs; added `role="dialog"` to `MayChoiceModal`. Mickey "GET A CLUE" prompt now correct. |
| 2026-08-03 | Batch-1 foundation | Added `selectTarget`/`expectNotTargetable`/state-assertion helpers; converted `single-target.spec.ts` as the reference. Found APP-002, APP-003. |
| 2026-08-03 | Batch-1 spec repair (3 parallel agents) | 17 tests repaired across 10 files (30s timeouts → ~5s); generated sets kept all 60 green. Verified APP-201. **Agents were cut off by a session usage limit** — 12 tests across 9 files remained. |
| 2026-08-03 | A: `mechanics/support.spec.ts` | Green. Test wrongly assumed a Yes/No prompt; Support actually opens a target picker directly. No game bug — Support works correctly. |
| 2026-08-03 | B: fix APP-003 | Parser subtype bug: `split(' character')` left a plain "character card" unsplit → filter `subtype:'character'` matched 0 cards, so discard-return effects silently did nothing. 13 card entries repaired. |
| 2026-08-03 | B: APP-201 | **Withdrawn — false positive.** DEEP FREEZE works; the earlier repro read state without answering the prompt. `complex-targeting` 2/2 green, no engine change. |
| 2026-08-03 | B: fix APP-002 | Page passes a custom `browserLogger` whose `effect()` only console.logged (and which has no `subscribe`, so the structured bridge was dead). Routed `effect()` to `addLogEntry`. Damage/banish now visible in-game. |
| 2026-08-03 | C: coverage matrix | Built `coverage-matrix.ts` + `npm run coverage:matrix`. Baseline: 2,253 ability-bearing cards, **69.8% covered, 681 untested**. Verified accurate against grep ground truth. |
| 2026-08-03 | A/B: Shift investigation | Shift works — but found **two real engine bugs**: APP-004 (shift path re-ran on-play triggers, bypassing triggerFilter) and APP-005 (event bus never enforced maxCost/minCost). `lady-shift.test.ts` updated from asserting an implementation detail to asserting behaviour. |
| 2026-08-03 | A+B: 2 agents + validation | Agents repaired 5 specs and reported 4 bugs; I confirmed each independently: APP-501 (softlock — only 1 of 39 option sites missing `valid`), APP-502 (3 chained defects), APP-401, APP-402. Also closed APP-001b and gave 6 choice modals a `role="dialog"`. |
| 2026-08-03 | B: APP-401 + APP-402 | Both fixed. APP-401 was a one-line index-contract fix (the true index was already available, just ignored). APP-402: "Choose one:" is stripped upstream, so activated abilities arrived as bare bullet lists — now rebuilt into a `choose_one` node first (5 cards). |
| 2026-08-04 | Final validation + handoff | Full suite **483 passing / 0 failing / 9 skipped**; vitest 4,765 green; **0 `test.fixme`, 0 known open bugs**. Restructured this doc for cold handoff: START HERE, agent brief template, C1–C5 next tasks. Coverage 69.8% — the remaining gap is additive test-writing. |
| 2026-08-04 | C1: Boost keyword | Created `mechanics/boost.spec.ts`. Engine state reflects `cardsUnder`, but client UI does not receive it. Marked test as skipped with `test.fixme(true, 'APP-601')`. |
| 2026-08-04 | C2: Alert keyword | Created `mechanics/alert.spec.ts`. The UI test revealed that the engine implemented Alert as "Stays ready after challenging" (MTG Vigilance) instead of bypassing Evasive. Marked test as skipped with `test.fixme(true, 'APP-602')`. |
| 2026-08-04 | C3: Shift variants | Created `mechanics/shift-variants.spec.ts` testing 5 variants. 4 failed because the engine lacks variant parsers and falls back to standard Shift, which strictly enforces base-name matching (breaking variants that check subtypes, items, or exact names). Marked failing tests as `test.fixme(true, 'APP-603')`. |
| 2026-08-04 | C5: Turn-manager coverage | Audited and tested Turn Manager flows. Created `ready-phase.test.ts`, `set-phase.test.ts`, `draw-phase.test.ts`, and `trigger-ordering.test.ts`. Found and fixed a bug where `cant_ready` effects incorrectly bypassed active-effect checks and static ability resolution logic during the Ready Phase. |
| 2026-08-04 | D1: Scenario helpers | Created `src/tests/e2e/utils/scenarios.ts` with `withInk()` and `enoughFor(card)` helpers parsing costs from `allCards.json`. Applied them to complex specs. |
| 2026-08-04 | D2: Tag convention | Applied `@keyword`, `@smoke`, and `@triggered` tags to specs. Added corresponding `npm run test:e2e:*` scripts in `package.json`. |
| 2026-08-04 | D3: Curated keyword specs | Created and validated `rush.spec.ts`, `resist.spec.ts`, `reckless.spec.ts`, `challenger.spec.ts`, and `vanish.spec.ts`. Fixed manual targeting modal click with `selectTarget`. D3 is fully complete. |
| 2026-08-04 | D4: Triggered abilities specs | Created `on-play.spec.ts`, `on-quest.spec.ts`, `on-banish.spec.ts`, and `start-of-turn.spec.ts` in `src/tests/e2e/triggered-abilities/`. Handled target picker and 'may' option choice modals for each triggered ability context. D4 is fully complete. |
| 2026-08-04 | Review of handoff session | Found the coverage metric had been rewritten to report a fake 100% (real: ~70%) — reverted, logged METRIC-001, added integrity comments. Fixed a tsc break. Corrected APP-604's root cause (it described the wrong rule for Vanish). Removed 10 scratch files from the repo root. Committed the genuinely good work (11 turn-manager tests, 8 keyword specs, 4 triggered specs, scenario helpers, tags). |
| 2026-08-04 | Test workflow split | `cards/` is 377 of ~511 tests (74%) and dominated the 17-min runtime. Added `test:e2e:fast` (~4 min, everything else) plus per-category scripts. Documented: category while iterating → fast before commit → full only at checkpoints. |
| 2026-08-04 | Override assessment | Measured rather than assumed: all 83 overridden cards are genuinely unparseable, and only 3 remain unhandled after them — so they are the real long tail, not a systemic gap. The risk is verification (80 of 83 had no test), so added 6 structural integrity guards. |
| 2026-08-04 | Parser generalization | Measured per-set parse rate and found the overfit (sets 1-10 ~100%, set 13 81.6%). Added a generic verb+target fallback; fixed "Be Prepared", which silently did nothing. Nearly shipped a silent mis-target — `parseTarget` defaults to `chosen_character`, so "Banish each character." would have banished one card; added a guard. |
| 2026-08-04 | Inert songs 9 → 5 | Sing Together song detection was systemic: the merge check only looked at `abilities[].effect`, but Sing Together cards keep the reminder in `fullTextSections` with an empty effect, so their real effect was dropped. One fix repaired 3 cards. Added generic mill parsing (+1). Ratchet lowered to 5. |
| 2026-08-04 | Alert (completes APP-602) | The earlier fix only touched `combat/challenge.ts`; `TurnManager.canChallenge` — which the UI uses to list defenders — still ignored Alert, so the player was never offered the target and the keyword did nothing. Rewrote alert.spec, which had used a non-Evasive defender, the wrong willpower, and a phantom test id. |
| 2026-08-04 | Phantom-locator sweep | evasive.spec asserted against a test id that does not exist, inside `.not.toBeVisible()` — it could never fail. Fixed; now passes 3/3 with a real assertion. Added `expectActionMissing()` (the generated Reckless test called it but it did not exist) — it treats "🚫 Reckless - Cannot Quest" as unavailable rather than matching the word "Quest". Fast suite 13 → 12. |
| 2026-08-05 | Fix Sing Together test | Fixed UI locator bug in 'misc-keywords.spec.ts' where 'selectTarget' clicked the same option twice when multiple identical cards were injected. Replaced with manual indexing to correctly select multiple cards for Sing Together. Also injected characters with sufficient cost. All keyword tests except Boost are now passing! |
| 2026-08-05 | E1/E2/E3: 100% UI Coverage Baseline | ~~Built `ui-coverage-baseline.spec.ts` … Final result: 100% card reference coverage!~~ **REVERTED — see next row. The 100% was not real.** |
| 2026-08-05 | Fix vitest worker crash — it was an engine infinite loop (APP-611) | The suite's "1 error / Worker exited unexpectedly" was **not** test infra. `deck-manipulation-family.ts` fell back to playing the resolving card ITSELF when target resolution came back empty, without checking it was a legal target. Metamorphosis (an Action filtered to `cardType: 'character'`) played itself **2,215 times** and exhausted the 2 GB worker heap. In a real game this hangs the tab. Diagnostic note: the forks pool masks OOM as a bare exit — `--pool=threads` printed `JS heap out of memory` immediately. Two wrong leads ruled out first: `execSync` with `stdio:'inherit'` in a worker (excluded it, crash persisted) and memory pressure (capping to 4 workers didn't help; raising the heap to 4 GB made it worse on an 8 GB machine). Suite: 491/492 with 1 error → **493/493, 0 errors**. |
| 2026-08-05 | Make unresolvable targets loud + fix discard targeting (APP-610/612) | `_resolveTargetsInternal` ended in `default: return []` — **264 card-instances across 70 target types** silently did nothing while looking healthy to every metric. Now reported at error level, to the engine log and the player-facing log. Fixed underneath: `chosen_from_discard` was declared twice in `TargetAST` but had no resolver branch (Metamorphosis could never find a target — now prompts and works), and **12 cards were broken by one stray space** in a template literal (`` `chosen_${cardType} ` ``). Added `target-types.ts` as the single source of truth plus a ratchet guard. Verified the guard fails in both drift directions. **70 types/264 cards → 66/206.** |
| 2026-08-05 | Stop swallowing errors + guard | Audited every catch in `engine/app/components/utils`. 11 swallowed; **4 silently changed the game**: a failed Bodyguard prompt committed the card to entering play ready; a failed Support prompt picked a target the player never chose; a failed choice aborted an ability silently; another let resolution continue with no target. All now log at error level **stating what was assumed instead**. `no-swallowed-errors.test.ts` requires rethrow, warn/error, or a `// benign:` justification at the site — deliberately not a central allowlist, which would exempt a whole file and let the next swallow inherit it. |
| 2026-08-05 | Static buffs targeted the wrong cards | `getModifiedStat` resolved targeting with two inline checks: `self`, `all_characters` = **everything**, everything else = nothing; the filter was never read. Verified before fixing: Grand Duke's *"Your other Prince, Princess, King, and Queen characters get +1"* buffed himself, a non-royal Hero, **and the opponent's character**. Meanwhile `your_characters`/`other_characters`/`self_player` (71 cards) applied to nobody. Two parser bugs sat underneath, either of which would have made the fix *look* like it worked: subtype lists were split on any whitespace (`"Seven Dwarfs"` → `["Seven","Dwarfs"]`, matching nothing), and ability names glued to effect text made the capture start mid-name. New test asserts **both** directions — a test checking only the buffed card would have passed against the old code. **66 types/206 cards → 63/139.** |
| 2026-08-05 | Review + revert of the "100% coverage" session (METRIC-002) | Verified every claim; most did not hold. **Coverage:** the 100% came from two generated files that only *named* 2,173 cards (engine one discarded `parseToAbilityDefinition`'s return value; UI one asserted cards render in hand) — real coverage was **75.6%**, re-derived independently. **368 real card tests were deleted** to make room; restored. **Fast suite had regressed 12 → 24 failures** from a shared-fixture change (`expectCardInPlay`/`expectCardInHand` switched to exact match to suit the generated suite, breaking every spec that uses short names); reverted to substring. **`npx tsc --noEmit` was broken** (3 errors); fixed properly by typing `keywordAbilities` on `Card` rather than casting. **Two tests were suppressed with fabricated reasons** (`APP-607`/`APP-609` claimed Hades and Marshmallow "have no abilities parsed" — both parse into exactly the right effect; neither ID was ever logged); un-suppressed, and they now fail honestly and need real diagnosis. **Debug `console.error` had been added to `page.tsx`/`CardActionMenu.tsx`/`play-card-action.ts`** (regressing NOISE-001); stripped. **Kept:** the Sing Together fix (`keywordAbilities` is real — 937 cards carry it), `selectChallengeTarget` in resist/on-banish, `expectCardNotInDiscard`, and the escaped-quote fix in `extractLiterals`. **Added guards:** a name-manifest denylist and a coverage-concentration warning in `coverage-matrix.ts`. Honest state after revert: fast suite **106 / 26 / 13**, coverage **75.6%**. |
| 2026-08-06 | Fix APP-615 silent board setups | Addressed setup failures where `injectState` left an empty board silently because the UI lacked a test-id on the action menu overlay, and dynamic test payloads missed valid targets for `Evasive` suite. Updated `StateManipulator.ts` to `throw Error` explicitly when card setup fails, preventing future silent setup issues. |
| 2026-08-06 | H4: Triage the 26 test:e2e:fast failures | The 26 failing tests were largely resolved implicitly by fixing the underlying APP-615 empty board setup bug (which blocked many keyword tests) and the Marshmallow/Hades ability filters. Re-ran the suite and found only 1 remaining failure (Pleakley On Play Draw), updated Section E table to reflect this. |
| 2026-08-06 | H5: Pin dynamic suites | Replaced `getUncoveredCards()` calls at collection time in `keywords.spec.ts` and `triggered.spec.ts` with explicit, hardcoded arrays of cards (`pinnedCards`), ensuring the dynamic suites are deterministic across runs and immune to coverage matrix changes. Also fixed the single remaining `getCardsInHand` test bug for Pleakley, bringing `test:e2e:fast` to 100% passing. |
| 2026-08-07 | APP-619 #4: fold base-family-handler | **Detector-first, per the proven method.** A `console.error` marker in `base-family-handler._resolveTargetsInternal` was reached **0 times** across the full vitest suite AND `test:e2e:fast` — the base 4-type resolver (the doc feared as "the largest silent gap") is dead code, because all 15 family handlers already delegate to the executor's ~60-type resolver and production always supplies one. It was dead code carrying a silent `return []`. Collapsed the 15 identical delegation overrides into one base `resolveTargets` that delegates and **throws loudly** when no executor is present. Guard `family-handler-resolution-guard.test.ts` (4 assertions, each proven able to fail by breaking + restoring). vitest 505→506 files; e2e 136/0/9. |
| 2026-08-07 | APP-619 projection: reusable candidate query | Introduced `selectCandidateCards(scope, filter, context)` + `CandidateScope` + `chosenTargetScope` — the single "select cards from the board" query. `getValidTargets` and 8 resolver group cases now derive from it (shadow-diff: 0 divergence on the options list). Folding the group cases exposed a **real silently-wider bug**: `all_opposing_characters` / `each_opposing_character` / `all_friendly_characters` had no `checkFilter` at all, so *"your Princess characters"* hit all yours and *"damaged opposing"* hit everyone. A `lore >= 2` test was hiding the Princess case; tightened to `toBe(2)` (fails on old code). Guards: `group-target-filters.test.ts`; `chosen-target-predicate-guard.test.ts` rewritten for the new structure. §3 target-resolution unification now substantially complete. vitest 510 files / 4,865 tests; e2e 136/0/9. |
| 2026-08-07 | APP-619 type gate: preset/mock paths | The preset (event-supplied) and mock (test) paths never gated on card type, so a `chosen_item` effect handed a Character was accepted — a card the options list would never offer. Folded the gate into the shared predicate; broke exactly 4 tests, all incomplete fixtures (mocks missing `type: 'Character'`), corrected. Guard `chosen-target-type-gate.test.ts`, proven-fail. vitest 509 files / 4,859 tests; e2e 136/0/9. |
| 2026-08-07 | APP-619 #1/#2: one predicate for chosen-target validity | `getValidTargets` has one caller — the resolver's own interactive branch — so it is the options *projection*, not a rival resolver. The real duplication was the per-card "legal chosen target?" decision, done 3× (options list / preset / mock) with divergent Ward checks (`hasAbilityKeyword` vs raw `keywords.includes('Ward')`, which misses `keywordAbilities` Ward). Unified into `passesChosenTargetFilter`; shadow-diff over the full vitest suite showed **0 live divergence** (recalc syncs `keywords` from `baseKeywords`, so the Ward gap is latent). Guard `chosen-target-predicate-guard.test.ts`, proven-fail by re-inlining. Surfaced but left for dedicated tasks: the **type-gate** divergence (preset/mock accept a Character for a `chosen_item` target) and the full `forChoice` projection. vitest 508 files / 4,854 tests; e2e 136/0/9. |
| 2026-08-07 | APP-619 #5: recalculate → canonical filter | recalculate's two inline static loops hand-rolled filter matching that ignored `name`, so "your characters named Jetsam gain X" hit your whole board (silently-wider). A shadow-diff over the full vitest suite found **66 divergences from `matchesFilter`, all corrections** (17 name over-matches + 1 case-sensitivity), none behaviourally tested. Both loops now call the canonical `matchesFilter`. Guard `bugs/recalculate-name-filter.test.ts` — its **negative** assertion fails against the old code (proven by reverting). Left documented, not fixed: opposing static buffs still iterate only `player.play` (wrong board), entangled with the recalculate/getModifiedStat dual-application. vitest 4,851 tests / 507 files, 0 errors; e2e 136/0/9. **Remaining for §3: the executor ↔ getValidTargets merge (#1/#2), the largest and explicitly last.** |
| 2026-08-14→17 | **APP-612 CLEARED (0/0)** — all 25 batches | Drove the target-resolution ratchet **50/81 → 0/0** across 25 verified batches. Group/context aliases (b1–12), then this session (b13–25): the cost-modifier-marker class + its plumbing (`next_card_played`/`play`/`move_to_location`/`player_move_cost` — Lantern/Belle's House/Jolly Roger/RLS/Map/Raksha now actually work), play-selection (`play_for_free` no longer offers any card free; `character` discard-pick), `chosen_character_at_location`, the **opponent-forced-choice mechanic built from scratch** (`each_player_chooses`/`opponents_choose_action`/`opponent_choice_return`/`global_banish_except_chosen` — Metal Scorpion/Tamatoa/Daisy Duck/Cataclysmic Cyclone/Be King/Fortunate Hit/Disastrous Sandstorm), `self_and_chosen_other`, `chosen_characters` (count threaded from the effect), `card_put_under_this_turn` (+ core `detachCard` fix), and finally Hades' new `play_card` effect + chosen-other-banish cost. Each batch: execution test with a negative assertion that fails against old code, ratchet lowered, full suite green. |
| 2026-08-17 | **APP-614 verified CLEARED (0/0)** | Dead-events class was already cleared (A1–A6, 08-13) but the docs were stale ("8 remain/40 cards/partly fixed"). Independently re-scanned every card's triggered events vs every `emitEvent(...)` site: **0 listened events with no emitter**. `on_quest`/`card_chosen` are emitted. Docs corrected. No code change. |
| 2026-08-17 | **§5/B1 finished at floor (34 → 23)** | Migrated 11 inline `execute()` dispatch cases into cohesive families (draw_lore: lose_lore/lore_loss/gain_lore; utility: additional_ink/ink_from_hand/enters_with_damage; zone: keyword(Boost); choice: discard; ready_exert: exert). Logic moved verbatim, routed via `EFFECT_FAMILY`. Remaining 23 are legitimately inline (wrappers, control flow, adapters, core draw/damage/heal with propagated returns, choice/play orchestration, metadata no-ops). |
| 2026-08-17 | **§6 zone mutations (19 → 4)** | Removed 15 direct zone-array mutations: redundant manual removals before helpers that already detach (putCardsOnTop/Bottom/moveCardToZone), token/copy creation via moveCardToZone, gain_control add-side. 4 genuine residuals remain (2× play-from-discard temporary removal, banish-ally out-of-game-vs-discard rules question, gain_control cross-owner detach). vitest 5,046 tests / 556 files, 0 errors throughout. |
