# Deferred Flags

Issues surfaced **in passing** during the architecture-review migration (see
[`architecture-review.md`](architecture-review.md)) that were deliberately **not** fixed at the
time, to keep each change focused and low-risk. Recorded here so they are not lost. None are
blocking; each notes where it lives, why it matters, and a suggested direction.

When you fix one, delete its entry (git history keeps the record) or mark it `✅ DONE (APP-xxx)`.

---

## F1 — Manual "banish" paths don't fire on-banish triggers ✅ DONE (APP-632)

**Where:** `src/engine/abilities/families/opponent-interaction-family.ts` — the
`opponent_choice_banish`, `opponent_banish_character`, `pay_lore_to_prevent_banish`, and
`opponent_choice_action` (banish action) cases.

**What:** These relocate a character play → discard directly (now via `moveCardToZone`, prior to
APP-625 via hand-rolled `filter`+`push`). That moves the card correctly, but it is **not** a real
banishment: on-banish triggered abilities ("When this character is banished, …"), Resist
interactions, and any banish-driven effect clearing never fire. A card that reads "When this is
banished, draw a card" does nothing when removed this way.

**Why it matters:** Silent rules divergence — the card ends up in the right zone, so it looks
correct, but abilities are skipped. Same *shape* of bug as the §6 zone/array divergence: right
location, wrong surrounding state.

**Resolution (2026-08-12):** All six opponent-interaction banishment flows now await the canonical
`banishCard` entry point and pass the source card as banisher where applicable. This restores state
reset, discard placement, `CARD_BANISHED`, and legacy on-banish effects. Behavior coverage proves a
draw-on-banish ability fires through opponent choice and that simultaneous choices emit once per
banished card.

---

## F2 — Off-book pseudo-zones (`'banished'`, `'exile'`) outside the ZoneType enum ✅ DONE (APP-632)

**Where:**
- `opponent-interaction-family.ts` (`opponent_pay_to_banish_self`, `opponent_together_choice_banish`)
  set `card.zone = 'banished'` after removing from `play`, pushing to **no** array. Grep: `zone = 'banished'`.
- `zone-family.ts` (`executeExile` / `executeReturnFromExile`) removes from play/hand/discard and
  pushes to an ad-hoc `owner.exile` array with `card.zone = 'exile'`.

**What:** Neither `'banished'` nor `'exile'` is one of the five real zones
(deck/hand/play/discard/inkwell) or a `ZoneType` enum member. `'banished'` has no backing array at
all (the card vanishes); `'exile'` has a backing array but one `moveCardToZone` doesn't know about.
Both are the sites `moveCardToZone` **cannot** absorb, which is why they remain in the §6 ratchet.

**Why it matters:** A card in an off-book zone is state nothing else iterates. For `'banished'`,
Lorcana has no persistent banished zone — banished characters go to the discard pile — so it is also
a rules bug, not just a modeling one.

**Resolution (2026-08-12):** The fake `'banished'` state now uses canonical banishment and therefore
lands in discard. Repository-wide usage showed that `exile` was dead scaffolding—no parser or card
emitted either effect—and Lorcana has no persistent exile zone, so its AST variants, routing, and
ad-hoc `player.exile` state were deleted. The zone guard now prevents either pseudo-zone model from
returning. Removing those mutations lowered the §6 ratchet **89 → 83**.

---

## F3 — Conflicting deck top/bottom ordering conventions across files ✅ DONE (APP-633)

**Where:**
- `abilities/executor.ts` (`play_revealed_card_for_free` / `putRevealedOnBottom`) comments:
  *"end of array = top, start = bottom"* — puts a card on the bottom with `deck.unshift`.
- `opponent-interaction-family.ts` (`opponent_reveal_top`) comments a `deck.push` as *"Bottom"*.

**What:** Two files disagree on which end of the `deck` array is the top. `moveCardToZone` always
`push`es to the target array, so it cannot express "top vs bottom of deck" either way — which is
why the deck-ordering sites remain in the ratchet.

**Why it matters:** Any effect that cares about deck order (scry-to-bottom, put-on-top, mill) is a
coin-flip for correctness depending on which file's assumption it inherited.

**Resolution (2026-08-12):** `state.ts` now defines the single convention: index 0 is the bottom
and the final entry is the top. Named peek/take/place helpers own every deck-end choice; a source
guard rejects direct deck `push`/`unshift`/`pop`/`shift`/`splice` outside that module. Migrating the
opponent reveal flow exposed and fixed the documented bug: it had peeked/removed the bottom card
and then used a top insertion for its "bottom" outcome. Ordering and placement contracts now have
behavior tests.

---

## F4 — Two ability-dispatch mechanisms run side by side ✅ DONE (APP-636)

**Where:** `game-actions/play-card-action.ts` and `actions.ts` `resolveEffect`. Play emits
`CARD_PLAYED` via the event bus **and** hand-rolls per-trigger loops (`on_play`, `on_play_song`,
`on_character_played`, `on_play_other`, `on_targeted`).

**What:** The two paths overlap. `handleShift` already carries a guard comment: don't re-run
`CARD_PLAYED` abilities in the manual loop because `emitEvent` already fired them — doing both fired
them twice *and* bypassed their `triggerFilter`.

**Why it matters:** Double-fire and filter-bypass bugs are easy to reintroduce; correctness depends
on remembering the guard at every play site. The architecture-review's "What NOT to do" explicitly
says finish converging onto one dispatch mechanism rather than adding a third.

**Resolution (2026-08-12):** Play, Shift, paid Songs, sung Songs, and direct card targets now emit
only their canonical events; the five hand-written trigger loops were deleted. The public
`SingSong` action is now a thin adapter over the normal play pipeline, choice events are awaited,
and each singer in Sing Together emits one ordered `CARD_SINGS_SONG`. The event bus delegates card
predicates to the canonical filter matcher, including Song typing, object-shaped cost/strength
bounds, and self exclusion. Behavior tests pin exact event counts/order, target choice dispatch,
paid-vs-sung Song semantics, singing self-filters, and a source guard prevents the legacy loops from
returning.

---

## F5 — Un-awaited `resolveEffect` inside `forEach` loops ✅ DONE (APP-635)

**Where:** `play-card-action.ts` — the `on_play_song` and `on_character_played` loops call
`turnManager.resolveEffect(...)` without `await` inside `forEach`.

**What:** Fire-and-forget async. Resolution order between these triggers and subsequent steps is left
to promise scheduling, not game rules.

**Why it matters:** For a rules engine, trigger ordering is observable and must be deterministic;
un-awaited effects can interleave unpredictably, especially once any of them awaits a player choice.

**Resolution (2026-08-12):** All manual play-trigger loops were first made deterministic with
`for…of` + `await`, including both song paths, `on_character_played`, and the adjacent
`on_play_other` loop. F4/APP-636 subsequently removed those loops after their event equivalents
were complete. All remaining play/choice event emission is awaited, and regression tests pin
stable event order through the single dispatcher.

---

## F6 — Play validation is interleaved with mutation, not a layer ✅ DONE (APP-637)

**Where:** `play-card-action.ts` — `handleNormalPlay` braids cost calc, cost-reduction consumption,
the ink check, ink payment, and hand removal together; the play-restriction check is a separate
inline block at the top of `executePlayCard`.

**What:** There is no standalone `canPlayCard(player, card, opts) → { ok, reason }`. "Can this be
done?" is answered in a different shape per action and always fused with "now do it."

**Why it matters:** Hard to unit-test playability in isolation, easy for one action's rules to drift
from another's. `canShift` in `turn-manager/card-play-helpers.ts` is the pattern to mirror.

**Resolution (2026-08-12):** `card-play-helpers.ts` now exposes one pure `canPlayCard` preflight
for normal, Shift, and Sing attempts. `play-card-action.ts` prepares costs and candidates without
changing gameplay state, obtains one verdict, and only then dispatches to mutation-only execution
handlers. Phase, hand membership, action restrictions, Shift legality/cost, singer readiness/value,
and normal affordability no longer live between mutations. This also fixes the concrete state leak
where an unaffordable play consumed a one-use cost reduction before returning `false`. Direct
predicate tests, failed-attempt state snapshots, and a source-order guard pin the boundary.

---

## F7 — Debug `console.*` scaffolding in the hot play path ✅ DONE (APP-638)

**Where:** `play-card-action.ts` — several `console.error`/`console.log` `[PlayCard-DEBUG]` /
`[PlayCard-Sing-DEBUG]` lines in the normal-play and sing removal paths.

**What:** Raw console logging (not through `turnManager.logger`) left in the card-play flow.

**Why it matters:** Noise, and it bypasses the logger's levels/formatting. Harmless but untidy.

**Resolution (2026-08-13):** Removed the six raw console calls and their temporary hand-size/ID
diagnostic scaffolding from normal and sung-card relocation. The F6 preflight already guarantees
that the exact card instance is in hand before execution begins, while `moveCardToZone` owns the
actual relocation. A source guard now rejects all direct `console.*` calls and the old debug marker
strings in the card-play hot path.

---

## F8 — Cards played "for free" bypass the play pipeline ✅ DONE (APP-634)

**Where:** `specialized-effects-family.ts` — `play_named_card_free`, and the no-UI fallback in
`play_from_hand`, move a card hand → play with a bare relocation (now `moveCardToZone`). Contrast the
real path in the same file's `play_from_hand`, which calls `turnManager.playCard(...)`.

**What:** These land the card in play but skip everything `playCard`/`handlePermanentCard` does:
ability registration with the ability system, `CARD_PLAYED` / on-play triggers, enters-exerted
handling. Same *shape* as F1 (banish) — right zone, missing surrounding resolution.

**Why it matters:** A "play this card for free" effect on a character with an on-play ability (or that
other cards trigger off) silently does nothing beyond appearing in play. The card's own listeners
also never register, so its later triggers won't fire.

**Resolution (2026-08-12):** Both the no-choice `play_from_hand` fallback and
`play_named_card_free` now await `turnManager.playCard` with the correct free-play option. They no
longer relocate cards directly. Family-level tests lock the delegation contract, and a real
play-pipeline regression test proves a free play spends no ink while still registering the card,
emitting `CARD_PLAYED`, recording `turnPlayed`, and applying enters-play-exerted behavior.

---

## F9 — `addCardToZone` used to relocate EXISTING instances re-instances the card ✅ DONE (APP-633)

**Where:** The draw idiom `const c = deck.pop()!; player.addCardToZone(c, ZoneType.Hand)` recurs
throughout `effects/resolve.ts` (e.g. `draw_then_discard`, `conditional_draw_on_move`,
`reveal_and_guess`) and elsewhere. A handful of discard sites did the same
(`hand.filter(...)` + `addCardToZone(card, Discard)`) — those were fixed in the APP-627 §6 pass by
routing through `moveCardToZone`; the **draw** occurrences remain.

**What:** `addCardToZone(card, zone)` is built to instantiate a `Card` *definition* — it assigns a
fresh `instanceId`, resets `ready`/`damage`, and re-parses abilities (`state.ts`). Handing it an
existing `CardInstance` therefore creates a **second** instance with a new id; the original object
(already popped) is dropped. So a card's `instanceId` silently changes every time it is drawn.

**Why it matters:** Any effect that captured a deck card's `instanceId` (scry-then-draw, "reveal top
then put into hand") can't find it after the draw. The scattered "don't create duplicate!" comments
in `resolve.ts` are developers working around exactly this.

**Resolution (2026-08-12):** All draw paths now use `drawCard`, which removes the top card and
routes that same object through `moveCardToZone`. Reveal/search-to-hand and the remaining existing-
instance `addCardToZone` sites were migrated too, including challenge banishment and revealed play.
The contract test proves object identity, `instanceId`, readiness, and damage survive a draw; the
source guard prevents engine code from calling `addCardToZone` to relocate an existing instance.
