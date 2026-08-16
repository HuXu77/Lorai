import { TestHarness } from '../engine-test-utils';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 11 — affected_characters / exerted_characters.
 *
 * These are the "THEY / THOSE characters" reference in a compound effect ("Ready chosen
 * character. THEY can't quest" — Fan the Flames; "Those characters can't ready" — Ursula's
 * Plan). The preceding effect threads what it acted on via context.targets; this branch is the
 * resolution half of that (end-to-end also needs the sequence to thread targets).
 */
describe('APP-612 target aliases — batch 11 (affected/exerted characters)', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;
    const resolve = async (type: string, ctx: any) =>
        executorOf().resolveTargets({ type }, { player: h.getPlayer(h.p1Id), card: { instanceId: 'src' }, eventContext: {}, ...ctx });

    it('both types report as implemented', () => {
        expect(isTargetTypeImplemented('affected_characters')).toBe(true);
        expect(isTargetTypeImplemented('exerted_characters')).toBe(true);
    });

    it('resolve to exactly the characters the preceding effect acted on (context.targets)', async () => {
        const acted = [{ instanceId: 'a1', name: 'One' }, { instanceId: 'a2', name: 'Two' }];
        expect(await resolve('affected_characters', { targets: acted })).toEqual(acted);
        expect(await resolve('exerted_characters', { targets: acted })).toEqual(acted);
    });

    it('resolve to nothing when the preceding effect threaded no targets', async () => {
        expect(await resolve('affected_characters', {})).toEqual([]);
        expect(await resolve('exerted_characters', {})).toEqual([]);
    });
});
