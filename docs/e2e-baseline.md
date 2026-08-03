# E2E Baseline — `test/e2e-suite-buildout`

Snapshot of the Playwright UI suite taken at the start of the test-suite buildout,
**after** fixing test collection (see below) but **before** any triage/fixes.

- Date: 2026-08-03
- Command: `npx playwright test --workers=4` (chromium, dev server auto-started)
- Result: **446 passed / 37 failed / 9 skipped** (492 total, ~17 min wall)

## Critical fix that made this baseline possible

Before this branch, `npm run test:e2e` **could not run at all**. `playwright.config.ts`
used `testDir: './src/tests'` + `testMatch: '**/*.spec.ts'`, which collected vitest
`.spec.ts` files (engine unit tests) and errored at collection (`describe is not defined`,
`Vitest cannot be imported in a CommonJS module`). Fixed by scoping `testDir` to
`./src/tests/e2e`. Also:
- Moved 4 stranded-but-valid Playwright keyword specs (`bodyguard`, `evasive`, `singer`,
  `support`) from `src/tests/mechanics/**` into `src/tests/e2e/mechanics/`.
- Renamed 2 vitest-style files (`bugs/show-me-more`, `bugs/tramp-cost-reduction`) from
  `.spec.ts` → `.test.ts` so vitest runs them (they pass).

## Failure clusters (by error signature)

| Count | Signature | Likely meaning |
|------:|-----------|----------------|
| 14 | `locator.click: Test timeout exceeded` | Expected modal/target button never became clickable |
| 12 | `element(s) not found` | Asserted element absent (often the modal that never opened) |
|  6 | `locator.count: … page/context/browser closed` | Timeout cascade in same test (NOT a real page crash) |
|  2 | `strict mode violation` | Test-side locator too broad (`support`, `evasive`) |

**No uncaught JS/page errors occurred in the entire run** — nothing actually crashed the
app. Failures are "expected prompt/modal didn't appear as the test expects," which splits
into *test bugs* (stale assumptions) and *app bugs* (ability truly misbehaves). See the
bug log for classification.

## Confirmed root-cause example (test bug, not app bug)

`ability-prompts/optional-prompts.spec.ts:15` injects 2 ink and comments "Maleficent -
Sorceress (Cost 2)". The card's **real cost is 3** (verified in `allCards.json`), so the UI
correctly disabled the Play button (`▶️ Need 1 More ◆`) and the on-play modal never
appeared → 5s timeout. The engine behaved correctly. This "wrong cost → too little ink →
card unplayable → modal never appears" pattern is the leading hypothesis for much of the
`ability-prompts`/`modals` cluster; confirm per-test during triage.

Mitigation added: `GamePage.playCardFromHand` now detects the disabled "Need N More" button
and throws an instant, descriptive error instead of a 30s timeout — so re-runs self-classify.

## Full failed-test list (37)

Concentrated in interactive prompt flows:

- `ability-prompts/board-state-variations.spec.ts` — 6
- `ability-prompts/single-target.spec.ts` — 3
- `ability-prompts/optional-prompts.spec.ts` — 3
- `ability-prompts/{multi-target,modal-choices,conditional-prompts,cascading-choices}.spec.ts` — 2 each
- `modals/prompt-text.spec.ts` — 3
- `modals/complex-targeting.spec.ts` — 2
- `modals/{target-card-in-discard,scry,rearrange-hand,choose-effect}.spec.ts` — 1 each
- `mechanics/{support,shift}.spec.ts` — 1 each
- `cards/generated/{set1-amber,set2-amber,set2-amethyst}.spec.ts` — 1 each
- `cards/complex/stitch-rock-star.spec.ts` — 1
- `abilities/{inkwell,challenge}.spec.ts` — 1 each

(9 skipped tests are pre-existing intentional skips; not investigated yet.)

## How to reproduce

```bash
npm run test:e2e                 # full suite (~17 min)
npx playwright test <path>:<line> --workers=1   # single test
npx playwright show-report       # HTML report with per-test screenshots/video/trace
```
Set `VERBOSE_E2E=1` to forward all browser console output (default: errors/warnings only).
