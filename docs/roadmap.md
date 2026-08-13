# Engine Roadmap — resolving the open issues

**Created 2026-08-13.** Consolidates every open issue from [`architecture-review.md`](architecture-review.md),
[`deferred-flags.md`](deferred-flags.md) and [`e2e-bug-log.md`](e2e-bug-log.md) into one prioritized
plan. This is the tracking doc: update the status column as chunks land; when a track empties, delete it.

Treat status docs and coverage numbers as **claims to verify**, not facts — every number below was
remeasured, not copied. Re-derive before trusting.

---

## Ground truth (verified 2026-08-13)

| Check | Value |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx vitest run` | **527 files, 4931 tests, 0 failures** |
| Direct zone-array mutations (ratchet) | 19 |
| `executor.ts` case labels (ratchet) | 128 |
| Dead events / affected cards (ratchet) | **1 / 2** |
| Hand-rolled heal-reduction sites outside `healing.ts` | 2 (both damage-MOVE) |
| Inert songs (ratchet) | 2 |
| `APP-612` unresolved target types → no-op | ~81 cards |

F1–F9 are complete. §1–§3 (filter / AST / target-resolution unification) and §6 (single mover) are done.

---

## The unifying insight

Every remaining **silent-failure** class has the same root cause the architecture review named:
**a game concept implemented at many sites instead of one.** When an effect is scattered, there is
no single place to (a) emit its event, (b) apply its filter, or (c) resolve its targets — so the
surrounding resolution is silently skipped at some subset of sites.

- `card_healed` was dead because "remove damage" lived at 8 sites → no emit point. **Fixed 2026-08-13**
  by centralizing into `healCharacter` (combat/healing.ts). ← the pattern to repeat.
- `card_returned_to_hand` / `card_moved_to_location` are dead for the same reason (return-to-hand
  executes at 3+ sites; move-to-location similarly).
- The recalculate opposing-board bug is the scattered *static-stat application* (recalculate ↔
  `getModifiedStat`) — the hardest instance, explicitly last.

**So the highest-leverage work is centralization, and each centralization pays a bug fix.** Do NOT
point-patch a single site; that satisfies a ratchet while leaving the other sites silently broken
(the exact METRIC/partial-parse trap).

**Definition of done for every chunk below:** one sanctioned function/path; all sites routed; a
behavioral test whose NEGATIVE assertion (what must NOT happen) fails against the old code; a ratchet
that may only shrink; `tsc` clean; full suite green.

---

## Track A — Silent-failure elimination (highest value/risk)

The review's core thesis. Each item is a real bug class invisible to a green suite.

| # | Item | Scope | Approach | Status |
|---|---|---|---|---|
| A1 | `card_healed` dead | 6 cards | Centralize heal → emit `CARD_HEALED` | ✅ **done 2026-08-13** (APP-614) |
| A2 | `card_returned_to_hand` dead | 3 cards | Centralize return-to-hand → emit `CARD_RETURNED_TO_HAND`; **required bus support for the `fromZone` filter** (play-bounce vs discard-return) | ✅ **done 2026-08-13** (APP-614) |
| A3 | `card_moved_to_location` dead | 5 cards | Centralize move → emit; **built bus self-gate + `destination`/`sourceType` filters + `destination_lore`** | ✅ **done 2026-08-13** (APP-614) |
| A4 | `card_put_under` dead | 9 cards | Centralize placement → emit; **also unified the dual `cardsUnder`/`meta.cardsUnder` representation**; added bus `destinationType` + `destination:'self'` (host) gating | ✅ **done 2026-08-13** (APP-614) |
| A5 | `character_chosen_for_support` dead | 2 cards | `applySupport` emits with the chosen character as event target (`trigger_target`) | ✅ **done 2026-08-13** (APP-614) |
| A6 | `card_enters_play` dead | 2 cards | ⚠️ NOT an alias — "may enter play exerted to give…" is a play-time choice; needs real handling, not a `card_played` rename. **Last dead event** | ☐ (needs design) |
| A7 | `APP-612` unresolved target types | ~81 cards | Implement each branch + add to `IMPLEMENTED_TARGET_TYPES`+`TargetAST`, drop the ratchet. Check every producing card first (aliases lie) | ☐ ongoing |
| A8 | `APP-701` inert songs | 2 (The Islands I Pulled from the Sea, We Know the Way) | Extend generic verb+target composition; **execution** test required before dropping ratchet (parse is not evidence) | ☐ |

**Sequence A4 → A5** next: the tractable "centralize-then-emit" twins of the completed A1/A2/A3,
each self-contained with a clear negative test. A7/A8 are ongoing per-card grind.

> Reusable capabilities now in `event-bus.ts`: `fromZone`/`toZone` (from A2), and a
> `CARD_MOVED_TO_LOCATION` self-gate + `destination:'self'`/`sourceType` filters (from A3). Check
> each new event's listeners for the gating they need BEFORE emitting — an unfiltered emit is worse
> than silence.

---

## Track B — Architectural finish (the "half-done" work)

Refactors, not bugs. Lower urgency (review: "nothing after §3 is urgent"), but they are what stops
Track A bugs recurring.

| # | Item | Scope | Status |
|---|---|---|---|
| B1 | §5 finish family migration | 128 inline case labels in `executor.ts` still hold real logic | ☐ ongoing — migrate each into its family; the `family-routing-guard` ratchet drops as you go |
| B2 | §8 AST constructors adoption | ~1,170 literal target/effect sites | ☐ ongoing — new/edited sites use `ast.ts` constructors; migrate opportunistically |

The user's handoff names **B1 (§5)** the highest-value remaining *architectural* area.

---

## Track C — Live correctness bugs

Confirmed wrong behavior, distinct from the silent-failure classes.

| # | Item | Where | Difficulty | Status |
|---|---|---|---|---|
| C1 | Opposing static buffs hit the wrong board | `effects/recalculate.ts` (`modify_stats`/`grant_keyword` iterate `player.play`, the controller's own board) | **Hard** — entangled with the recalculate ↔ `getModifiedStat` dual-application; this is the tail of the §3 #1/#2 merge, explicitly last | ☐ |
| C2 | `APP-608` "if you used Shift to play them" dropped | parser — clause has no AST representation | Medium — represent as a trigger condition + enforce in trigger filter | ☐ |
| C3 | `APP-601/603/604` marked FIXED but never independently verified | Boost UI badge / Alert / Shift variants | Small — re-verify against the cards; either confirm or reopen | ☐ |

Do **C1 last**, folded into B1/§3 tail — it is not a standalone patch.

---

## Track D — Cleanup & integrity

| # | Item | Status |
|---|---|---|
| D1 | `TestHarness.setPlay` gives the same card on both boards the **same** instanceId — IDs should be game-wide unique | ☐ |
| D2 | `NOISE-001` — `[DEBUG-*]` logs emitted via `console.error`; route through a leveled logger | ☐ |
| D3 | `APP-001b` — ability name missing from compound/choose-one prompts | ☐ |
| D4 | Doc staleness: regenerate `coverage-matrix.md`; refresh or retire `project_status.md`, `TEST_GUIDE.md` counts (still cite ~4,800 tests) | ☐ |
| D5 | The ~130 cards flagged with a dropped `fullTextSections` section (upper bound; ~80% genuine) — per-card confirmation | ☐ |

---

## Recommended order

1. **A2, A3, A4** — finish the centralize-then-emit dead-event twins (each a discrete bug-class kill).
2. **B1 (§5)** in parallel — chip the executor case count down; this is where A-track scatter gets
   permanently cured.
3. **A7** — grind the `APP-612` no-target ratchet down as target types get real branches.
4. **C1** folded into the §3 tail once B1 has reduced the executor surface.
5. **Track D** opportunistically.

Everything in Track A is "bug classes eliminated per unit of risk" — the review's stated priority
ordering. Track B is what makes Track A stay fixed. Track C1 is the one genuinely hard remaining bug.
