# Filter Unification — working doc (APP-616)

**Goal:** collapse three independent card-filter implementations into one, so a filter key
means the same thing everywhere. See §2 of [`architecture-review.md`](architecture-review.md)
for why this is the top-priority change.

**Status:** ⏳ in progress — see the chunk table.

---

## The problem in one table

| Function | File | Keys understood |
|---|---|---|
| `checkFilter` | `abilities/executor.ts:1910` | name, cardType, type, opposing/opponent/owner, mine, other/excludeSelf, excludeIds, keyword/hasKeyword, subtypes, subtype, stats, and recursive not/and/or |
| `cardMatchesFilter` | `abilities/ability-system.ts:1301` | cardType, max/minCost, max/minStrength, max/minWillpower, max/minLore, subtype |
| `matchesCardFilter` | `abilities/filters.ts:4` | cardType, subtype |

Overlap: **`cardType` and `subtype` only.** So stat filters work only on the static path and
ownership/identity filters only on the executor path — a card combining both is silently
wrong on both. (APP-613 was exactly this.)

Call sites: `checkFilter` 27 · `cardMatchesFilter` 9 · `matchesCardFilter` 8.

## Semantic conflicts that must be resolved, not averaged

These three do **not** agree on what the same key means. Decisions taken:

| Key | Conflict | Decision |
|---|---|---|
| `cardType` | `cardMatchesFilter` is case-**sensitive** (`card.type !== filter.cardType`); the other two are case-insensitive and special-case `'song'` | **Case-insensitive + song handling.** The case-sensitive version is a latent bug — `'Character'` vs `'character'` silently matched nothing. |
| `subtype` | `cardMatchesFilter` reads `card.classifications`; the other two read `card.subtypes` | **Check both.** Real card data uses `subtypes`; some engine paths populate `classifications`. Matching either is the superset and cannot regress a caller. |
| `subtype` case | `matchesCardFilter` uses case-sensitive `.includes()` | **Case-insensitive**, matching the other two. |
| `type` | `checkFilter` overloads `filter.type` as BOTH a recursion marker (`'not'`/`'and'`/`'or'`) and a card-type check | Preserved exactly. Flagged as a smell to fix later — do not "clean up" while unifying. |
| context | ownership/self keys need `context`; the static path never passed one, so those keys were silently ignored | Context is **optional**, but a context-requiring key with no context **logs an error and fails the match**. Surfacing the gap beats silently passing. |

## Chunks

| # | Chunk | Status |
|---|---|---|
| 1 | New `abilities/card-filter.ts` — superset implementation + unit tests covering every key and every conflict above | ✅ |
| 2 | Point `executor.checkFilter` at it (keep the method as a thin wrapper for its 27 call sites) | ✅ |
| 3 | Point `ability-system.cardMatchesFilter` at it, threading context so ownership keys finally work | ⏳ |
| 4 | Point `filters.ts:matchesCardFilter` at it | ⏳ |
| 5 | Guard test: no file outside `card-filter.ts` may define a filter-matching function | ⏳ |
| 6 | Verify: full vitest + `test:e2e:fast` green, ratchets unmoved or improved | ⏳ |

## Bugs found by unifying (the payoff)

**APP-616-a — `maxStrength` was silently ignored on the effect path.**
Madame Medusa - The Boss is *"banish chosen opposing character with 3 ¤ or less"*, which
parses to `{ opponent: true, maxStrength: 3 }`. `checkFilter` never implemented `maxStrength`
— only `cardMatchesFilter` did, and that one is not on this path — so **any** opposing
character could be banished regardless of strength. `on-play-banish.spec.ts` injected a
strength-5 character and asserted it was banished, i.e. the test encoded the rules violation.

Fixed by the unification itself. The spec now injects both a legal (3 ¤) and an illegal
(5 ¤) target, asserts the illegal one is **not offered**, and asserts it survives.

## Rules for this work

1. **Superset, never "pick one."** Any key any implementation understood must keep working.
   A silently narrowed filter matches fewer cards — the exact failure mode being fixed.
2. **Each chunk ends green and committed.** Do not leave a red tree.
3. Behaviour changes are allowed only where an implementation was demonstrably *wrong*
   (the case-sensitivity ones above), and each is recorded in the table.
4. The unified module takes no dependency on `TurnManager` — it is a pure predicate. Logging
   goes through an injected logger so it stays testable.

## Verification log

| Chunk | vitest | e2e:fast | Notes |
|---|---|---|---|
| baseline | 502/502 files, 4,815 tests | 136/0/9 | starting point |
| 1 | 503/503 files, 4,838 tests | n/a (nothing wired) | 23 unit tests for the new module |
| 2 | 503/503 files, 4,838 tests | 136/0/9 | executor delegates; **found a real rules bug** (below) |
| 1 | new module only,  unit tests | n/a (nothing wired yet) | superset built; conflicts resolved per the table above |
