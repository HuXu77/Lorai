# Target Resolution Unification — working doc (APP-619)

**Goal:** one target resolver, so a target type means the same thing everywhere. §3 of
[`architecture-review.md`](architecture-review.md).

**Status:** 🚧 **in progress (APP-619).** #4 (base-family-handler) measured and being folded
first. Scope measured; one live bug found and fixed while measuring (APP-618, below). Read this
before starting.

## 🔬 #4 blast radius — MEASURED 2026-08-07 (surprising result)

The handoff feared `base-family-handler._resolveTargetsInternal` "may be the largest silent
gap left." **Measured, it is reached ZERO times** — in the full vitest suite (4,846 tests) and
in the `test:e2e:fast` browser path. Method: a `console.error` marker inside
`_resolveTargetsInternal`, full suite + e2e run, `grep -c` the output → **0 hits**. The marker
was proven able to fire first (a throwaway probe constructing a handler with no executor logged
it), so 0 is a real measurement, not a broken detector.

**Why:** all 15 `BaseFamilyHandler` subclasses override `resolveTargets` to delegate to
`this.executor.resolveTargets` (the canonical ~60-type resolver), and in production
`executor.ts` constructs every handler with a real executor (`new X(this)`). The base's
4-type reimplementation is therefore **dead code** — but dead code whose fallthrough is a
silent `return []`, i.e. a latent instance of exactly the forbidden pattern. The only
constructions without a real executor are 3 test files, and they either override
`resolveTargets` on the instance or never reach it.

**Fold:** collapse the 15 identical delegation overrides into one `BaseFamilyHandler.resolveTargets`
that delegates to the executor and **throws loudly** if no executor is present (instead of the
old silent `return []`). Delete `_resolveTargetsInternal`. Net effect: exactly one resolver,
loud failure, ~130 lines of duplicate resolution logic removed.

---

## Measured scope — there are FIVE, not three

The architecture review said three. A detector run on 2026-08-07 found two more. **This is the
third time a detector has out-counted a manual review on this codebase** (filters: 3→5,
static-target copies: 1→3, targets: 3→5). Write the detector before planning.

| # | Implementation | Handles | Notes |
|---|---|---|---|
| 1 | `executor._resolveTargetsInternal` | ~60 target types | the canonical one |
| 2 | `executor.getValidTargets` | choice options, own zone logic | disagreed with #1 on discard — that mismatch is why APP-610's "one-line alias fix" would have mis-targeted |
| 3 | `ability-system.staticEffectTargets` | continuous effects | 6 target types |
| 4 | **`base-family-handler._resolveTargetsInternal`** | `self`, `all_characters`, `chosen`, `chosen_character` | **inherited by all 16 family handlers**; has its own filter interpretation |
| 5 | **`effects/recalculate.ts`** (inline) | `self` + inline `mine`/`other` filter logic | not a function, an inline block |

Also branching on target type, though probably not full implementations — check before
assuming: `effects/resolve.ts` (2 sites), `stat-calculator.canApplyEffect`.

## 🔴 Live bug found while measuring — APP-618 (FIXED 2026-08-07)

`base-family-handler` understood a filter key **no other implementation did**:
`filter.controller` (`'opponent'` / `'self'` / `'you'`).

5 cards emit it — Raya - Fierce Protector, Maleficent - Formidable Queen, HeiHei -
Not-So-Tricky Chicken, Bolt - Superdog, Ice Spikes. Everywhere except the family handlers it
was an unknown key, therefore **silently ignored**, so *"chosen opposing item"* widened to
*"chosen ANY item"* — you could target your own.

Fixed by teaching the canonical predicate that `controller` is a synonym of `owner`, with a
unit test. **The general lesson: a filter key implemented in only one place is a
silently-wider match everywhere else.** `describeUnknownKeys` in `card-filter.ts` exists to
catch this class; wiring it into a guard is worthwhile follow-up.

## Why #4 is the awkward one

`base-family-handler._resolveTargetsInternal` is inherited by all 16 family handlers, so
every handler that calls `this.resolveTargets(...)` gets the **reduced** 4-type resolver, not
the executor's ~60-type one. Any handler resolving a target type outside those four gets `[]`
— silently. That is the same shape as APP-612, one layer down, and it has not been quantified.

**First task for whoever picks this up:** measure it. For each family handler, find which
target types actually reach `this.resolveTargets` and how many are outside
`self`/`all_characters`/`chosen`/`chosen_character`. That number is the blast radius, and it
should be measured before any refactor is designed.

## 🔬 #5 (recalculate.ts) — MEASURED + FOLDED 2026-08-07

The inline block turned out to be TWO near-identical loops (static `modify_stats` and
`grant_keyword`) that each iterate `player.play` and hand-roll filter matching understanding
only `mine`/`subtype`/`subtypes`/`other`. It is **not** foldable into `staticEffectTargets`:
recalculate resolves target shapes that predicate doesn't model (`chosen_character` keyword
grants from items, `per_character` dynamic amounts, location stat buffs), and folding into it
would break those and flood loud errors.

The real duplication is the **filter matching**, and it was the "silently-wider" bug: the
inline matcher ignored `name`, so *"your characters named Jetsam gain Rush"* granted to your
whole board. A shadow-diff (compute the inline decision AND the canonical `matchesFilter`
decision for every candidate across the full vitest suite, log disagreements) found **66
disagreements, all corrections toward the rules** — 17 distinct `name`-filter over-matches plus
one case-sensitivity fix (Hiro Hamada's `subtype:"floodborn"` vs stored `"Floodborn"`). None
were protected by a behavioural test (only parse-count batches), so the fold is safe.

**Fold:** both loops now call the canonical `matchesFilter` for the filter decision, keeping
their existing iteration and `self` scope handling. Guarded by
`bugs/recalculate-name-filter.test.ts`, whose **negative** assertion (a non-Jetsam own
character must NOT gain Rush) fails against the old inline code — proven by reverting.

**Left for the executor/getValidTargets merge (#1/#2, the big one):** recalculate's opposing
static buffs (Triton "opposing characters get -1") still iterate only `player.play`, so they
apply to the wrong board — a scope bug, not a filter bug, entangled with the recalculate ↔
`getModifiedStat` dual-application of static stats (an architecture-review §6-class issue).
Documented, not silently fixed.

## 🔬 #1/#2 (executor ↔ getValidTargets) — STARTED 2026-08-07

`getValidTargets` has exactly one caller: the resolver's own interactive `chosen*` branch.
It is not a rival resolver — it is the **options projection**. Measured, the real duplication
is the per-card *"is this a legal chosen target?"* decision, implemented THREE times with
divergent logic: `getValidTargets`, the preset path (event-supplied target), and the mock path
(test choice). They even used different Ward checks — `hasAbilityKeyword` vs raw
`keywords.includes('Ward')` (the latter misses Ward in `keywordAbilities`) — and different
ownership handling (`{opposing:true}` added only for `chosen_opposing_character`, not item/location).

**Folded (first slice):** one predicate `passesChosenTargetFilter` (implied-ownership +
`checkFilter` + Ward via `hasAbilityKeyword`) now backs all three paths. A shadow-diff over the
full vitest suite (compute old and new decisions for every candidate, log disagreements) showed
**zero** divergence on live data — the change is a de-duplication plus a latent-correctness
improvement (recalculate syncs `keywords` from `baseKeywords`, so the old Ward gap doesn't
currently manifest). Guard: `chosen-target-predicate-guard.test.ts` (three paths must delegate;
no re-inlined `keywords.includes('Ward')`), proven able to fail by re-inlining.

**Type gate — FOLDED 2026-08-07 (second slice).** The preset/mock paths never gated on card
type, so a `chosen_item` effect with an event-supplied *Character* target was accepted — a card
the options list would never offer. The gate now lives in `passesChosenTargetFilter`
(`chosenTargetTypeMatches`), so all three paths gate identically. Folding it broke exactly the 4
tests the shadow predicted — all **incomplete fixtures** (mock cards used as `chosen_character`
targets but missing `type: 'Character'`), not assertions of the buggy behaviour; corrected by
completing the fixtures. Behavioural proof + guard: `chosen-target-type-gate.test.ts` (a
Character preset/mock-chosen for `chosen_item` must resolve to `[]`, an Item must resolve to
itself), proven able to fail by deleting the gate (3 of 5 flip red).

**Projection — FOLDED 2026-08-07 (third slice).** One reusable primitive,
`selectCandidateCards(scope, filter, context)`, is now the single "select cards from the board"
query, described by a declarative `CandidateScope` ({owner, kinds, zones?, excludeSource?}).
`chosenTargetScope(type)` is the single source of truth for what a `chosen*` type selects, and
both `getValidTargets` (select-many) and `chosenTargetTypeMatches` (validate-one) derive from it.

- **getValidTargets's** hand-rolled per-player play loop → a projection of `selectCandidateCards`
  plus the two choice-only concerns (leaving-play exclusion, Ward). Shadow-diff over the full
  suite: **zero** divergence.
- **The group cases** (`all_characters`, `all_opposing_characters`, `each_opposing_character`,
  `all_friendly_characters`, `your_characters`/`other_characters`, `all`/`my_characters`,
  `opposing_characters`, `my_items`) — each re-iterated players/zones — now call
  `selectCandidateCards`. Shadow-diff surfaced a **real silently-wider bug**:
  `all_opposing_characters`, `each_opposing_character` and `all_friendly_characters` had NO
  `checkFilter` call at all, so they **ignored their filter** — *"your Princess characters"* hit
  all your characters, *"damaged opposing"* / *"opposing with 2 ¤ or less"* hit everyone. A green
  test with `lore >= 2` was hiding the Princess case (the buggy 3 passed `>= 2`); tightened to
  `toBe(2)`, which fails on the old code. Guarded by `group-target-filters.test.ts`.

Left bespoke (not board-card selection, so out of the primitive's scope): player targets,
event-context single targets (`trigger_card`, `event_target`, `challenging_character`, …),
`count`/`variable`, `top_card_of_deck`, `cards_in_hand`, and `all_opposing_cards` (custom
cost-comparison logic). The `{ forChoice }` unification of #1/#2 is effectively achieved: the
options list and the resolver now share the selection query; a separate public `forChoice`
parameter was not needed.

## Recommended approach

1. **Measure #4's blast radius** (above) — it may be the largest single silent gap left.
2. Make `base-family-handler.resolveTargets` delegate to the executor's resolver rather than
   reimplementing. The handlers already hold a `turnManager`; the executor is reachable.
3. Fold `recalculate.ts`'s inline block into `staticEffectTargets`.
4. Then merge #2 into #1 as a projection (`{ forChoice: true }` returning options rather than
   cards) — this is the biggest and should come last.
5. Guard: no file outside the canonical resolver may switch on a target type.

**Do not start with step 4.** #1 and #2 are the two largest and most entangled; #4 and #5 are
small, self-contained, and (based on the pattern so far) more likely to be hiding live bugs.

## Prior art to copy

`docs/filter-unification.md` — same shape of problem, done in 5 chunks, each ending green and
committed. It surfaced two real rules bugs that green tests were protecting. Expect the same
here, and write the negative assertions (what must NOT be targeted) as carefully as the
positive ones.
