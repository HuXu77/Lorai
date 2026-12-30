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
| `npx vitest run` | **556 files, 5046 tests, 0 failures** |
| Direct zone-array mutations (ratchet) | **4** (was 19; §6 residuals only — 2× play-from-discard, banish-ally, gain_control cross-owner) |
| `executor.ts` dispatch case labels (ratchet) | **23** (§5/B1 at its natural floor; was 34) |
| `APP-612` unimplemented target types / cards | **0 / 0 — CLEARED** (was 50 / 81) |
| Dead events / affected cards (ratchet) | **0 / 0 — cleared** |
| Hand-rolled heal-reduction sites outside `healing.ts` | 2 (both damage-MOVE) |
| Inert songs (ratchet) | 0 (was 2; A8 done) |
| `APP-612` unresolved target types → no-op | **0 cards (was ~81) — every producer now resolves** |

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
| A6 | `card_enters_play` dead | 2 cards | Moved the exert choice onto `exert_self` (executor prompts) + self-gated `CARD_ENTERS_PLAY` emit. **Dead-event class fully cleared** | ✅ **done 2026-08-13** (APP-614) |
| A7 | `APP-612` unresolved target types | ✅ **0 / 0 — CLEARED** (was 50 / 81) | Implement each branch + add to `IMPLEMENTED_TARGET_TYPES`+`TargetAST`, drop the ratchet. Check every producing card first (aliases lie). **All 25 batches done** (batches 13–25 on 2026-08-15/17). **The entire cost-modifier-marker class is now cleared** (batches 13–15) — and each also fixed the cost plumbing the markers hang off: b13 `next_card_played` (cost-family, Lantern-class); b14 `play` (getModifiedCost read filter/amount off the marker + honour `location_has_character`, Belle's House was reducing ALL types); b15 `move_to_location`+`player_move_cost` (getModifiedMoveCost honours the character filter [Jolly Roger no longer frees non-Pirates], ownership, RLS's `conditional`/negative-sign, and move_to_location reductions on any controlled card [Map is an Item]; Raksha's once_per_turn cap is a documented separate limitation). **Batch 16** fixed the `play_for_free` target-filter bug (behavioral). **B17** cleared `character` (Pride Lands discard-play). **B18** `chosen_character_at_location` (Training Grounds). **B19–21 built the opponent-forced-choice mechanic**: `each_player_chooses` (Metal Scorpion), `opponents_choose_action`+improved `opponent_choice_action` (Tamatoa/Disastrous/Fortunate Hit/Be King → `opponent_chosen`/`opponent_chosen_character`), `opponent_choice_return` (Daisy Duck → `opponent_character`), `global_banish_except_chosen` (Cataclysmic Cyclone → `each_opponent_chooses_one_card_to_keep`). **B22** `self_and_chosen_other` (Tuk Tuk/Russell/Carl). **B23** `chosen_characters` (Gumbo Pot/Voyage; count threaded from the effect). **B24** `card_put_under_this_turn` (Graveyard; also fixed `detachCard` so under-cards don't dangle). **B25** `card_from_hand` — the last blocker, Hades - Double Dealer, got a real feature: `use-ability` now banishes a *chosen other character* for the cost (was self-banish) and records it, and a new `play_card` effect (routed via the deck-manipulation family) plays a hand card matching the `same_as_banished` sentinel for free. **Every target type a real card produces now has a resolver branch; the ratchet guards against regressions only.** | ✅ **done 2026-08-17** (APP-612) |
| A8 | `APP-701` inert songs | 2 (The Islands I Pulled from the Sea, We Know the Way) | The Islands → `search_deck` override; We Know the Way → bespoke `we_know_the_way` handler. Both have passing execution tests; inert ratchet **2 → 0** | ✅ **done 2026-08-14** (APP-701) |

**Track A is complete.** The dead-event class (A1–A6, APP-614) is fully cleared — 27 cards revived,
ratchet 0/0, re-verified independently 2026-08-17. **A8** (inert songs, APP-701) is done — ratchet
2 → 0. **A7** (APP-612 no-target types) is done — **50/81 → 0/0** across 25 batches (2026-08-14 → 08-17).
All three APP-614/612/701 guards now stand purely as regression fences.

> Reusable capabilities built into `event-bus.ts` along the way: `fromZone`/`toZone` (A2); a
> `CARD_MOVED_TO_LOCATION` self-gate + `destination:'self'`/`sourceType` (A3); a `destinationType`
> array + `destination:'self'` generalized to a host card + a `CARD_PUT_UNDER` self-gate (A4); a
> `CARD_ENTERS_PLAY` self-gate (A6). Check each new event's listeners for the gating they need
> BEFORE emitting — an unfiltered emit is worse than silence.

---

## Track B — Architectural finish (the "half-done" work)

Refactors, not bugs. Lower urgency (review: "nothing after §3 is urgent"), but they are what stops
Track A bugs recurring.

| # | Item | Scope | Status |
|---|---|---|---|
| B1 | §5 finish family migration | inline case labels in `executor.ts` still hold real logic; **ratchet 128 → 96** (→ deck_manipulation: put_on_top/put_on_bottom/mill/mill_until/look_at_top; → stat: set_strength/set_willpower/add_counter/modify_stats_by_count; → ready_exert: exert_self/ready_self/cant_ready; → damage: move_damage; → prevention: prevent_next_damage; → specialized: create_copy/counter_ability/flashback/create_token/area_effect/ward/gain_control/reveal_hand; → zone: sacrifice/vanish/put_top_card_under; → deck_manipulation: tutor_specific/reveal_and_draw/discard_to_hand_size; → utility: cascade/each_player_chooses_action/play_additional_card; → choice: discard_chosen; 2026-08-13). **Re-scoped to the execute() dispatch switch (34) 2026-08-14; then 2026-08-17: 34 → 23** — lose_lore/lore_loss→draw_lore, additional_ink/ink_from_hand/enters_with_damage→utility, keyword(Boost)/boost/put_card_under→zone, gain_lore→draw_lore, discard→choice, exert→ready_exert. | ✅ **at natural floor 2026-08-17** — the remaining 23 are genuinely inline: ability wrappers (activated/triggered/static/resolution), control flow (sequence/conditional/for_each), transform-and-delegate adapters (heal_and_draw/look_at_top_deck), core draw/damage/heal (propagated returns), choice/play orchestration (modal/play_for_free), and metadata no-ops (sing_cost). |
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
