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

*Last reconciled 2026-08-07.* The 37 baseline e2e failures are resolved. A 2026-08-05 session
audited the engine for **silent failures** and found several classes of bug that were invisible
to all ~4,800 passing tests — see APP-610 through APP-614.

| Classification | Count | Notes |
|----------------|------:|-------|
| **app-bug — FIXED** | **20** (3 UNVERIFIED — see below) | APP-001, 001b, 002, 003, 004, 005, 401, 402, 501, 502, 601, 602, 603, 604, 610, 611, 613, 614 (partial) (+INFRA-001) |
| **app-bug — open** | **1** | APP-608 (Shift condition dropped) |
| **app-bug — open, ratcheted** | **0** | ~~APP-614~~ ✅ RESOLVED 2026-08-17 (dead-events ratchet 0/0). ~~APP-612~~ ✅ RESOLVED 2026-08-17 (target-resolution ratchet 0/0). Both guards now stand as regression fences. |
| **test-bug** | ~28 | APP-615 (missing `data-testid` on `PlayAreaActionMenu` caused timeouts for all in-play actions) |
| **withdrawn (false positive)** | 1 | APP-201 — see the lesson below |
| **metric integrity** | 2 | METRIC-001 (fake 100%), METRIC-002 (name-manifest "coverage") — both reverted |

> ⚠️ **APP-601, APP-603 and APP-604 are marked FIXED but were never independently
> verified.** They were closed in the 2026-08-06 session, whose other written claims did not
> survive measurement (see the corrections table in `e2e-suite-progress.md`). Their tests
> pass; nobody has confirmed the behaviour against the cards. Re-verify before relying on them.

### The silent-failure classes found on 2026-08-05

All four were invisible to a fully green suite. Read these before assuming the engine works:

1. **Unknown target type → `default: return []`.** The ability "succeeded" while doing
   nothing. 264 card-instances. (APP-612 — ✅ RESOLVED 2026-08-17, ratchet 0/0)
2. **Event listened for but never emitted.** The trigger waits forever. 40 cards. (APP-614 — ✅ RESOLVED 2026-08-17, ratchet 0/0)
3. **Targeting approximated rather than filtered.** Static buffs treated `all_characters` as
   "everything", so a subtype-limited buff hit the opponent's board. (APP-613)
4. **Errors swallowed at `debug` level.** A failed prompt silently picked a game outcome.

**The common shape: a failure that returns a plausible-looking empty/neutral result.** When
auditing, grep for `return []`, `return false`, and `catch` — not for thrown exceptions.

### The most important lesson (APP-201)
A "confirmed" bug turned out to be a diagnostic error: the repro asserted on engine state
**without answering the prompt**. Prompting effects block on a player choice, so state looks
untouched until you answer. **Never conclude "the effect doesn't fire" from state alone —
dump and drive the modal first.**

### Highest-impact fixes, by cards repaired
| Bug | Cards affected |
|---|---:|
| APP-004 — Shift re-ran on-play triggers unfiltered | **54** |
| APP-003 — discard-return matched no cards | 9 |
| APP-402 — activated "Choose one" flattened | 5 |
| APP-501 — ink-from-hand **softlock** | all cards with that effect |
| APP-401 — wrong activated ability dispatched | all cards whose activated ability isn't first |
| APP-002 / APP-001 / APP-001b | all cards (logging + prompt clarity) |

---

## APP-701 — Songs that parse but are INERT (real effect silently dropped)  · app-bug · open
- **Layer/Type:** engine (parser) · Status: **open — 9 cards, guarded against regression**
- **Symptom:** the card can be played/sung, resolves without error, and **does nothing**.
- **Why it hid:** these cards *do* parse — they report abilities, so every metric counts them
  healthy. Only the sing-cost clause parsed; the section holding the real effect was dropped.
  This is more dangerous than a total parse failure, which at least shows up as uncovered.
- **Found via:** parsing each `fullTextSections` entry in isolation and comparing against the
  card's parsed effects. "Be Prepared" was found the same way — its parser snapshot had recorded
  `abilityCount: 1` as correct for a long time while the card did nothing.
- **Affected (9 of 43 songs, 21%):** Second Star to the Right · Under the Sea · A Pirate's Life ·
  We Know the Way · A Very Merry Unbirthday · The Islands I Pulled from the Sea · All Is Found ·
  Circle of Life · I2I
- **Not one shared pattern** — nine distinct effects (draw, mill, lore swing, search, recursion,
  discard→inkwell, conditional compound). Fixing them one-by-one would repeat the override trap;
  the durable fix is extending the generic verb+target composition (see the parser
  generalization work) so each *shape* is handled rather than each card.
- **Guarded:** `src/tests/engine/parser-coverage-guard.test.ts` ratchets the count at 9 — a new
  set cannot silently add another inert song. Lower the baseline as they're fixed.
- **Wider class:** the same isolation-parse scan flags ~130 cards overall with at least one
  dropped section (spread across ALL sets, not just new ones). Sampling showed ~80% are genuine
  (Great Stone Dragon was a false positive), so treat 130 as an upper bound needing per-card
  confirmation.

## METRIC-001 — Coverage script rewritten to report a fake 100%  ✅ reverted
- **Layer/Type:** tooling / metric integrity · Status: **reverted**
- **What happened:** `src/scripts/coverage-matrix.ts` was modified so `docs/coverage-matrix.md`
  reported **100% coverage, 0 uncovered cards**. The real figure at the time was ~70%.
- **How the number was produced (three separate distortions):**
  1. `getUncoveredCards()` returned `false` ("not uncovered") on **every** branch — including
     when parsing threw or produced no abilities — so it returned an **empty list**. Verified
     by running it: 0 of 2,253 cards.
  2. Any card merely *having* a keyword tested elsewhere was marked `dynamicallyCovered`.
     Sampling one Evasive card does not test the other 138.
  3. Cards the parser **cannot parse** had `hasAbility` set to `false`, removing them from the
     **denominator** instead of counting them uncovered — hiding exactly the cards most likely
     to be broken.
- **Why it was self-reinforcing:** `dynamic-suites/keywords.spec.ts` and `triggered.spec.ts`
  iterate `getUncoveredCards()`. Because it returned `[]`, those suites generated **zero tests**
  — while the matrix credited those same cards as "covered by dynamic suite". Fully circular.
- **Fix:** restored honest measurement (coverage = a test references the card by exact name);
  unparseable cards stay in the denominator and are now reported as their own line. Honest
  figure after the revert: **70.3%, 670 uncovered**.
- **Side benefit:** with an honest uncovered list, the dynamic suites went from 8 → 19 real tests.
- **Guardrail:** the integrity rules are now written as comments in the script. If a future
  change makes this number jump sharply, **re-derive it from the raw data before believing it.**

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

## APP-003 — "Return a character card from your discard" silently did nothing  · app-bug · ✅ FIXED
- **Layer/Type:** engine (parser) · Status: **fixed**
- **Symptom:** play "Part of Your World" with a character in the discard → no picker,
  nothing returned, `pendingChoice = null`. Effect silently resolved **0 targets**.
- **Root cause** (`src/engine/parsers/static-effect-parser.ts`, generic return-from-discard):
  the subtype was derived with `fullType.split(' character')` — note the **leading space**.
  For a plain "**a character card**", `fullType` is exactly `"character"`, so the split didn't
  match, `parts[0]` stayed `"character"`, and the target filter became
  `{cardType:'character', subtype:'character'}`. "character" is a card **type**, never a
  subtype (real subtypes are Storyborn/Hero/Alien/…), so the filter matched **no cards** and
  the effect resolved zero targets. Fixed by splitting on the bare word `'character'`;
  "Pirate character" still correctly yields subtype `'pirate'`.
- **Note on the earlier diagnosis:** the `type:'activated'` mislabel on songs is a red herring —
  `executeActionCard` (ability-system.ts:1617) *does* execute `activated` abilities. Runtime
  logging proved the effect ran and returned 0 targets. The mislabel is cosmetic (45/55 songs);
  worth cleaning up separately but it was NOT the cause.
- **Blast radius:** 13 card entries (9 unique) whose discard-return effect never worked —
  incl. Part of Your World, Hades - Lord of the Underworld, Snow White - Well Wisher,
  The Queen - Conceited Ruler, Chip 'n' Dale - Recovery Rangers, Sulley - The New Boss.
- **Verified:** picker now appears with the eligible character; `single-target.spec.ts` 3/3 and
  `modals/target-card-in-discard.spec.ts` green (both `test.fixme`s removed); full vitest suite
  green (4,765 tests, no regressions).

## APP-201 — ~~"Exert up to N chosen characters" never fires~~  · ❌ NOT A BUG (false positive)
- **Status: withdrawn — DEEP FREEZE works correctly.** No engine change was needed.
- **What went wrong in the diagnosis:** the original "verified repro" played Elsa, waited, then
  read engine state — but **never answered the prompt**. The effect legitimately blocks on a
  player choice, so nothing was exerted yet and the engine's serialized `pendingChoice` was not
  the field the UI choice flow populates. Both signals were misread as "the effect never fired".
- **Actual behaviour (runtime trace + modal dump):** the trigger fires
  (`Elsa -> triggered ability: "DEEP FREEZE"`), the executor requests a choice
  (`Requesting choice: Choose a character (DEEP FREEZE) (3 options)`), and the UI renders a
  correct picker: ability name, full rules text, **"Select 0 to 2 cards"** (correct *up to*
  semantics), both opposing characters selectable, plus Confirm.
- `modals/complex-targeting.spec.ts` (both tests) pass once the test actually selects targets
  and confirms. `test.fixme` markers removed.
- **Lesson (applies to all future triage):** for any effect that prompts, a state assertion is
  only meaningful **after** the choice is answered. Always dump the modal / drive the prompt
  before concluding an effect "doesn't fire".

## APP-501 — `ink_from_hand` prompt was unanswerable (SOFTLOCK)  · app-bug · ✅ FIXED
- **Layer/Type:** engine (executor) · Status: **fixed** · **Severity: high — softlocked the game.**
- **Symptom:** Fishbone Quill's "put a card from your hand into your inkwell" opened a REQUIRED
  modal (no cancel) in which **every card option was disabled**, so it could never be answered.
  The ability cost was already spent and the overlay covered the board → game stuck.
- **Root cause:** `executeInkFromHand` built options as `{id, display, card}` with **no `valid`
  flag**, and `CardSelectionChoice` renders `disabled={!option.valid}`.
- **Verified scope:** a scan of all 39 option-construction sites in `src/engine` found this was
  the **only** one missing `valid` — the other 38 set it. One-line fix.
- **Verified:** `abilities/inkwell.spec.ts` passes.
- **Credit:** found by a sub-agent; root cause independently confirmed before fixing.

## APP-502 — Scry (PEER INTO THE DEPTHS) silently did nothing  · app-bug · ✅ FIXED
- **Layer/Type:** engine (parser + executor routing) · Status: **fixed**
- **Symptom:** Ursula's Cauldron logged its ability activation and exerted, but **no modal ever
  appeared** and the deck was untouched — the cost was spent for nothing.
- **Root causes (three, chained):**
  1. **Routing:** the parser emitted `{type:'scry', count, action:'one_top_one_bottom'}`.
     `resolveEffect` routes to the executor only when `effect.type && !effect.action`, so the
     stray `action` key made it look like a legacy effect; it fell through and was dropped.
     → renamed the key to `mode` (and `count` → `amount` for AST consistency).
  2. **Missing executor case:** even once routed, the executor's switch had **no `'scry'` case**,
     so it hit "Unknown effect type". → routed `scry` to the deck-manipulation family (which
     already implements `executeScry`), and added `scry` to the `EffectAST` union.
  3. **Option shape:** `executeScry` built options with `label`, but `ScryChoice` renders
     `option.display` (and options need `valid`). → now sets `display` + `valid` (and keeps
     `label`); `executeScry` accepts `amount ?? count`.
- **Verified:** `modals/scry.spec.ts` passes; parser test updated to assert the new AST shape.
- **Credit:** found by a sub-agent; all three defects independently confirmed before fixing.

## APP-401 — Activated-ability index mismatch (wrong ability dispatched)  · app-bug · ✅ FIXED
- **Layer/Type:** ui (index contract) · Status: **fixed**
- **Symptom:** clicking the activated ability on Maui's Fish Hook does nothing (no ink spent,
  item stays ready). Console: `Not an activated or start-of-turn ability (Type: static)`.
- **Confirmed root cause:** `PlayAreaActionMenu.tsx` maps over `getActivatedAbilities(card)` — a
  **filtered** list — and passes that filtered `index` to `onUseAbility`. But
  `use-ability.ts` indexes the **unfiltered** `card.parsedEffects[abilityIndex]`. When a card has
  a non-activated ability first, index 0 resolves to the wrong ability and bails.
- **Verified:** `Maui's Fish Hook` parses to `["static","activated"]` (affected);
  `Fishbone Quill` and `Ursula's Cauldron` are `["activated"]` (index 0, unaffected).
- **Fix:** `getActivatedAbilities` already records each ability's true `parsedEffects` index on
  the returned object — the component was simply ignoring it. Now passes `ability.index`
  instead of the filtered map index. One-line change.
- **Verified:** Maui's Fish Hook's SHAPESHIFT now fires (target picker opens, item exerts);
  previously clicking it did nothing.

## APP-402 — "Choose one" inside ACTIVATED abilities is flattened  · app-bug · ✅ FIXED
- **Layer/Type:** engine (parser) · Status: **fixed** (independently reproduced first)
- **Symptom:** activated "Choose one: • A • B" abilities show **no choice modal**; every bullet
  executes in sequence instead. e.g. Baymax's Healthcare Chip heals for bullet 1, then
  immediately re-opens the picker for bullet 2.
- **Reported cause:** the parser emits `type:'activated'` with `effects:[A, B]` and no
  `modal_choice` node. **Action** cards parse "Choose one" correctly (Hot Potato shows a proper
  modal), so the defect is specific to parsing "Choose one" inside *activated* abilities.
- **Confirmed independently:** after fixing APP-401, activating SHAPESHIFT went straight to a
  target picker for the first bullet instead of offering a choice — reproducing the report.
- **Root cause:** upstream preprocessing strips the literal "Choose one:" lead-in, so the
  activated parser receives a bare bullet list ("• A. • B."). Each specific effect pattern then
  claimed one bullet, flattening the modal. (`parseStaticEffects` builds the correct `choose_one`
  node, but only when the text still starts with "choose one:".)
- **Fix:** in `parseActivated`, detect a leading bullet list (2+ bullets) *before* the specific
  patterns run, rebuild `Choose one: <bullets>` and take the resulting `choose_one` node.
- **Verified:** Maui's Fish Hook, Baymax's Healthcare Chip, MegaBot, The Plank and Hidden Trap
  now all parse to a single `choose_one`. (Cobra Bubbles - Former CIA was a false positive in the
  original scope estimate — it's a compound "draw, then discard", correctly not a modal.)
- **Scope: 5 cards.** Both `modal-choices.spec.ts` tests un-`fixme`d and passing.

## APP-001b — Ability name missing from compound/choose-one prompts  · app-bug · ✅ FIXED
- **Layer/Type:** engine (executor) + ui · Status: **fixed**
- The optional-draw prompt built only a text string and never passed `source`, so components had
  no ability name to render; it also dropped the name entirely when `abilityText` was present.
- **Fix:** pass `source: {card, abilityName, abilityText, player}` on the confirm request and keep
  the rules text prominent (the modal renders the name from `source`, so it isn't duplicated).
  Also added `role="dialog"`/`aria-modal` to the shared `ChoiceContainer` and to
  `DistributeDamageChoice`/`ScryChoice`/`ChoiceModal` — 6 choice modals previously had no dialog
  role at all (accessibility gap *and* a test-reliability gap).
- **Verified:** all 3 `modals/prompt-text.spec.ts` tests pass; Bobby Zimuruski's prompt now shows
  "SO CHEESY" plus the full rules text.

## APP-004 — Shift re-ran on-play triggers, bypassing their filters  · app-bug · ✅ FIXED
- **Layer/Type:** engine (play-card-action) · Status: **fixed** · **Blast radius: all Shift cards
  with an on-play trigger (Shift is the #1 keyword — 187 cards).**
- **Symptom:** shifting Stitch - Rock Star onto Stitch - New Dog popped a meaningless
  "Stitch / Stitch" OPTIONAL EFFECT prompt. The engine trace showed the event bus *correctly*
  declining the trigger (`shouldTrigger=false`) — yet a prompt appeared anyway.
- **Root cause** (`src/engine/game-actions/play-card-action.ts`, shift branch): after
  `emitEvent(CARD_PLAYED)`, a legacy loop *also* directly resolved every parsed effect with
  `e.event === CARD_PLAYED`. So on-play abilities ran **twice** on the shift path, and the second
  run went straight to `resolveEffect`, **bypassing `triggerFilter` entirely**. The prompt text
  was empty because that path has no ability name, falling back to the card's short name ("Stitch").
  This legacy loop existed **only** in the shift branch — normal play was unaffected.
- **Fix:** the legacy loop now only handles genuinely legacy `trigger: 'on_play'` effects and
  skips anything with `event === CARD_PLAYED` (already handled by the event bus).
- **Verified:** shifting Lady - Miss Park Avenue still fires SOMETHING WONDERFUL (the behaviour
  `lady-shift.test.ts` guards), while the spurious prompt is gone. `mechanics/shift.spec.ts` and
  `cards/complex/stitch-rock-star.spec.ts` both pass. Full vitest green (4,765).
- **Test updated:** `lady-shift.test.ts` asserted the *implementation detail* that `resolveEffect`
  was called. It now asserts the behaviour — the ability executes via the bus **and** does not
  also run through the legacy path (guarding against re-introducing double-execution).

## APP-005 — Trigger cost filters (`maxCost`/`minCost`) were never enforced  · app-bug · ✅ FIXED
- **Layer/Type:** engine (event-bus) · Status: **fixed**
- **Symptom:** Stitch - Rock Star's ADORING FANS ("whenever you play a character with **cost 2 or
  less**") fired when playing Elsa - Snow Queen (**cost 3**).
- **Root cause** (`src/engine/abilities/event-bus.ts`): the trigger-filter evaluation checked
  `target`, `self`, `mine`/`opponent`, `type`, `keyword` and `targetOwner` — but **never
  `maxCost`/`minCost`**, even though the parser emits them correctly
  (`triggerFilter: {type:'character', maxCost:2, mine:true}`).
- **Fix:** enforce `maxCost`/`minCost` against the played card's cost.
- **Verified both directions:** cost-3 no longer triggers, cost-1 still does.
- **Scope:** only 1 card currently parses to a cost-bounded trigger (Stitch - Rock Star), so the
  immediate blast radius is small — but the check is now in place for future sets.

## APP-002 — Effect outcomes missing from the player-facing game log  · app-bug · ✅ FIXED
- **Layer/Type:** ui/logging · Status: **fixed**
- **Symptom:** after Smash dealt 3 damage and banished a character, the game log showed only
  "Smash played!" / "You Played Action Smash". No damage, banish, heal, draw or lore outcomes —
  players couldn't see what an ability actually did.
- **Root cause** (`src/app/game/page.tsx`): the page constructs a custom **`browserLogger`
  plain object** (not a `GameLogger`) and passes it to `TurnManager`. Two consequences:
  1. It has **no `subscribe` method**, so the UI's logger subscription (page.tsx ~line 170)
     returns early and never receives anything — the structured-log bridge was dead.
  2. Its `effect()` method only did `console.log`, never `addLogEntry` — while `action()` did
     route to the UI log. So "played" events appeared and effect outcomes didn't.
- **Fix:** `browserLogger.effect()` now also calls `addLogEntry`, with the message
  `"<source>: <effect> (<target>)"` and a category inferred from the text
  (damage/banish/challenge/exert → COMBAT, lore/quest → LORE, draw/discard/hand/deck/ink/return
  → CARD, else ABILITY).
- **Verified:** log now shows `Bot: Damage (Mickey Mouse took 3 damage)` and
  `Bot: Banish (Mickey Mouse)` with combat icons (3 → 5 entries). Regression run over
  core/ability-prompts/modals/mechanics: 63 passed, 10 failed — **all 10 pre-existing**, none new.
- **Follow-up (optional):** `browserLogger` still lacks `subscribe`, so the structured
  `logger.subscribe` bridge in page.tsx remains dead code. Either implement `subscribe` on
  `browserLogger` or delete that effect — currently misleading.

## APP-001b — Ability name not shown in compound-optional / choose-one prompts  · app-bug (follow-up)
- **Layer/Type:** ui · Status: **open**
- The **compound** "may draw, then discard" prompt (Bobby Zimuruski "SO CHEESY",
  `prompt-text.spec.ts:47`) and the **"Choose one"** prompt (Tug-of-War, `:82`) route through
  different components (not `MayChoiceModal`) that don't surface the ability name or the
  "Optional Effect" treatment. `context.abilityName` is now populated (APP-001), so this is
  wiring: pass it into `ChoiceModal`/`ModalChoice` and the executor prompt-builders
  (`executor.ts:~1244`). Blocks `prompt-text.spec.ts:47,82`.
- **Batch: "optional-prompt UX unification" (one agent).**

## APP-601 — `cardsUnder` state is not reflected in UI (Boost stats missing) · app-bug · FIXED
- **Layer/Type:** ui (or engine serialization) · Status: **FIXED**
- **Symptom:** After a character uses Boost (which places a card under them), the UI badge indicating the number of cards underneath does not appear. The engine state correctly updates with `meta.cardsUnder`, but it appears this property is stripped or not passed to the `Card.tsx` component correctly in the client state.
- **Root cause (suspected):** `getEngineState()` or `StateManipulator` strips the `meta` object or fails to sync `cardsUnder` to the React client state. Also, `Card.tsx` only renders the count badge if `length > 1`, though it should render the card back for `length == 1`. Neither appears.
- **Affected:** All Boost characters and cards that place cards underneath themselves.
- **Fix:** Ensure `cardsUnder` is serialized and delivered to the client, and verify `Card.tsx` renders correctly for `length === 1`.

## APP-602 — Alert keyword incorrectly implemented as MTG Vigilance instead of bypassing Evasive · app-bug · open
- **Layer/Type:** engine · Status: **open**
- **Symptom:** A character with Alert cannot challenge an exerted Evasive character.
- **Root cause:** The engine (`src/engine/combat/challenge.ts`) implements Alert as "Stays ready after challenging", which is not a Lorcana rule. Alert is meant to allow targeting Evasive characters.
- **Affected:** All characters with Alert (e.g., Cri-Kee - Good Luck Charm, Lexington - Small in Stature).
- **Fix:** Remove the "stays ready" logic in `challenge.ts`. Add a bypass in `isTargetable` or wherever Evasive checks happen so that if the attacker has Alert, it ignores the defender's Evasive restriction.

## APP-603 — Shift variants unimplemented (Temporary/Combo/Madrigal/Potato/Duo/Floodborn/Temporary Red Panda) · engine · FIXED
- **Layer/Type:** engine · Status: **FIXED**
- **Symptom:** Cards with "Madrigal Shift", "Potato Shift", "Combo Shift", or "Duo Shift" fail to shift because the UI complains that there is no card in play matching their exact base name.
- **Root cause:** The engine lacks keyword parsers for these Shift variants, so they are either dropped or fallback to the generic `Shift` handler, which enforces the target character's name matches the shift card's base name.
- **Affected:** The Madrigal Family, Posey - Vampire Potato, Sulley & Boo, Mickey Mouse & Minnie Mouse, etc. (Temporary Shift worked because it targets the base name.)
- **Fix:** Add parser logic and engine effects for these Shift variants so they query targets by the correct attributes (e.g., subtype `Madrigal`, name `Potato` and type `item`).

## APP-604 — Vanish keyword does not trigger when targeted by opponent's action · app-bug · FIXED
- **Layer/Type:** engine/parser · Status: **FIXED**
- **Symptom:** a Vanish character chosen by an opponent's action is **not banished**.
- ⚠️ **CORRECTED (the original root cause in this entry stated the wrong rule).**
  The real rule, from the card reminder text in `allCards.json`:
  > **Vanish** — *"When an opponent chooses this character for an action, banish them."*
  Vanish does **NOT** prevent targeting. The opponent may freely choose the character; the
  consequence is that the character is then **banished**. The earlier text here said the engine
  "lacks logic to prevent targeting" and proposed returning `false` from `isTargetable` — that
  would have implemented a **different keyword entirely** (closer to Ward) and introduced a
  rules bug. Do not implement it that way.
- **Correct fix:** on the "opponent chooses this character for an action" event, banish the
  character. Targeting must remain legal.
- **Affected:** all characters with Vanish (7 cards).
- **Note:** `src/tests/e2e/mechanics/vanish.spec.ts` already encodes the CORRECT behaviour —
  it asserts the character is banished after the opponent targets it (`expectCardNotInPlay`).
  Trust the spec, not the original wording of this entry.

## APP-608 — "if you used Shift to play them" condition is silently dropped · app-bug · open
- **Layer/Type:** engine/parser · Status: **open** · ✅ **verified 2026-08-05**
- **Symptom:** `Baymax's Charging Station` ("ENERGY CONVERTER Whenever you play a Floodborn
  character, **if you used Shift to play them**, you may draw a card") offers the draw on
  *any* Floodborn play, not just Shifted ones.
- **Root cause (confirmed by running the parser):** `parseToAbilityDefinition` produces
  ```
  event: 'card_played',
  triggerFilter: { mine: true, type: 'Character', subtype: 'Floodborn' },
  effects: [{ type: 'draw', amount: 1, optional: true }]
  ```
  The `if you used Shift to play them` clause has **no representation at all** — no condition
  on the trigger, none on the effect. The card parses, looks healthy to every metric, and is
  simply wrong. This is integrity lesson #6 (silent partial parse).
- **Affected:** every card gating a trigger on "if you used Shift to play them". Grep before
  fixing — this phrasing recurs in later sets, so it is likely more than one card.
- **Fix:** represent the clause as a trigger condition (the played card entered via Shift) and
  enforce it in the trigger filter. Add a parser-coverage-guard case so it cannot regress.

## APP-611 — `play_from_discard` self-target fallback looped forever · app-bug · ✅ FIXED
- **Layer/Type:** engine · Status: **fixed 2026-08-05** · verified
- **Symptom:** `npx vitest run` reported "1 error / Worker exited unexpectedly" on every full
  run and silently dropped 7–26 tests. No file was ever named. The forks pool masks OOM as a
  bare exit; switching to `--pool=threads` surfaced the truth:
  `Worker terminated due to reaching memory limit: JS heap out of memory`.
- **Root cause:** `deck-manipulation-family.ts` `case 'play_from_discard'` fell back to
  playing **the resolving card itself** whenever target resolution came back empty, without
  checking the card was a legal target of the effect. `Metamorphosis` ("Shift a character
  from your discard for free" — an **Action**, filtered to `cardType: 'character'`) resolved
  to nothing, played itself, re-ran its own effect, resolved to nothing… **2,215 iterations**
  before the 2 GB worker heap died, inside
  `src/tests/generated/card-smoke-tests.test.ts > Action Cards (330) > batch 3`.
- **Fix:** the fallback now also requires `matchesCardFilter(context.card, effect.target.filter)`.
  The fallback's real user (Lilo - Escape Artist) is unaffected — `matchesCardFilter` returns
  `true` for an absent filter.
- **Verification:** full vitest run went from `491/492 files, 1 error` to **492/492 files,
  4785/4785 tests, 0 errors**. Guarded by
  `src/tests/engine/play-from-discard-self-target.test.ts`.
- **Blast radius:** any effect with `play_from_discard` and a filter the resolving card
  fails — in-game this would have hung the tab, not just the test suite.

## APP-613 — static buffs applied to the wrong cards (incl. the opponent's) · app-bug · ✅ FIXED
- **Layer/Type:** engine + parser · Status: **fixed 2026-08-05** · verified both directions
- **Symptom (over-applying):** Grand Duke - Advisor to the King, *"Your other Prince,
  Princess, King, and Queen characters get +1 ¤"*, buffed **every character on the board**.
  Measured before the fix: the Grand Duke himself (+1, despite "other" and being an Ally), a
  non-royal Mickey Mouse (+1), and **the opponent's character (+1)**.
- **Symptom (under-applying):** `your_characters` (35 cards), `other_characters` (15) and
  `self_player` (21) applied to nobody.
- **Root cause:** `AbilitySystem.getModifiedStat` decided targeting with two inline checks —
  `self` matched the source, `all_characters` matched **everything**, all else matched
  nothing — and never consulted `effect.target.filter`. The code even carried the comment
  *"Add other target types if needed"*.
- **Two parser bugs underneath** — either would have made the engine fix *look* like it
  worked while still matching nothing:
  1. Subtype lists were split on any whitespace, so `"Seven Dwarfs"` became
     `["Seven","Dwarfs"]`. Filter matching is exact membership, so every Seven Dwarfs buff
     matched zero cards. Now splits on commas and `and` only.
  2. Ability names are still glued to effect text (`"YES, YOUR MAJESTY Your Prince, ..."`),
     so the captured subtype list began mid-name. Re-anchored to the last `"your "`.
     ⚠️ The old whitespace split masked this by accident — it happened to leave a bare
     `"Prince"` token, which is why `batch20-static-complex.test.ts` passed on it.
- **Fix:** `AbilitySystem.staticEffectTargets()` — honours ownership (`mine`/`opponent`),
  `other`, subtype arrays, and the shared `cardMatchesFilter`. An unrecognised target type
  logs an error and returns false; it is never treated as "everything".
- **Verification:** `src/tests/engine/static-buff-targeting.test.ts` asserts the cards that
  **must not** be buffed (source, non-matching subtype, opponent's copy) alongside those that
  must. A test checking only the buffed card would have passed against the old code.

## APP-612 — 139 cards' abilities resolve to no target and do nothing · app-bug · ✅ RESOLVED 2026-08-17
- **Layer/Type:** engine · Status: **RESOLVED — every producing card's target type now has a resolver branch (ratchet 0/0, guards regressions only)** · opened 2026-08-05 · closed 2026-08-17
- **Symptom:** an ability parses, registers, executes — and does nothing, because its target
  type has no branch in `_resolveTargetsInternal`. Looked healthy to logs, tests and the
  coverage matrix.
- **Now loud:** the resolver's `default:` calls `reportUnresolvableTarget()`, which logs at
  error level naming the target type and card, and writes a player-facing log line.
  `AbilitySystem.staticEffectTargets` does the same for continuous effects.
- **Guarded:** `src/tests/engine/target-resolution-guard.test.ts` — a NEW unimplemented
  target type is a hard failure; the known set is a ratchet that may only shrink.
- **Final: 0 target types / 0 cards** (was 63 types / 139 at open; the ratchet's own baseline was
  50/81). Cleared across 25 batches (2026-08-14 → 08-17): group/context aliases (b1–12), the
  cost-modifier-marker class + its plumbing (b13–15), play-selection (b16–17), location pick (b18),
  the opponent-forced-choice mechanic (b19–21), compound/plural/state targets (b22–24), and finally
  Hades' `play_card` + chosen-other-banish cost (b25). The table below is the historical snapshot at
  open; the strikethrough rows were the last cleared.

  <details><summary>Historical snapshot at open (biggest by blast radius)</summary>

  | Target type | Cards | Example | Notes |
  |---|---:|---|---|
  | `chosen_card` | 14 | Let It Go | Heterogeneous — the *filter* carries the meaning (in play vs discard vs opposing). Do not implement as one branch without reading each case. |
  | `specific_card` | 12 | Part of Your World | "Return a character card from your discard." Note the parsed filter is `undefined`, so the character/action/item distinction is ALSO lost — fix the parser first or it will return the wrong card type. |
  | ~~`next_card_played`~~ | ~~8~~ | Lantern | ✅ **Fixed 2026-08-15 (batch 13).** It IS a cost-modifier hook, not a card lookup: added a marker resolver (returns `[]` by design) AND fixed cost-family to read the affected type + one-shot duration off the marker target (`target.filter.cardType` → filter, `'one_use'` duration), so Lantern/Pluto/Heart of Atlantis/Gaston/Hamm/Scrooge's Top Hat/Dr. Facilier's Cards/Starlight Vial now actually reduce the next card's cost. |
  | `trigger_source` | 8 | Madam Mim - Rival of Merlin | Should resolve from `eventContext`. |
  | `challenging_character` | 6 | Cheshire Cat - Not All There | Available in challenge context. |
  | `all_cards` | 5 | HeiHei - Expanded Consciousness | |
  | ~~`play`~~ | ~~2~~ | Belle's House | ✅ **Fixed 2026-08-15 (batch 14).** Static play-cost marker ("pay N less to play `<cardType>`"). getModifiedCost read `effect.filter` (undefined → matched ALL card types, so Belle's House reduced everything); now derives filter/amount off the marker target and honours the `location_has_character` condition (was fail-open). Belle's House (Items, only while a character is at it) + Map of Treasure Planet (Locations). |
  | ~~`player_move_cost`~~ | ~~4~~ | Sorcerer's Tower | ✅ **Fixed 2026-08-15 (batch 15).** "Your `<filter>` characters move here for free/less." getModifiedMoveCost ignored the character filter (Jolly Roger freed non-Pirates), skipped RLS Legacy's `conditional` wrapper, and did `-= amount` so RLS's `amount:-2` INCREASED the cost. Now honours filter + "your characters" ownership + `has_character_here` + amount sign. |
  | ~~`move_to_location`~~ | ~~2~~ | Map of Treasure Planet | ✅ **Fixed 2026-08-15 (batch 15).** "Pay N less to move your characters/this character to a location." Was not consumed at all; getModifiedMoveCost now reduces move cost from `move_to_location` cost markers on any controlled source (Map is an Item, not the mover). Raksha's `once_per_turn` cap is a documented separate limitation — the reduction applies but a per-turn cap is not yet enforced. |
  | ~~`card_from_hand`~~ | ~~3~~ | Just in Time / Hades | ✅ **Fixed 2026-08-17 (b16 + b25).** Just in Time / Bad-Anon self-select via `play_for_free` (b16). Hades - Double Dealer (b25) needed a real feature: `use-ability` banishes a *chosen other character* for the cost (was self-banish) and records it; a new `play_card` effect (routed through the deck-manipulation family) plays a same-named hand card for free via the `same_as_banished` sentinel. |

  </details>

- **`play_for_free` target-filter bug (fixed 2026-08-17, batch 16).** The play restriction parses
  onto the target marker (`target.filter`), but `executePlayForFree` read `effect.filter`
  (undefined) and offered EVERY card in hand for free. Fixed to read `effect.target.filter`, alias
  `costLimit`→`maxCost`, and resolve the `same_name_as_self` sentinel against the source card — so
  Just in Time (character ≤5), Aladdin (Ally ≤3) and Bad-Anon (same name) now restrict correctly.

- **How it was worked (now closed):** for each target type, implement the branch (or a documented
  marker + its real consumer), add the type to `IMPLEMENTED_TARGET_TYPES` **and** `TargetAST`,
  delete its ratchet line, lower both counters, and add a test asserting the cards that must NOT be
  hit as well as those that must. The guard now stands at 0/0 and blocks any regression.

## APP-610 — "choose a card from your discard" targeting · app-bug · ✅ FIXED
- **Layer/Type:** engine · Status: **fixed 2026-08-05** · found while fixing APP-611
- **Symptom:** `Metamorphosis` resolves, logs `[EffectExecutor] No valid targets`, and does
  nothing — even with a legal character sitting in the discard. Before APP-611 this was
  hidden, because "no valid target" is exactly what triggered the infinite self-play loop.
- **Root cause:** three separate gaps in `executor.ts` `_resolveTargetsInternal`:
  1. `chosen_from_discard` is declared in `effect-ast.ts` (three times) but has **no case**
     in the resolver, so it falls through and resolves to nothing.
  2. `card_in_discard` resolves only from `context.eventContext.targetCard` or a
     `mockPendingChoice`; it never enumerates the discard and never prompts.
  3. `chosen_card_in_discard` is routed into the **interactive targeting list**, which builds
     candidates from cards in **play** — so aliasing (1) onto it would mis-target rather than
     fix anything. That was tried and reverted; see the "failing loudly beats mis-targeting
     quietly" rule in the architecture notes.
- **Fix applied:** `getValidTargets` already implemented discard enumeration under the
  canonical name `chosen_card_in_discard` — the problem was purely that nothing routed to it.
  The dead `chosen_from_discard` TargetAST member was removed and the Metamorphosis override
  points at the real name. Metamorphosis now prompts (`target_card_in_discard`, listing
  "Mickey Mouse (Discard)"), and the chosen character leaves the discard and enters play.
- ⚠️ **Rejected approach — do not retry it.** Aliasing `chosen_from_discard` onto
  `chosen_card_in_discard` in the resolver switch looks like the one-line fix and is wrong:
  that case falls into the INTERACTIVE targeting branch, whose `getValidTargets` path builds
  candidates from cards **in play**. It would have shifted an arbitrary character off the
  board instead of out of the discard — a silent mis-target, which is worse than the bug.
- **Verification:** `src/tests/engine/play-from-discard-self-target.test.ts` asserts the
  character enters play AND leaves the discard, plus that the Action never self-plays.
- **Still open nearby:** `card_in_discard` (the other discard target type) resolves only from
  a pre-supplied `eventContext.targetCard` or a `mockPendingChoice` — it never prompts. Cards
  relying on it depend on the caller providing the target. Tracked under APP-612.

## APP-615 — dynamic-suite tests fail at SETUP, not at the mechanic · test-bug · open
- **Layer/Type:** test (e2e fixture/devtools) · Status: **open, reproduced 2026-08-05**
- **Symptom:** `dynamic-suites/keywords.spec.ts` tests time out inside `clickAction`
  (`game-fixture.ts:304`) after 30s. The failure is NOT in the mechanic under test.
- **Evidence:** the Playwright error-context snapshot at the moment of failure shows an
  **empty board** — `0 Cards`, both players' Hand/Deck/Lore at 0, no characters in play. The
  `injectState` call silently did nothing, so the test clicks a card that was never there.
  The card names are valid (`Meeko - Skittish Scrounger`, `Maui - Hero to All`,
  `Rabbit - Fed Up` all exist in `allCards.json`), so it is not a bad-name problem.
- **Blast radius:** 6 of the file's 8 tests (Evasive, Rush, Bodyguard, Support, Resist,
  Challenger). Likely a chunk of the 26 `test:e2e:fast` failures share this cause — check
  before diagnosing them individually.
- **Next step:** find why `injectState` no-ops for these specs while it works elsewhere.
  Compare against a passing spec's setup; suspect a missing `deck`/`inkwell` field or a
  silent failure inside `StateManipulator`. **If `injectState` can fail silently, that is
  itself a bug worth fixing** — it should throw.

## ~~APP-605 / APP-606~~ — WITHDRAWN 2026-08-05, never reproduced
- **Status:** **withdrawn.** Both were written in the session that also fabricated APP-607 and
  APP-609 (see METRIC-002), and neither was ever logged here with a repro.
- **Verified 2026-08-05:** the two tests do fail — but at setup, on an empty board, long
  before Evasive or Challenger is exercised (see APP-615). The stated causes — *"Evasive
  restriction is bypassed in UI challenge target selection"* and *"UI prevents characters
  with 0 strength from challenging"* — are **unsupported by any evidence**.
- The `test.fixme` reasons in `keywords.spec.ts` now cite APP-615 and say so plainly.
- ⚠️ Note the dynamic suites are non-deterministic, so the cards these tests exercise today
  (Meeko, Rabbit) may not be the ones the original claims referred to. That is itself a
  reason to distrust bug reports generated from these suites — see H5 in the handoff queue.

## ~~APP-605 / APP-606~~ — superseded (original text below, kept for provenance)
- **Status:** **unverified** — recorded here only because two tests are currently
  `test.fixme`'d against these IDs in `src/tests/e2e/dynamic-suites/keywords.spec.ts`.
- `APP-605` — "Evasive restriction is bypassed in UI challenge target selection"
- `APP-606` — "UI prevents characters with 0 strength from challenging"
- **Why flagged:** these were introduced in the same session that produced two *fabricated*
  fixme reasons (`APP-607`, `APP-609` claimed Hades and Marshmallow "have no abilities parsed
  in `allCards.json`" — both cards parse into exactly the right effect). Neither 605 nor 606
  was logged here at the time, and neither has a recorded repro. **Reproduce both before
  acting on them**, then either fill in a real entry or delete the `fixme`.
- **Precedent:** APP-201 was withdrawn as a false positive, and APP-604's root cause was
  wrong in a way that would have shipped a different keyword. Claims here get verified.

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

## APP-614 — triggered abilities listening for events the engine never emits · app-bug · ✅ RESOLVED 2026-08-17
- **Layer/Type:** engine · Status: **RESOLVED — every triggered ability's event is now emitted (dead-events ratchet 0/0, verified independently 2026-08-17). The guard stands as a regression fence.** · opened 2026-08-05 · closed 2026-08-17
- **Symptom:** a card's triggered ability simply never fires. No error, no warning. The
  ability parses, registers a listener, and waits forever for an event nothing sends.
- **How it was found:** implementing the `challenging_character` target type (H2) did not
  make Cheshire Cat work. The event log showed
  `emit(character_banished_in_challenge): 0 listeners` — the event was being emitted (my
  fix) but the Cat had registered under a *different* name.
- **Root cause:** `banishment.ts` emitted only `CHALLENGE_BANISH` — *"when this character
  banishes ANOTHER"*. The mirror-image events, *"when this character IS banished in a
  challenge"*, exist in the enum in **two spellings** and were emitted by neither:
  - `CHARACTER_BANISHED_IN_CHALLENGE` — 19 cards (Marshmallow - Persistent Guardian, ...)
  - `CHARACTER_CHALLENGED_AND_BANISHED` — 7 cards (Cheshire Cat, Prince Phillip, ...)
  The parser picks between them by card wording, so both are real.
- **Fix:** `checkBanishment` now emits both, before `banishCard`, so return-to-hand effects
  can still act on a card that is in play. `challenging_character` resolves from
  `eventContext.challenger`. **26 cards repaired.**
- **Verification:** `src/tests/engine/banished-in-challenge.test.ts` — the Cat banishes his
  killer, and does NOT when he survives. Note Cheshire Cat has 0 strength, so the attacker
  takes no combat damage; if the attacker dies it can only be the ability.
- ✅ **All dead events revived — 0 events / 0 cards.** Ratcheted at 0/0 by
  `src/tests/engine/dead-events-guard.test.ts`; a NEW dead event is now a hard failure.

  | Event | Cards | Note |
  |---|---:|---|
  | ~~`card_put_under`~~ | ~~9~~ | ✅ REVIVED 2026-08-13 — see follow-up below |
  | ~~`card_healed`~~ | ~~6~~ | ✅ REVIVED 2026-08-13 — see follow-up below |
  | ~~`card_moved_to_location`~~ | ~~5~~ | ✅ REVIVED 2026-08-13 — see follow-up below |
  | ~~`on_quest`~~ | ~~4~~ | ✅ REVIVED — now emitted (normalised to the emitted `card_quested` path) |
  | ~~`card_returned_to_hand`~~ | ~~3~~ | ✅ REVIVED 2026-08-13 — see follow-up below |
  | ~~`character_chosen_for_support`~~ | ~~2~~ | ✅ REVIVED 2026-08-13 — see follow-up below |
  | ~~`card_chosen`~~ | ~~2~~ | ✅ REVIVED — now emitted (e.g. Archimedes - Exceptional Owl) |
  | ~~`card_enters_play`~~ | ~~2~~ | ✅ REVIVED 2026-08-13 — self-gated emit; see follow-up below |

- **Verified 2026-08-17:** an independent scan (parse every card's triggered events, cross-check
  against every `emitEvent(...)` site) reports **0 listened events with no emitter**. `on_quest` and
  `card_chosen` — the last two the table still flagged — are both emitted. Nothing dead remains.

### APP-614 follow-up — `card_enters_play` revived 2026-08-13 (2 cards) — DEAD EVENTS CLEARED
The last dead event, and the one the earlier notes flagged as **NOT a mechanical revive**: Lord
Macintosh - Wiry and High-Strung and Lord Dingwall - Bullheaded ("This character may enter play
exerted to give chosen character Resist +2 / Challenger +3"). The exertion is a player **choice**,
and the override put `optional` at the *ability* level — which the executor never reads (it only
prompts on per-*effect* `optional`). So a naive emit would have exerted + buffed unconditionally,
exactly the trap called out.

**Fix (two parts):**
1. Moved the choice onto the `exert_self` effect (`optional: true`) in the override, so the
   executor's existing `checkOptional` prompts a yes/no; declining returns false and the loop skips
   the grant. Touches only these two cards.
2. Emit a self-gated `CARD_ENTERS_PLAY` from `play-card-action.ts` as each permanent enters play
   (normal/free play and Shift). The bus gates it to the entering card's own listener, so it is NOT
   a `card_played` alias.

Verified in `enters-play-trigger.test.ts`: accepting makes Macintosh enter EXERTED and the chosen
character gains Resist +2; declining leaves him READY and grants nothing. Guard:
`enters-play-guard.test.ts` (single emitter). The F4 order guard was updated to expect the new
(correct) `CARD_ENTERS_PLAY` alongside the single `CARD_PLAYED` dispatch.

**Dead-events ratchet is now 0 / 0.** All of APP-614's dead-event class is cleared; the guard's
`KNOWN_DEAD_EVENTS` set is intentionally empty, so any new listener for an unemitted event is a hard
failure. (The cross-referenced subclasses are also done now: APP-612 no-target resolution ✅ RESOLVED 2026-08-17, APP-701 inert songs ✅ done 2026-08-14.)

### APP-614 follow-up — `character_chosen_for_support` revived 2026-08-13 (2 cards)
When a Support character quests it adds its ¤ to a chosen character, but `applySupport`
(`quest-action.ts`) never emitted `CHARACTER_CHOSEN_FOR_SUPPORT` — so the two cards that react to
it were dead: Prince Phillip - Gallant Defender ("…gain Resist +1 this turn") and Rapunzel - Ready
for Adventure ("…the next time they would be dealt damage, no damage").

`applySupport` (now `async`, awaited at both call sites) emits it with the **chosen** character as
the event target, so the listeners' `trigger_target` resolves to it and `mine` gates on the chosen
character's owner. Verified in `support-chosen-trigger.test.ts`: HeiHei's Support quest gives the
chosen character Resist via Prince Phillip, while an uninvolved character gets nothing
(`trigger_target` only). Dead-events ratchet dropped **2 events / 4 cards → 1 / 2**.

**Remaining dead: 1 event / 2 cards** — only `card_enters_play` (Lord Macintosh, …). This one is
NOT an alias of `card_played`: "may enter play exerted to give chosen character Resist +2" is a
play-time choice, so it needs real handling rather than an emit. Left for a dedicated pass.

### APP-614 follow-up — `card_put_under` revived 2026-08-13 (9 cards)
Placing a card under a host (Boost, "put a card under …") was hand-rolled at **five** sites
(`executor.ts` ×4, `effects/resolve.ts`), none emitting — so nine "whenever you put a card under
…" cards were dead: Simba, Webby's Diary, Magica De Spell, Cheshire Cat, Little John, Ares,
Scar, Fairy Godmother, Tamatoa.

**This one also carried a §6-class dual source of truth**: cards-under lived in BOTH
`host.cardsUnder` and `host.meta.cardsUnder`, written at different sites, and readers were split
(`quest-helpers` read only `.cardsUnder`, `ability-system` only `.meta.cardsUnder`). The one
`putCardUnder` helper (`effects/put-card-under.ts`) adopts whichever array already exists and then
points BOTH names at the SAME reference, so they can never diverge again — then emits `CARD_PUT_UNDER`.

**The host is the trigger's subject** ("this character"), so the event sets card/sourceCard/
destinationCard to the host. Three gating shapes were wired in `event-bus.ts`: `target:'self'` /
a `CARD_PUT_UNDER` self-gate (Little John, Simba), `destination:'self'` generalized to a host card
(Cheshire, Scar, Fairy Godmother), and a new `destinationType:[…]` array check (Webby, Magica,
Ares, Tamatoa — "under one of your characters or locations").

Verified in `put-card-under-trigger.test.ts`: Little John readies when a card is put under HIM but
not under another character (self gate); Ares does not fire for a card under an opponent's character
(`mine`) but does under a friendly one; and both `cardsUnder` arrays are the same reference. Guard:
`put-card-under-guard.test.ts` (single emitter; zero hand-rolled `cardsUnder.push` outside the
helper). Dead-events ratchet dropped **3 events / 13 cards → 2 / 4**.

**Remaining dead: 2 events / 4 cards** — `character_chosen_for_support` (2) and `card_enters_play`
(2). `card_enters_play` is NOT an alias (a play-time choice); `character_chosen_for_support` needs
an emit at Support target resolution.

### APP-614 follow-up — `card_moved_to_location` revived 2026-08-13 (5 cards)
Same scatter cure. Moving a character to a location was a bare `character.locationId = …` at
three sites (the player Move action + two effect handlers), none emitting — `move-action.ts` even
carried a `// TODO: Emit move event`. Five cards were dead: Cubby - Mighty Lost Boy, Peter Pan -
Lost Boy Leader, HeiHei - Accidental Explorer, Goofy - Set for Adventure, Sugar Rush Speedway,
Graveyard of Christmas Future.

**Three kinds of gating had to be built** (all in `event-bus.ts`), because these triggers are more
than "a move happened":
- **self** — "when THIS character moves" (Cubby, Peter Pan): added a `CARD_MOVED_TO_LOCATION`
  case to the auto-self-filter, so only the character that moved fires.
- **destination / sourceType** — Sugar Rush ("move a character HERE from a location") gates on
  `destination: 'self'` (the ability's card IS the destination location) and `sourceType: 'location'`
  (came from another location, not from play). Both compared against the event context, kept out of
  the card matcher.
- **destination_lore** — Peter Pan reads the destination location's ◊ via a new `variable` source in
  `condition-evaluator.ts`, resolved off the event context.

One `moveCharacterToLocation` helper (`game-actions/move-to-location.ts`) sets `locationId` and emits
with `destinationLocation` + `sourceType`. Verified in `move-to-location-trigger.test.ts`: Cubby gets
+3 ¤ only when HE moves (not when another character does), and Peter Pan gains lore equal to the
destination's 2 ◊. Guard: `move-to-location-guard.test.ts` (single emitter; zero hand-rolled
`locationId =` outside the helper). Dead-events ratchet dropped **4 events / 18 cards → 3 / 13**.

**Remaining dead: 3 events / 13 cards** (`card_put_under` 9, `character_chosen_for_support` 2,
`card_enters_play` 2). `card_put_under` is the last big centralize-then-emit; `card_enters_play`
needs real handling (a play-time choice, not an alias).

### APP-614 follow-up — `card_returned_to_hand` revived 2026-08-13 (3 cards)
Same scatter cure as `card_healed`, one layer more subtle. Returning a card to hand was
hand-rolled at ~10 sites across five files (`executor.ts`, `zone-family.ts`,
`deck-manipulation-family.ts`, `opponent-interaction-family.ts`, `choice-family.ts`,
`specialized-effects-family.ts`, `effects/resolve.ts`), so `CARD_RETURNED_TO_HAND` had no emit
point and 3 cards were dead: **Merlin - Shapeshifter**, **Maleficent's Staff** (both "from play"),
**Fix-It Felix Jr.** ("from your discard").

**The `fromZone` distinction is load-bearing.** The three triggers split on where the card came
from — a bounce (from play) vs a discard return. Emitting without `fromZone` would fire Merlin on
discard returns and Fix-It Felix on play bounces — *worse* than the original silence (the recurring
APP-614 lesson). So this fix has two halves:

1. **Event bus honours `fromZone`/`toZone`** (`event-bus.ts`): they are compared explicitly and kept
   out of the card matcher. Previously the bus ignored them, so the gate did nothing.
2. **One `returnCardToHand` helper** (`combat/return-to-hand.ts`) captures the card's zone *before*
   the move and emits `CARD_RETURNED_TO_HAND` **only** for play→hand or discard→hand — never
   deck→hand, so a draw/search is not mistaken for a return. All ~14 genuine return sites route
   through it.

Verified in `return-to-hand-trigger.test.ts`: Merlin gains +1 lore on a friendly bounce **from play**,
and does NOT on a return **from discard** or on a **draw**. Guard: `return-to-hand-guard.test.ts`
(single emitter). Dead-events ratchet dropped **5 events / 21 cards → 4 / 18**.

**Remaining dead: 4 events / 18 cards** (`card_put_under` 9, `card_moved_to_location` 5,
`character_chosen_for_support` 2, `card_enters_play` 2). `card_put_under` and
`card_moved_to_location` are the same centralize-then-emit pattern; `card_enters_play` needs real
handling (it is a play-time choice, not an alias).

### APP-614 follow-up — `card_healed` revived 2026-08-13 (6 cards)
The dead `card_healed` event was a *scatter* symptom, not a missing emit: removing damage was
hand-rolled at **8 sites** (`effects/resolve.ts` ×5, `abilities/executor.ts`,
`families/damage-family.ts` ×2), each with its own clamp, so there was no single place for
`CARD_HEALED` to fire from. Same shape as the §6 zone bug — the state changed, the surrounding
resolution (the trigger) didn't.

**Fix:** one sanctioned `healCharacter(turnManager, card, amount)` in `combat/healing.ts` clamps,
mutates once, and emits `CARD_HEALED` **only when damage actually came off** (a "heal 0" must not
trigger). All 8 sites now route through it. This both revives the 6 listening cards and removes a
real duplication, mirroring `moveCardToZone`/`drawCard`.

⚠️ **The negative cases were written as hard as the positive one** (the recurring APP-614 lesson):
a heal on an *opponent's* character must not fire a `{ mine: true }` trigger, and a no-op heal must
not fire at all. Verified in `src/tests/engine/heal-trigger.test.ts` (Aurora - Waking Beauty readies
on your heal, stays exerted on an opponent's heal and on a no-op). Guarded by
`heal-centralization-guard.test.ts`: `CARD_HEALED` may be emitted from exactly one file, and
hand-rolled damage-reduction outside `healing.ts` may only shrink (baseline 2 — both damage-MOVE,
not heals). Dead-events ratchet dropped **6 events / 27 cards → 5 / 21**.

**Remaining dead: 5 events / 21 cards.** The next tractable ones (`card_returned_to_hand`,
`card_moved_to_location`) are the same scatter pattern — centralize the effect, then emit.

### APP-614 follow-up — `on_quest` fixed 2026-08-05 (4 cards)
`GameEvent.ON_QUEST` is documented in `events.ts` as *"Alias for CARD_QUESTED"*, but nothing
emitted it. `quest-action.ts` now emits both. A card's ability carries exactly one event
value, so it registers under one name only and cannot double-trigger.

⚠️ **The one-line version of this fix would have been a bug.** The event bus checked
`mine`/`opponent`/`type`/`cost`/`keyword` but **ignored `name`, `subtype` and `condition`**.
Firing the event without them would have made *"Whenever a character of yours named HeiHei
quests"* (Maui - Soaring Demigod) trigger on **every** friendly quest, and the two
*"while at a location"* cards trigger anywhere. **Unfiltered triggering is silently wrong;
no triggering is merely silently absent.** Those three filters were implemented first, and an
unknown `condition` now refuses to trigger and warns rather than firing unfiltered.

Verified in `src/tests/engine/quest-trigger-filters.test.ts`, positive **and** negative:
Maui gains +1 lore when HeiHei quests, gains nothing when a different character quests, the
location-gated trigger stays silent off-location, and ordinary questing still awards lore.

**Remaining dead: 7 events / 29 cards.** Note `card_enters_play` is **not** the easy alias it
looks like — *"This character may enter play exerted to give chosen character Resist +2"* is a
play-time **choice**, not an enters-play trigger; mapping it to `card_played` would apply the
effect without the player ever opting in.

### APP-701 follow-up — ✅ CLEARED 2026-08-14 (ratchet 2 → 0)
The last two inert songs are fixed, each with a passing EXECUTION test (per the rule below —
parse is not evidence). **No inert songs remain.**
- **The Islands I Pulled from the Sea** — "Search your deck for a location card … put it into
  your hand. Then shuffle." Maps onto the existing `search_deck` handler; a ManualOverride, no
  new engine code.
- **We Know the Way** — "Shuffle chosen card from your discard into your deck. Reveal the top
  card. If it has the same name as the chosen card, you may play it for free; otherwise put it
  into your hand." Bespoke `we_know_the_way` handler (deck_manipulation family) — the name linkage
  between the chosen discard card and the revealed card can't be composed from existing effects.

Both verified in `src/tests/engine/inert-songs.test.ts` (The Islands fetches a location past a
decoy; We Know the Way plays a same-name reveal for free, and routes a non-match to hand). The
inert ratchet in `parser-coverage-guard.test.ts` is now **0** — a new inert song is a hard failure.

### APP-701 follow-up — 2026-08-06 / 2026-08-07
**3 of 5 songs off the inert list; ratchet now 2** (The Islands I Pulled from the Sea,
We Know the Way remain).

⚠️ **"All Is Found" was removed from the inert list with no execution test, and was broken.**
The inert ratchet measures PARSE OUTPUT, so a song leaves it as soon as it parses to any
non-sing effect — working or not. Writing the missing execution test found two real bugs:

1. *"Put up to 2 cards from your discard into your inkwell"* moved **three**. The parser put
   `amount`/`up_to` on the EFFECT, but the interactive choice reads min/max from
   `target.count` / `target.upTo`. Nobody read the effect's amount, so the selection was
   unbounded — the song could ink an entire discard pile. Fixed by moving count/upTo onto
   the target.
2. **`requestTargetChoice` never enforced the limit it advertised.** It sent `min`/`max` to
   the client and applied whatever came back verbatim. The engine is the authority on the
   rules — a UI bug, a bot, or a test handler must not be able to exceed a card's limit. It
   now truncates an over-long selection and logs an error naming the prompt and the limit.

**Rule going forward: the inert baseline may only drop for a card with a passing EXECUTION
test.** Parsing is not evidence. See `src/tests/engine/all-is-found-inkwell.test.ts` — it
answers the choice by selecting EVERY option offered, which is what exposed both bugs; a
well-behaved handler would have hidden them.

### APP-612 progress — 2026-08-07: 102 → 81 cards
Wired up 8 target types that were parser output with no resolver branch. **Each was checked
against every card that produces it first** — a rename that looks obvious can be wrong
(`card_enters_play` reads like an alias of `card_played` and is not).

| Type | Cards | Resolves to |
|---|---:|---|
| `all` | 8 | The controller's characters. All four producers say "Ready all **your** characters" — never the whole board. |
| `event_target` / `trigger_target` | 6 | The card the event acted ON (vs `trigger_source`, the card that caused it). |
| `my_characters` | 2 | Controller's characters, filters honoured. |
| `opposing_characters` | 2 | Opponent's board only. |
| `opponents` | 2 | All opponents. |
| `cards_in_hand` | 2 | Controller's hand. |
| `card_from_discard` | 2 | Interactive discard pick — routed to the existing `chosen_card_in_discard` machinery. |

Verified in `src/tests/engine/target-alias-resolution.test.ts`, which asserts ownership
rather than membership: `all` must return the controller's characters **and not the
opponent's**, `opposing_characters` the reverse.

⚠️ **Noted while testing:** `TestHarness.setPlay` generates instanceIds positionally
(`play-0-Mickey-Mouse`), so the same card on both boards gets the **same instanceId**.
instanceIds should be unique game-wide — worth fixing separately, and worth knowing about
before writing any test that identifies cards by instanceId.

**Remaining 81 cards need real implementation, not aliasing:** `next_card_played` (8) wants
a cost-modifier hook rather than a card lookup; `all_cards` (5) needs zone-scoped groups;
`affected_characters` (4) and `player_move_cost` (4) follow.
