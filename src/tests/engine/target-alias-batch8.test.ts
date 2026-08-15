import { TestHarness } from '../engine-test-utils';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 owner-of-chosen & revealed, batch 8.
 *   - owner_of_chosen / target_owner / controller_of_banished → the PLAYER owning the card that
 *     was just chosen/targeted/banished (from context.targets): "their player gains lore", etc.
 *   - revealed_card → the card just revealed (from the event context).
 */
describe('APP-612 target aliases — batch 8 (owner-of-chosen / revealed)', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;
    const resolve = async (type: string, ctxExtra: any) =>
        executorOf().resolveTargets({ type }, { player: h.getPlayer(h.p1Id), card: { instanceId: 'src' }, eventContext: {}, ...ctxExtra });

    it('the four batch-8 types report as implemented', () => {
        for (const t of ['owner_of_chosen', 'target_owner', 'controller_of_banished', 'revealed_card']) {
            expect(isTargetTypeImplemented(t), `${t} should be implemented`).toBe(true);
        }
    });

    it('owner-of-chosen family resolves to the OWNER of the chosen card', async () => {
        const chosen = { instanceId: 'ch', name: 'Chosen', ownerId: h.p2Id };
        for (const type of ['owner_of_chosen', 'target_owner', 'controller_of_banished']) {
            const targets = await resolve(type, { targets: [chosen] });
            expect(targets, `${type}`).toHaveLength(1);
            expect(targets[0].id, `${type}: the chosen card's owner`).toBe(h.p2Id);
        }
    });

    it('owner-of-chosen also reads the event targetCard when context.targets is empty', async () => {
        const chosen = { instanceId: 'ch', name: 'Chosen', ownerId: h.p1Id };
        const targets = await resolve('owner_of_chosen', { eventContext: { targetCard: chosen } });
        expect(targets[0].id).toBe(h.p1Id);
    });

    it('revealed_card resolves to the revealed card from the event context', async () => {
        const revealed = { instanceId: 'rev', name: 'Revealed One' };
        const targets = await resolve('revealed_card', { eventContext: { revealedCard: revealed } });
        expect(targets).toEqual([revealed]);
    });

    it('resolve to nothing when there is no chosen/revealed card', async () => {
        expect(await resolve('owner_of_chosen', {})).toEqual([]);
        expect(await resolve('revealed_card', {})).toEqual([]);
    });
});
