# §6 `moveCardToZone` Migration — Status & Handoff

Working state of the §6 single-mover migration (see [`architecture-review.md`](architecture-review.md)
§6). This is a **handoff document** for whoever continues the work. Keep it current: update the
ratchet number and the per-file table as you migrate, and delete it when §6 is done (the ratchet
test is the permanent record).

**Last updated:** after APP-627 (2026-08-11). **Current ratchet: 254** (was 383 at APP-623 start).

---

## What §6 is

A card's location was tracked twice — by which array it sits in (`player.play/hand/discard/deck/
inkwell`) and by `card.zone` — with nothing keeping them in sync. `moveCardToZone(player, card,
toZone)` in [`src/engine/state.ts`](../src/engine/state.ts) is the one sanctioned relocation: it
removes the instance from EVERY zone array, pushes it once to the target, and sets `card.zone`.
Routing every hand-rolled relocation through it makes the two representations unable to drift.

The migration is **mechanical and incremental**: find hand-rolled `array.filter/push/splice/unshift`
relocations, replace each with a `moveCardToZone` call, verify green, commit, lower the ratchet.

## The ratchet (your source of truth)

[`src/tests/engine/move-card-guard.test.ts`](../src/tests/engine/move-card-guard.test.ts) counts
direct zone-array mutations in engine source (excluding `state.ts`) with this regex:

```
/\.(play|hand|discard|deck|inkwell)\.(push|splice|unshift)\(|\.(play|hand|discard|deck|inkwell)\s*=\s*[^;]*\.filter\(/g
```

`BASELINE` may only ever **shrink**. After migrating sites in a file, recompute the exact count and
lower `BASELINE` to it. Compute it the same way the test does:

```bash
node -e '
const fs=require("fs"),path=require("path");
function walk(d){let o=[];for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=path.join(d,e.name);if(e.isDirectory())o.push(...walk(f));else if(e.name.endsWith(".ts")&&!e.name.endsWith(".test.ts")&&!e.name.endsWith(".spec.ts")&&e.name!=="state.ts")o.push(f);}return o;}
const re=/\.(play|hand|discard|deck|inkwell)\.(push|splice|unshift)\(|\.(play|hand|discard|deck|inkwell)\s*=\s*[^;]*\.filter\(/g;
let c=0;for(const f of walk(path.resolve("src/engine")))c+=(fs.readFileSync(f,"utf8").match(re)||[]).length;
console.log("count:",c);'
```

## Progress by file

| File | Start | Now | Commit |
|---|---|---|---|
| `combat/banishment.ts`, `zone-family` return-to-hand | — | done | APP-623 |
| `abilities/families/choice-family.ts` | — | done | APP-624 |
| `abilities/families/opponent-interaction-family.ts` | 39 | 5 | APP-625 |
| `abilities/families/specialized-effects-family.ts` | 21 | 4 | APP-626 |
| `abilities/families/zone-family.ts` | 15 | 5 | APP-626 |
| `effects/resolve.ts` | 59 | 8 | APP-627 |
| **`actions.ts`** | **85** | **85** | **next** |
| **`abilities/families/deck-manipulation-family.ts`** | **82** | **82** | todo |
| **`abilities/executor.ts`** | **42** | **42** | todo |
| everything else (small files) | — | ~23 | ongoing |

Residuals in "done" files are all legitimate exceptions (see below), not unfinished work.

## The migration recipe (per file)

1. List sites: `grep -nE '<the regex above>' <file>`.
2. Read the surrounding context of each — **do not** pattern-replace blind.
3. Replace each **migratable** relocation (see rules) with `moveCardToZone(player, card, ZoneType.X)`.
   - Import it: `import { moveCardToZone } from '../../state';` (adjust depth).
   - Drop the now-redundant `card.zone = ...` set — `moveCardToZone` owns it.
   - Keep unrelated per-card state sets (`ready`, `damage`, `facedown`, `meta`) and any
     `trackZoneChange` calls; capture the from-zone *before* the move if `trackZoneChange` needs it.
   - For `splice(i,1)`/`shift()`/`pop()` removals followed by a push, read the card ref first
     (`const c = arr[i]` / the popped var) and let `moveCardToZone` do the removal — it strips by
     `instanceId` across all zones.
   - **Iterating the same array you're moving out of** (e.g. discard the whole hand): copy first
     (`[...player.hand].forEach(...)`) so removal mid-loop doesn't skip elements.
4. Re-grep the file; confirm only intended exceptions remain.
5. Recompute the count, lower `BASELINE`.
6. Run the gates (below). Commit as the next `APP-6xx`, message `refactor(engine): … (APP-6xx, §6)`.

## What NOT to migrate (leave as-is — these keep the ratchet above zero, and that's correct)

- **Deck top/bottom ordering (F3).** `deck.push` ("top"), `deck.unshift` ("bottom"), `deck.splice(-n)`
  (read top N). `moveCardToZone` only ever pushes to the end of the target array, so it cannot
  express deck position. Any relocation whose destination is the deck *with ordering intent* stays
  hand-rolled until F3 gives us `deckTop()`/`deckBottom()` helpers. (A pure shuffle-in, where order
  is irrelevant, is migratable — judge per site.)
- **Pseudo-zones `'banished'` / `'exile'` (F2).** Not `ZoneType` members; `moveCardToZone` throws on
  them. Leave until F2 folds them into real zones.
- **`addCardToZone` for a *new* instance from a `Card` def.** That's its correct use. Only the
  *existing-instance* misuse is a bug — see F9; the draw idiom is intentionally left for a future
  `drawCard` helper.

## Gates (must all pass before commit)

```bash
npx tsc --noEmit
npx vitest run
npm run test:e2e:fast
```

Expected green baseline: **tsc clean; vitest 514 files / 4,879 tests; e2e:fast 136 passed / 9
skipped.** If e2e drops a test, diff against clean HEAD before assuming regression — a passing-count
change can mean a card's effect now works and a test needs to catch up (this happened in APP-624).

## Next steps, in order

1. **`actions.ts` (85)** — the TurnManager core; highest blast radius. Mostly hand↔discard/play
   relocations (14 `hand.push`, 13 `discard.push`, 13 `discard.filter`, 10 `hand.filter`, some
   `inkwell.push`) plus ~12 deck-ordering that will stay. Go carefully; it's the game loop.
2. **`deck-manipulation-family.ts` (82)** — deck-heavy, so a large share are F3 exceptions; real
   yield is smaller than the count suggests. Expect to leave most `deck.push`/`deck.unshift`.
3. **`executor.ts` (42)** — similar mix; ~8 deck ops.
4. Sweep the remaining small files (`game-actions/*`, `phases/*`, `combat/challenge.ts`, other
   families) for the last stragglers.

## Deferred flags found along the way

All non-blocking, recorded in [`deferred-flags.md`](deferred-flags.md): F1 (manual banish skips
on-banish triggers), F2 (pseudo-zones), F3 (deck ordering conventions), F4 (dual ability dispatch),
F5 (un-awaited effects), F6 (validation not a layer), F7 (debug logging), F8 (play-for-free bypasses
pipeline), F9 (`addCardToZone` re-instances existing cards). If a god-file surfaces more, add them
there rather than fixing inline.
