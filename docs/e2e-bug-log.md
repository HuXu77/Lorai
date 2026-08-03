# Bug & Issue Log

Living triage doc for the "prove every ability works" effort. Every real issue found
while building the test suite goes here — classified by **layer** and **type** so batches
can be handed to separate agents.

**Layers:** `engine` (parser/executor) · `turn-manager` · `ui` (React components) ·
`devtools` (StateManipulator / debug API) · `test` (spec/fixture authoring, not a product bug).

**Type:** `app-bug` (product misbehaves) · `test-bug` (bad assumption/stale spec) ·
`infra` (harness/config) · `noise` (logging/DX).

**Status:** `open` · `investigating` · `batched` (assigned to an agent batch) · `fixed` · `wontfix`.

> Rule: document, don't fix inline (unless trivial). Root-cause enough to classify layer +
> type so triage and agent assignment are reliable.

---

## Summary counts

| Layer | app-bug | test-bug | infra | noise |
|-------|--------:|---------:|------:|------:|
| infra/config | — | — | 1 | — |
| devtools | 0 (TBD) | — | — | — |
| ui | 0 (TBD) | — | — | 1 |
| test | — | ≥1 (cluster TBD) | — | — |

_Most of the 37 baseline failures are un-triaged; counts update as each is classified._

---

## INFRA-001 — Playwright collected vitest specs; full e2e suite un-runnable  ✅ fixed
- **Layer/Type:** infra · Status: **fixed** (this branch)
- `playwright.config.ts` `testDir: './src/tests'` collected `.spec.ts` vitest files → collection
  crashed (`describe is not defined`). Scoped `testDir` to `./src/tests/e2e`; relocated 4 keyword
  specs into `e2e/mechanics/`; renamed 2 vitest files to `.test.ts`.
- **Evidence:** baseline could not run before; runs now (446/37/9). See `e2e-baseline.md`.

## NOISE-001 — Debug logging emitted via `console.error`
- **Layer/Type:** ui/engine · `noise` · Status: **open**
- `[DEBUG-FLOW]`, `[DEBUG-PARSER]`, `[DEBUG-EVENTBUS]` messages are logged through
  `console.error`, so they surface as errors and flood any error-level log capture. Should be
  `console.debug`/gated. Fixture already filters non-error logs behind `VERBOSE_E2E`, but the
  underlying app misuse remains.
- **Fix sketch:** route debug logs through a leveled logger; keep `console.error` for real errors.
- **Suggested batch:** DX/cleanup (low priority).

## TEST-001 — Ability-prompt specs inject too little ink (wrong card-cost assumptions)
- **Layer/Type:** test · `test-bug` · Status: **investigating** (1 confirmed, cluster suspected)
- **Confirmed:** `ability-prompts/optional-prompts.spec.ts:15` injects 2 ink for "Maleficent -
  Sorceress" commented "Cost 2"; real cost is **3** (`allCards.json`). Play button correctly
  disabled → on-play modal never appears → timeout. **App is correct.**
- **Hypothesis:** a large share of the 20 `ability-prompts` + 9 `modals` failures share this
  shape (card can't be paid for → prompt never appears). Confirm per-test.
- **Mitigation shipped:** `playCardFromHand` now fails fast with a clear "Need N More"
  diagnostic, so re-running the cluster self-classifies test-bug vs app-bug.
- **Fix sketch:** add a scenario helper that auto-injects ready ink ≥ card cost (Phase 1
  `scenarios.ts`), then repair each spec's setup. Re-run to separate any residual app-bugs.
- **Suggested batch:** "ability-prompt spec repair" (one agent, mechanical).

---

## Un-triaged baseline failures (worklist)

Re-run each with `--workers=1` and the hardened fixture; classify into an entry above.
Priority order: anything NOT explained by TEST-001 is a candidate `app-bug`.

- [ ] `ability-prompts/board-state-variations.spec.ts` (6) — parametrized effect handlers
- [ ] `ability-prompts/single-target.spec.ts` (3)
- [ ] `ability-prompts/optional-prompts.spec.ts` (3) — 1 is TEST-001
- [ ] `ability-prompts/{multi-target,modal-choices,conditional-prompts,cascading-choices}.spec.ts` (2 ea)
- [ ] `modals/prompt-text.spec.ts` (3) — some fast asserts (likely app/text bugs, not ink)
- [ ] `modals/complex-targeting.spec.ts` (2)
- [ ] `modals/{target-card-in-discard,scry,rearrange-hand,choose-effect}.spec.ts` (1 ea)
- [ ] `mechanics/support.spec.ts` (1) — TEST: strict-mode locator `getByText(/Support/i)` matches 2 els
- [ ] `mechanics/shift.spec.ts` (1) — pre-existing; fails on original fixture too
- [ ] `mechanics/evasive.spec.ts` — TEST: strict-mode locator (`/Deal N damage.*without Evasive/i`)
- [ ] `cards/generated/{set1-amber,set2-amber,set2-amethyst}.spec.ts` (1 ea)
- [ ] `cards/complex/stitch-rock-star.spec.ts` (1)
- [ ] `abilities/inkwell.spec.ts` (1) — Fishbone Quill ink flow
- [ ] `abilities/challenge.spec.ts` (1) — Cursed Merfolk discard-on-challenge trigger

### Fast-fail (assertion, not timeout) → look here first for real app-bugs
These failed in <12s (assertion, not a 30s timeout), so the flow ran but produced the wrong
result — higher chance of a genuine app-bug than the timeout cluster:
`multi-target` (8.6s), `conditional-prompts:41` (8.6s), `optional-prompts:43` (8.5s),
`complex-targeting:13` (9.7s), `prompt-text` (×3, ~9s), `choose-effect` (5.9s), `scry` (10.7s),
`target-card-in-discard` (10.9s), `support` (3.8s).
