import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';
import { ZoneFamilyHandler } from '../../engine/abilities/families/zone-family';

/**
 * Guard for the target-resolution unification (APP-619, fold #4).
 *
 * `BaseFamilyHandler` used to carry a SECOND target resolver — a 4-type reimplementation
 * (`self`, `all_characters`, `chosen`, `chosen_character`) that fell through to `return []`
 * on everything else. Inherited by all 16 family handlers, it was a silent no-op waiting to
 * happen: any handler resolving a type outside those four would quietly resolve nothing.
 *
 * Measured 2026-08-07, it was reached ZERO times (every subclass delegated to the executor's
 * ~60-type resolver, and production always supplies a real executor). It was dead code that
 * nonetheless embodied the one pattern this repo forbids. The fold deleted it: there is now
 * ONE `resolveTargets`, in the base, delegating to `EffectExecutor.resolveTargets`, and it
 * THROWS if no executor is present rather than silently resolving nothing.
 *
 * This guard locks all three properties:
 *   1. No family handler reimplements target resolution (only the base has resolveTargets,
 *      and it does not switch on target-type string literals).
 *   2. A handler delegates to executor.resolveTargets.
 *   3. A handler with no usable executor FAILS LOUDLY — never returns [].
 */

const FAMILIES_DIR = path.resolve(__dirname, '../../engine/abilities/families');

describe('Family-handler target resolution stays unified', () => {
    it('no family handler reimplements resolveTargets — only the base delegates', () => {
        const offenders: string[] = [];
        for (const file of fs.readdirSync(FAMILIES_DIR)) {
            if (!file.endsWith('.ts') || file === 'base-family-handler.ts' || file === 'index.ts') continue;
            const src = fs.readFileSync(path.join(FAMILIES_DIR, file), 'utf8');
            // A subclass calling resolveTargets is fine; DEFINING one re-forks the resolver.
            if (/\bresolveTargets\s*\([^)]*\)\s*:\s*Promise/.test(src)) {
                offenders.push(file);
            }
        }
        expect(
            offenders,
            'These family handlers define their own resolveTargets, re-forking the resolver. ' +
            'Delete the override; the base already delegates to EffectExecutor.resolveTargets.'
        ).toEqual([]);
    });

    it('the base resolver does not switch on target-type string literals (no second resolver)', () => {
        const src = fs.readFileSync(path.join(FAMILIES_DIR, 'base-family-handler.ts'), 'utf8');
        // The deleted reimplementation branched on these literals. Their reappearance means a
        // resolver has been re-grown inside the base instead of delegating to the executor.
        const forbidden = ["'all_characters'", "'chosen_character'", "target.type ==="];
        const found = forbidden.filter(f => src.includes(f));
        expect(
            found,
            'base-family-handler.ts appears to resolve targets itself again. Delegate to the ' +
            'executor instead — target resolution has exactly one implementation.'
        ).toEqual([]);
    });

    it('delegates target resolution to the executor', async () => {
        const sentinel = [{ name: 'RESOLVED_BY_EXECUTOR' }];
        let received: any;
        const fakeExecutor = {
            turnManager: { logger: { debug() { }, warn() { }, error() { } } },
            resolveTargets: async (target: any) => { received = target; return sentinel; },
        };
        const handler = new ZoneFamilyHandler(fakeExecutor);
        const out = await (handler as any).resolveTargets({ type: 'chosen_opposing_character' }, { player: {} });
        expect(out).toBe(sentinel);
        expect(received).toEqual({ type: 'chosen_opposing_character' });
    });

    it('FAILS LOUDLY when no executor is available — never a silent []', async () => {
        // A bare turnManager mock, exactly what the pre-fold silent path was reached through.
        const handler = new ZoneFamilyHandler({
            turnManager: { logger: { debug() { }, warn() { }, error() { } } },
        });
        await expect(
            (handler as any).resolveTargets({ type: 'chosen_opposing_character' }, { player: {} })
        ).rejects.toThrow(/no executor\.resolveTargets/);
    });
});
