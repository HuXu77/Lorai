# AST De-duplication — working doc (APP-617)

**Goal:** one declaration per `type` name in each AST union, so TypeScript can actually check
effect shapes. §4 of [`architecture-review.md`](architecture-review.md).

**Status:** ✅ **complete.** 101 redundant declarations removed; guarded.

---

## Measured starting point

| Union | Distinct names | Duplicated | Redundant lines |
|---|---:|---:|---:|
| `Expression` | 5 | 0 | 0 |
| `TargetAST` | 53 | 0 | 0 |
| `ConditionAST` | 40 | 1 | 1 |
| `EffectAST` | 283 | **97** | **100** |

Of the 97 duplicated names in `EffectAST`:

- **22 are byte-identical** — the extra lines are pure noise, safe to delete.
- **75 have DIFFERENT shapes.** This is the part that matters. Examples:

```ts
{ type: 'return_from_discard', filter?: { cardType?: string, name?: string }, optional?: boolean }
{ type: 'return_from_discard', target: TargetAST, destination: 'hand' | 'deck' }
{ type: 'return_from_discard', target: TargetAST, destination?: string }
```

## Why this matters (and why nothing "broke")

In a union, `{type:'x', a: string} | {type:'x', b: number}` accepts a value matching *either*.
So the compiler never complained — it simply had no single shape to check against. Narrowing
on `type === 'x'` yields the union of every variant, and the codebase leans on `as any`
heavily enough that the resulting looseness is invisible.

That is how `play_from_discard` came to be declared three times with different shapes while a
handler read a property only one of them declared, and how the dead `chosen_from_discard`
target survived unnoticed.

## Merge rule (mechanical, least-restrictive)

For each duplicated name, emit **one** declaration where:

- the property set is the **union** of all variants' properties;
- a property is **required only if it is required in every variant**, otherwise optional;
- if variants declare different types for the same property, the declared type becomes the
  union of them (collapsing to `any` if any variant used `any`).

This is strictly **more permissive** than the status quo — every value assignable before is
still assignable — so it cannot break a call site. It does not *tighten* types; that is
follow-up work, and doing it here would conflate a mechanical change with a behavioural one.

## Chunks

| # | Chunk | Status |
|---|---|---|
| 1 | Merge duplicates in `ConditionAST` (1) and `EffectAST` (97) via the rule above | ✅ |
| 2 | Guard test: no `type` name may be declared twice within a union | ✅ |
| 3 | Verify: `tsc` clean, full vitest, `test:e2e:fast` | ✅ |

## Verification log

| Chunk | tsc | vitest | e2e:fast |
|---|---|---|---|
| baseline | clean | 504/504 files, 4,841 | 136/0/9 |
| after merge | clean | 504/504 files, 4,841 | — | 101 lines removed, 0 duplicates remain in any union |
| + guard & flag fix | clean | 505/505 files, 4,845 | 136/0/9 | |

## Result

All four unions now declare each name exactly once. Example merge — the three conflicting
`return_from_discard` declarations became:

```ts
| { type: 'return_from_discard', filter?: { cardType?: string, name?: string },
    optional?: boolean, target?: TargetAST, destination?: 'hand' | 'deck' | string }
```

`play_for_free`'s `filter: {cardType, maxCost}` and `filter: any` collapsed to `any`, per the
rule. Guarded by `no-duplicate-ast-members.test.ts`, verified able to fail by injecting a
duplicate `mill` member.
