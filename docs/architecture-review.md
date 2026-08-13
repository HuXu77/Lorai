# Architecture Review — 2026-08-07

**Scope:** engine, ability system, parsers, test suite. Written after a stretch of bug-fixing
that kept surfacing the *same* structural causes, to answer: are we building, or bandaiding?

**Verdict:** the layering is sound and the AST/effect-handler design is the right one. But
three core concepts are each implemented **two or three times independently**, and that —
not the parser's regex count — is what is generating the recurring silent-failure bugs. Fix
the duplication and a whole bug class disappears; keep patching per-site and it will keep
producing one bug per site, forever.

Everything below is measured, not estimated. Commands are given so it can be re-derived.

> **Live tracking of remaining work is in [`roadmap.md`](roadmap.md)** (created 2026-08-13). It
> consolidates the open items from this review, `deferred-flags.md` and `e2e-bug-log.md` into
> prioritized tracks. Key insight carried forward: every remaining *silent-failure* class is gated on
> an un-centralized effect, so centralization (this doc's thesis) is also the bug-fix lever — proven
> again 2026-08-13 when centralizing `heal` into one `healCharacter` revived 6 dead `card_healed` cards.

---

## 1. The numbers

| Measure | Value |
|---|---|
| Source (excl. tests) | **70,182 lines** |
| Tests | **343,144 lines** (4.9× the source) |
| ...of which generated/auto | **283,580 lines — 82%** |
| Parser files | 40, with **738 regex match sites** |
| Top 4 files | **16,574 lines = 23% of all source** |
| AST effect declarations | 482 |
| `case` labels in `executor.ts` | 350 |
| Family handlers | 16 |
| Executor sites routing to a family | **26** |

Largest files:

```
5,286  src/engine/parsers/static-effect-parser.ts
4,567  src/engine/actions.ts
4,400  src/engine/abilities/executor.ts
2,321  src/engine/parsers/triggered/misc.ts
2,249  src/engine/effects/resolve.ts
```

---

## 2. ✅ DONE — three filter implementations with near-disjoint capabilities (there were five)

There are three independent "does this card match this filter" functions:

| Function | File | Keys it understands |
|---|---|---|
| `checkFilter` | `abilities/executor.ts:1910` | cardType, type, name, subtype, **subtypes**, keyword, hasKeyword, **mine**, **other**, **opposing**, opponent, owner, excludeSelf, excludeIds |
| `cardMatchesFilter` | `abilities/ability-system.ts:1301` | cardType, subtype, **maxCost/minCost**, **max/minStrength**, **max/minWillpower**, **max/minLore** |
| `matchesCardFilter` | `abilities/filters.ts:4` | cardType, subtype |

**The overlap is `cardType` and `subtype`. That is all.**

The consequences are not hypothetical — they are the bugs fixed this week:

- Stat filters (`maxCost`, `minStrength`) work **only** on the static-ability path.
- Ownership/identity filters (`mine`, `other`, `subtypes`, `name`) work **only** on the
  executor path.
- A card whose filter combines both — *"your other Musketeer characters with cost 3 or
  less"* — is **silently wrong on both paths**.

This is the engine of the whole silent-failure class. APP-613 (Grand Duke buffing the
opponent's board) was exactly this: `subtypes` and `mine` are invisible to the static path,
so the filter evaluated to "everything".

### Recommendation (highest leverage in this document)

Collapse to **one** `CardFilter` module exposing a single `matches(card, filter, context)`,
supporting the union of all keys, with the two old functions deleted rather than delegated.
Add a guard test asserting no other file defines a filter-matching function.

**Done 2026-08-07 (APP-616).** One predicate in `abilities/card-filter.ts`; five call sites
delegate. The guard found **two more implementations than this review did** —
`damage-family.ts` and an inline one in `actions.ts`. Unifying immediately surfaced two real
rules bugs that green tests were protecting: a "3 ¤ or less" banish that ignored the strength
limit, and two "chosen **damaged** opposing character" effects that accepted undamaged
targets. See [`filter-unification.md`](filter-unification.md).

---

## 3. 🔴 Target-resolution implementations — measured as FIVE, not three

| Implementation | Used for | Notes |
|---|---|---|
| `_resolveTargetsInternal` | effect targets | the canonical one, ~350-line switch |
| `getValidTargets` | building interactive choice options | separate zone logic; the two disagreed on discard, which is why APP-610's "one-line alias fix" would have mis-targeted |
| `staticEffectTargets` | continuous/static effects | was 2 inline checks until APP-613; still separate |

**Update 2026-08-07:** two *further* copies were found and folded in — `getModifiedStat`'s
Resist path and `getModifiedKeywords`, each carrying its own `self`/`your_characters`/
`all_characters` approximation and an "add other target types as needed" comment. So a Resist
or keyword grant aimed at `other_characters` / `opposing_characters` applied to **nobody**.
Both now call `staticEffectTargets`. That leaves three target-resolution paths, not five.

Same concept, three code paths, three sets of supported target types. Every target type must
be taught to each path independently, and nothing enforces that they agree.

**Update 2026-08-07 — a detector found two more:** `base-family-handler._resolveTargetsInternal`
(inherited by all 16 family handlers, and handling only 4 target types) and an inline block in
`effects/recalculate.ts`. **Third time a detector has out-counted this review** — write the
detector before planning.

That measurement also turned up a live bug (APP-618, fixed): `base-family-handler` was the
only implementation understanding `filter.controller`, so on every other path *"chosen
opposing item"* silently widened to *"chosen ANY item"*. 5 cards affected.

**Recommendation:** one `resolveTargets(spec, context, { forChoice?: boolean })`. The choice
path differs only in wanting *options* rather than *resolved cards* — that is a projection of
the same query, not a second implementation. `IMPLEMENTED_TARGET_TYPES` should then have
exactly one consumer. Full plan and ordering in
[`target-resolution-unification.md`](target-resolution-unification.md) — start with the
family-handler resolver, not the executor.

**✅ DONE 2026-08-07 (APP-619).** All three paths unified onto one canonical resolver plus one
reusable candidate query. The executor ↔ getValidTargets merge (#1/#2) landed as: a shared
`passesChosenTargetFilter` predicate for chosen-target validity (Ward/ownership/type gate — fixed
a latent Ward gap and a preset/mock type-gate bug), then a reusable `selectCandidateCards(scope,
filter, context)` primitive that both the options list and the resolver's ~8 board-card group
cases derive from. Folding the group cases surfaced a real silently-wider bug — three group types
(`all_opposing_characters`, `each_opposing_character`, `all_friendly_characters`) ignored their
filter entirely. Guards: `chosen-target-predicate-guard`, `chosen-target-type-gate`,
`group-target-filters`, `family-handler-resolution-guard`. Full detail in
[`target-resolution-unification.md`](target-resolution-unification.md).

**Progress 2026-08-07 (APP-619):** the two small paths are folded. **#4**
`base-family-handler._resolveTargetsInternal` — measured reached **zero** times (every family
handler already delegates to the executor; the base 4-type resolver was dead code with a silent
`return []`). Collapsed the 15 delegation overrides into one base method that delegates and
throws loudly if no executor is present. **#5** `recalculate.ts` — its two inline loops
hand-rolled filter matching that ignored `name`, so *"your characters named Jetsam gain X"* hit
your whole board; both now call the canonical `matchesFilter` (shadow-diff proved all 66
divergences were corrections). Guards: `family-handler-resolution-guard.test.ts`,
`bugs/recalculate-name-filter.test.ts`. **Remaining: #1/#2**, the executor ↔ `getValidTargets`
merge — the largest and most entangled, explicitly last.

---

## 4. ✅ DONE — The AST had 115 redundant union declarations

```bash
grep -oE "\{ type: '[a-z_]+'" src/engine/abilities/effect-ast.ts | sort | uniq -c | awk '$1>1'
```

`return_from_discard`, `quest_play_ally_free` and `mill` are each declared **three times**;
another ~50 twice. TypeScript accepts duplicate union members silently, so when the same name
is declared with *different shapes* the compiler cannot catch a mismatch — which is how
`play_from_discard` ended up with three different declared shapes, and how the dead
`chosen_from_discard` target survived unnoticed.

**Done 2026-08-07 (APP-617).** 101 redundant declarations removed — 97 duplicated names in
`EffectAST`, 75 of them with genuinely *different* shapes, plus 1 in `ConditionAST`. Merged
least-restrictively (union of properties; required only where required in every variant) so
no call site could break. Guarded by `no-duplicate-ast-members.test.ts`.
See [`ast-dedup.md`](ast-dedup.md).

---

## 5. 🟠 The family-handler migration is half-finished

16 handlers exist under `abilities/families/`, but `executor.ts` still carries **350 case
labels** and only **26** route to a family. So there are two competing dispatch mechanisms,
and which one owns a given effect is arbitrary — decided by whenever that effect was last
touched.

This is why `play_from_discard` lives in `deck-manipulation-family.ts` while structurally
identical effects are handled inline in the executor.

**Recommendation:** finish or abandon it — do not leave it half-done. Finishing is better:
move each remaining case into its family and reduce `executor.ts` to routing. Track it with a
ratchet (`case labels in executor.ts`, must only decrease), the same mechanism already
working for the other three ratchets.

**🚧 Started 2026-08-07 (APP-621).** The ~185 case labels whose entire body was
`familyHandlers.get('X').execute(...)` boilerplate — 21 near-identical blocks — were not logic,
they were a lookup table written longhand. Collapsed into the declarative `EFFECT_FAMILY` map;
`execute()` consults it first and routes, and the switch keeps only genuine inline logic (plus
the two adapter cases `heal_and_draw` and `look_at_top_deck`). **Case labels 344 → 128** (‑63%),
behaviour verified identical (full suite green with the table in place *before* the dead blocks
were deleted). This is NOT a third dispatch mechanism — it is the existing family mechanism as
data. Ratchet + integrity guard: `family-routing-guard.test.ts` (case count may only shrink; no
type handled in both table and switch; every routed family is registered), each proven able to
fail. **Remaining:** the ~128 inline cases still hold real logic; migrating each into its family
drops the ratchet further — the ongoing incremental work.

---

## 6. ✅ DONE — dual sources of truth for card location

A card's zone is represented **twice**: by which array it is in (`player.play`, `hand`,
`discard`) and by `card.zone`. Before the single mover, nothing kept them in sync. `banishCard`
gated on `card.zone` and silently refused to banish cards that were sitting in `player.play` with
a stale zone.

The initial mitigation treated array membership as authoritative and logged disagreements loudly;
the completed mover migration now keeps membership and `card.zone` synchronized at relocation time.

**Implemented approach:** ordinary movement goes through one mover that maintains both
representations. Direct mutation remains guarded by a shrinking ratchet and is limited to audited
operations the mover cannot represent.

Related: `TestHarness.setPlay` generates instanceIds positionally, so **the same card on
both boards gets the same instanceId**. IDs should be unique game-wide.

**🚧 Started 2026-08-07 (APP-622) — the case-mismatch half, measured and fixed.** A detector
run over the full suite (a `card.zone` vs array-membership check on the hot path) turned up the
divergence, and the worst part of it was NOT stale zones — it was **casing**. Zone values lived
in two incompatible representations: the `ZoneType` enum (`ZoneType.Play` === `'Play'`) and bare
lowercase strings (`'play'`). Measured: **46 lowercase assignments** vs 131 enum assignments, and
**6 lowercase comparisons** vs 19 enum comparisons. A comparison across the split silently fails —
`card.zone !== ZoneType.Play` is TRUE for a card written `'play'` — which is precisely the
`banishCard` gate. This is a *silent bug multiplier*, live across the suite.

Normalized all 53 string zone literals in engine source to the `ZoneType` enum. One test
(`utility-effects`) asserted the buggy `'inkwell'` and now asserts `ZoneType.Inkwell` — it had
codified the inconsistency. Guarded by `zone-enum-consistency.test.ts` (no string zone literal
may reappear in engine source), proven able to fail.

**🚧 The single mover — started 2026-08-07 (APP-623).** `moveCardToZone(player, card, toZone)`
in `state.ts` (and `PlayerState.moveCard`, which delegates) is now the one sanctioned relocation:
it removes the instance from EVERY zone array, then adds it once to the target and sets
`card.zone` — so array membership and `card.zone` cannot drift. It works on any player-shaped
object, so mocks stay consistent too. Adopted at the two highest-value flows first: `banishCard`
(the function whose §6 divergence was *documented* — it no longer hand-rolls the play→discard
move) and the zone family's return-to-hand. Contract locked + ratchet in `move-card-guard.test.ts`:
moveCard keeps location consistent (and a raw `.push` provably does not); direct zone-array
mutations in engine source may only shrink (baseline **383**, down from 385 as the two flows
migrated). Both proven able to fail.

**Remaining:** ad-hoc mutation sites still relocate cards by hand; each migration onto
`moveCardToZone` drops the ratchet further — the ongoing incremental work. The value-divergence
the detector still sees (a card in the wrong array with a stale zone) closes as those sites move
onto the single mover. The case-mismatch half — the part that turned every zone comparison into a
coin-flip — is already closed (APP-622).

**✅ DONE 2026-08-12 (APP-623–633).** All ordinary cross-zone relocations now route through
`moveCardToZone`; F3 added named helpers for ordered/temporary deck operations, and F9 routed every
draw through the identity-preserving `drawCard`. The direct-mutation ratchet fell **383 → 19**; the
residual sites are new token/copy creation and cross-owner control changes. The permanent movement,
deck-ordering, draw-identity, and source guards live in `move-card-guard.test.ts`.

---

## 7. 🟡 Test suite: 82% generated, and the generated part is shallow

283,580 of 343,144 test lines are generated. Those tests assert parse *counts*, not
behaviour — which is precisely why 4,800 passing tests coexisted with 264 cards whose
abilities did nothing, and why both faked-coverage incidents (METRIC-001, METRIC-002) were
possible.

The hand-written specs and the four ratchet guards carry nearly all the real signal.

**Recommendation:** stop growing the generated tier. It costs runtime and creates false
confidence. Prefer one execution test per *mechanic* over one shallow test per card — the
pattern that found the All Is Found bug. The ratchets are the right model; extend that idea
rather than the generated tier.

---

## 8. 🟡 Parser: 738 regex sites across 40 files

The owner's existing direction — composition over anchored regexes — is correct and already
has a foothold (the generic verb+target fallback). The recurring failure mode is *not* the
regex count itself but that each site independently constructs AST fragments, so mistakes are
local and invisible: a stray space in one template literal (`` `chosen_${cardType} ` ``) broke
12 cards, and `amount` placed on the effect instead of the target broke All Is Found.

**Recommendation:** parsers should build AST through small typed **constructors**
(`targets.chosenCharacter({count, upTo})`, `effects.putIntoInkwell({...})`) rather than object
literals. A typo becomes a compile error instead of a silent no-op. This is the highest-value
parser change and does not require touching the 738 sites at once — new and edited sites
adopt it first.

**Started 2026-08-07 (APP-620).** `src/engine/abilities/ast.ts` provides `targets.*` and
`effects.*` constructors, each annotated to return `TargetAST` / `EffectAST` so tsc rejects a
misspelled type or a misplaced field. Proven: typoing a constructor's type string (`'self'` →
`'sefl'`) produces `error TS2322` — the exact silent-no-op class, now a red build. Adopted in
the generic verb+target fallback (the composition foothold) as the reference; output verified
identical by the full suite. Locked by `ast-builders.test.ts`. **Adoption is incremental by
design** — the ~1,170 existing literal sites (529 target, 642 effect) migrate opportunistically;
new and edited sites use the constructors. Measured construction hotspots to prioritise which
constructors to add first: targets `chosen_character` (132), `self` (87), `all_characters` (72);
effects `modify_stats` (63), `grant_keyword` (52), `damage`/`banish` (39 each).

---

## Recommended sequence

Ordered by *bug classes eliminated per unit of risk*, not by size:

1. ~~**Unify filter matching** (§2)~~ — ✅ done 2026-08-07 (APP-616).
2. ~~**De-duplicate the AST union** (§4)~~ — ✅ done 2026-08-07 (APP-617).
3. ~~**Unify target resolution** (§3)~~ — ✅ done 2026-08-07 (APP-618/619). Five implementations
   collapsed onto one canonical resolver + one reusable candidate query; see
   [`target-resolution-unification.md`](target-resolution-unification.md).
4. **AST constructors for parsers** (§8) — 🚧 started 2026-08-07 (APP-620): module + composition
   foothold adopted; incremental adoption ongoing.
5. **Finish the family migration** (§5) — 🚧 started 2026-08-07 (APP-621): routing boilerplate
   collapsed to a table, case labels 344 → 128; inline-logic migration ongoing.
6. ~~**Single `moveCard`** (§6)~~ — ✅ done 2026-08-11 (APP-623–631); ordinary relocations now
   preserve zone membership and `card.zone` through one sanctioned mover.

Items 1–3 are the ones that convert this from bandaiding to building. Nothing after §3 is
urgent; nothing before it should wait.

### What NOT to do

- **Don't rewrite the parser.** It is 40 files and 738 sites, and it mostly works — sets 1–10
  parse at ~100%. The problem is fragment construction, not the regex approach.
- **Don't split the god-files for their own sake.** `executor.ts` shrinks naturally from §3
  and §5. Splitting first just moves the duplication around.
- **Don't add another abstraction layer.** There are already two dispatch mechanisms; a third
  makes it worse. Finish one.
