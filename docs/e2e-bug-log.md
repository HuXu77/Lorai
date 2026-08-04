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

Triage of the 37 baseline e2e failures is complete at the **cluster** level (representatives
snapshot-verified; a few individual specs still need per-test confirmation — see worklist).

| Classification | Count | Notes |
|----------------|------:|-------|
| **test-bug** — wrong targeting interaction (board-click vs modal picker) | ~18 | app targeting works; tests drive it wrong — **repaired** |
| **test-bug** — insufficient ink / wrong card-cost assumption | 6 | auto-flagged by fixture — **repaired** |
| **test-bug** — over-broad locator (strict-mode violation) | ~3 | matches ability badge + modal — **repaired** |
| **app-bug — FIXED** | 1 | APP-001 ability name in "may" prompts |
| **app-bug — OPEN (verified)** | 4 | APP-003, APP-201 (effects don't fire); APP-002, APP-001b (UX) |

### Batch-1 outcome (spec repair)
17 previously-failing tests across 10 spec files repaired and now green (runtimes dropped from
30s timeouts to ~5s); 4 tests marked `test.fixme` against verified engine bugs. The generated
set files kept all 60 tests passing (3 fixed, 57 unaffected).

**Headline: the app looks healthy.** The overwhelming majority of failures are test-quality
issues, not product defects. Snapshots show the engine/UI producing *correct* prompts,
targeting modals, and disabled-when-unaffordable buttons — the tests simply assert against
the wrong interaction or wrong data. One genuine UI gap is a candidate app-bug (below).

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

## TEST-001 — Specs inject too little ink (wrong card-cost assumptions)  · test-bug
- **Layer/Type:** test · Status: **confirmed** (auto-flagged by fixture)
- Specs inject N ink for a card they assume costs N, but the real cost is higher, so the UI
  correctly disables the Play button (`▶️ Need N More ◆`) and the on-play flow never starts.
  **The engine is correct.**
- **Affected (6):** `optional-prompts.spec.ts:15,43` (Maleficent - Sorceress — real cost **3**,
  commented "Cost 2"); `multi-target.spec.ts:12,44` + `modals/complex-targeting.spec.ts:13`
  (Elsa - Spirit of Winter); `conditional-prompts.spec.ts:41` (World's Greatest Criminal Mind).
- **Mitigation shipped:** `playCardFromHand` fails fast with a clear "Need N More" diagnostic.
- **Fix:** add a `withInk(enoughFor(card))` scenario helper (Phase 1 `scenarios.ts`) that
  auto-injects ready ink ≥ real cost; repair each setup. **Batch: "ability-prompt spec repair".**

## TEST-002 — Specs use board-click for target selection; UI uses a modal target picker  · test-bug
- **Layer/Type:** test · Status: **confirmed via snapshot** (dominant cluster, ~18 tests)
- **Evidence:** `single-target.spec.ts:12` plays "Smash" (Deal 3 damage). Snapshot shows the
  app renders a correct modal — heading *"Choose a character (Smash) — Deal 3 damage to chosen
  character"*, a clickable target option *"Mickey Mouse - True Friend"*, and a disabled
  *"Select a target"* confirm. The test instead calls `clickCardInPlay(target)` (clicks the
  board card, which is covered by the modal overlay) → 30s click timeout. **App targeting works.**
- **Affected (confirmed + high-confidence):** `single-target.spec.ts:12,38,74`,
  `conditional-prompts.spec.ts:12`, `modal-choices.spec.ts:12,45`, `cascading-choices.spec.ts:12,50`,
  `board-state-variations.spec.ts` (Banish/Exert/Heal/Ready/Return/Lore-loss/Inkwell — 7),
  `complex-targeting.spec.ts:88`, `optional-prompts.spec.ts:67`.
- **Fix:** add `GamePage.selectTarget(name)` = `selectModalOption(name)` + `confirmModal()`
  (the fixture already has `selectModalOption`); replace `clickCardInPlay`-for-targeting usages.
  **Batch: "modal-targeting spec repair" (mechanical, one agent).**

## TEST-003 — Over-broad `getByText` locators (strict-mode violations)  · test-bug
- **Layer/Type:** test · Status: **confirmed**
- `getByText(/X/i)` matches both the card's on-board ability-text badge and the modal, so
  Playwright strict mode throws. Scope the locator to the modal/dialog.
- **Affected:** `mechanics/support.spec.ts:46` (`/Support/i`), `modals/choose-effect.spec.ts`
  + `mechanics/evasive.spec.ts` (`/Deal N damage.*without Evasive/i`).
- **Fix:** `modal.getByText(...)` instead of `page.getByText(...)`. **Batch: with TEST-002.**

## APP-001 — Optional-effect prompt omitted the ability name  · app-bug · ✅ FIXED (simple "may")
- **Layer/Type:** engine (parser) + ui · Status: **fixed for the simple-`may` path**
- **Product decision (from user):** show the ability name as a reference; the ability *text*
  is the important part (already shown).
- **Root cause:** `parseToAbilityDefinition` stripped the ability name (e.g. "GET A CLUE") from
  the text but never stored it, so `context.abilityName` was empty and `MayChoiceModal` (which
  already renders `choice.source.abilityName`) had nothing to show.
- **Fix:** thread `ability.name` through the parser onto each parsed def's `abilityName`
  (`src/engine/ability-parser.ts`); add `role="dialog"`/`aria-modal` to `MayChoiceModal`.
  Verified: `prompt-text.spec.ts:11` (Mickey "GET A CLUE") now passes; parser+executor unit
  suites green (3053 tests).

## APP-003 — Song/Action "return from discard" effect never executes on play  · app-bug
- **Layer/Type:** engine (parser + action execution) · Status: **open — real bug**
- **Evidence (state diagnostic):** play "Part of Your World" (Action, cost 3) with
  "Stitch - New Dog" in discard → after play: `pendingChoice = null`, hand empty, Stitch
  still in discard (song added on top). The "Return a character card from your discard to
  your hand" effect produced **nothing** — no picker, no return.
- **Root cause:** `parseToAbilityDefinition("Part of Your World")` classifies the song's main
  effect as **`type: "activated"`** (and emits a duplicated `return_from_discard`). Playing
  the Action doesn't run "activated" effects, so the recursion never fires. The effect lives in
  `fullTextSections[1]` ("Return a character card…"); the song-section parsing mis-tags it.
- **Repro tests:** `single-target.spec.ts:66` and `modals/target-card-in-discard.spec.ts:13`
  (both `test.fixme`). Independently reproduced twice, via different specs.
- **Batch: engine bug-fix (song/action effect classification + execution).** Likely affects
  other songs whose effect is in `fullTextSections`.

## APP-201 — "Exert up to N chosen characters" on-play effect never fires  · app-bug
- **Layer/Type:** engine (executor / on-play trigger) · Status: **open — verified**
- **Card:** Elsa - Spirit of Winter (cost 8). **DEEP FREEZE:** "When you play this character,
  exert up to 2 chosen characters. They can't ready at the start of their next turn."
- **Verified repro (engine state):** inject Elsa in hand + 8 ink; opponent has two READY
  characters (Mickey Mouse - True Friend, Goofy - Musketeer). Play Elsa →
  `pendingChoice = null`, both opposing characters still `ready: true`, Elsa in play.
  **The effect produces no target choice and exerts nothing.**
- Note the "up to N" (optional-count) targeting shape — likely the same class of bug as other
  "up to X" effects; check `multi-target` behaviour when fixing.
- **Repro tests:** `modals/complex-targeting.spec.ts:14,59` (both `test.fixme`).
- **Batch: engine bug-fix (on-play "exert up to N chosen" effects).**

## APP-002 — Damage / banish events not recorded in the player-facing game log  · app-bug (minor UX)
- **Layer/Type:** ui/logging · Status: **open (low severity)**
- After Smash deals 3 damage and banishes a character, the visible game log shows only
  "Smash played!" / "You Played Action Smash". The engine logs "💥 Dealt 3 damage to …" via
  `turnManager.logger.info` (executor.ts:1317) but it doesn't reach the UI log panel. Players
  can't see damage/banish/heal outcomes in the log.
- **Impact on tests:** log-text assertions for effects are unreliable; prefer engine-state
  assertions (`expectCardNotInPlay`, `expectCardInDiscardState`) added to the fixture.
- **Batch: UI logging (route effect logs to the game log).**

## APP-001b — Ability name not shown in compound-optional / choose-one prompts  · app-bug (follow-up)
- **Layer/Type:** ui · Status: **open**
- The **compound** "may draw, then discard" prompt (Bobby Zimuruski "SO CHEESY",
  `prompt-text.spec.ts:47`) and the **"Choose one"** prompt (Tug-of-War, `:82`) route through
  different components (not `MayChoiceModal`) that don't surface the ability name or the
  "Optional Effect" treatment. `context.abilityName` is now populated (APP-001), so this is
  wiring: pass it into `ChoiceModal`/`ModalChoice` and the executor prompt-builders
  (`executor.ts:~1244`). Blocks `prompt-text.spec.ts:47,82`.
- **Batch: "optional-prompt UX unification" (one agent).**

---

## Needs per-test confirmation (worklist)

Likely TEST-002-style interaction mismatches, not yet snapshot-verified individually. Re-run
with `--workers=1`, read `test-results/<dir>/error-context.md`, classify into an entry above.

- [ ] `abilities/inkwell.spec.ts:8` — Fishbone Quill (activated ink ability)
- [ ] `modals/scry.spec.ts:15`, `modals/rearrange-hand.spec.ts:13` — deck-manipulation modals
- [ ] `modals/target-card-in-discard.spec.ts:13` — return-from-discard picker
- [ ] `cards/complex/stitch-rock-star.spec.ts:12`, `mechanics/shift.spec.ts:4` — Shift flow
- [ ] `cards/generated/{set1-amber,set2-amber,set2-amethyst}.spec.ts` — "Basic Play" (Ariel /
      Snow White / Merlin) — likely on-play prompt needing target selection
- [ ] `abilities/challenge.spec.ts` (Cursed Merfolk discard-on-challenge) — verify trigger fires

## NOISE-002 — Fixture play-button locator ambiguity (fixed)
- Clicking a card opens a detail `role="dialog"` **and** leaves an inline board "▶ PLAY" button;
  a broad `/Play/` match hit the covered inline one → 30s timeout. `playCardFromHand` now scopes
  to the dialog. Keep this in mind when writing new interaction helpers.
