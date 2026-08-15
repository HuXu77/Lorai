import { TestHarness } from '../engine-test-utils';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 event-context / player, batch 7 — challenging_player, challenged_character,
 * opposing_players. The first two read the challenge from the event context; opposing_players
 * is an alias of the "every opponent" player group.
 */
describe('APP-612 target aliases — batch 7 (challenge context / players)', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;
    const resolve = async (type: string, eventContext: any) =>
        executorOf().resolveTargets({ type }, { player: h.getPlayer(h.p1Id), card: { instanceId: 'src' }, eventContext });

    it('the three batch-7 types report as implemented', () => {
        for (const t of ['challenging_player', 'challenged_character', 'opposing_players']) {
            expect(isTargetTypeImplemented(t), `${t} should be implemented`).toBe(true);
        }
    });

    it('challenging_player resolves to the player controlling the challenger', async () => {
        const challenger = { instanceId: 'atk', name: 'Attacker', ownerId: h.p2Id };
        const targets = await resolve('challenging_player', { challenger });
        expect(targets).toHaveLength(1);
        expect(targets[0].id).toBe(h.p2Id);
    });

    it('challenged_character resolves to the challenger card (the defender the source attacked)', async () => {
        const defender = { instanceId: 'def', name: 'Defender', ownerId: h.p2Id };
        const targets = await resolve('challenged_character', { challenger: defender });
        expect(targets).toEqual([defender]);
    });

    it('opposing_players resolves to every opponent, never the controller', async () => {
        const targets = await resolve('opposing_players', {});
        expect(targets.length).toBeGreaterThan(0);
        expect(targets.every((p: any) => p.id !== h.p1Id), 'no self').toBe(true);
        expect(targets.some((p: any) => p.id === h.p2Id), 'includes the opponent').toBe(true);
    });

    it('challenge-context types resolve to nothing when the event has no challenger', async () => {
        expect(await resolve('challenging_player', {})).toEqual([]);
        expect(await resolve('challenged_character', {})).toEqual([]);
    });
});
