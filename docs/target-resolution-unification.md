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
