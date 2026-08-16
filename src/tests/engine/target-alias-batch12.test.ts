import { TestHarness } from '../engine-test-utils';
import { ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 12 — all_cards. "All cards in <filter.zone> matching <filter>." The zone is a
 * real zone (hand/discard) or the 'location' card kind in play. Defaults to YOUR cards unless
 * filter.owner is explicitly 'opponent'. Verified for each of the real producers' shapes.
 */
describe('APP-612 target aliases — batch 12 (all_cards)', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;
    const resolve = async (target: any, player: any) =>
        executorOf().resolveTargets(target, { player, card: { instanceId: 'src' }, eventContext: {} });

    function put(ownerId: string, name: string, type: string, zone: ZoneType, extra: any = {}) {
        const c = h.createCard(ownerId, { name, type: type as any, ...extra });
        c.zone = zone;
        Object.assign(c, extra);
        const key = zone === ZoneType.Hand ? 'hand' : zone === ZoneType.Discard ? 'discard' : 'play';
        h.getPlayer(ownerId)[key].push(c);
        return c;
    }

    it('reports as implemented', () => {
        expect(isTargetTypeImplemented('all_cards')).toBe(true);
    });

    it('zone:hand → YOUR hand only (HeiHei shape)', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const mine = put(h.p1Id, 'A Card', 'Character', ZoneType.Hand);
        put(h.p2Id, 'Enemy Card', 'Character', ZoneType.Hand);   // opponent's hand — excluded
        put(h.p1Id, 'In Play', 'Character', ZoneType.Play);      // wrong zone — excluded
        const targets = await resolve({ type: 'all_cards', filter: { zone: 'hand' } }, p1);
        expect(targets.map((c: any) => c.instanceId)).toEqual([mine.instanceId]);
    });

    it("zone:location, owner:opponent → the opponent's locations only (Iago shape)", async () => {
        const p1 = h.getPlayer(h.p1Id);
        put(h.p1Id, 'My Location', 'Location', ZoneType.Play);
        const foeLoc = put(h.p2Id, 'Enemy Location', 'Location', ZoneType.Play);
        put(h.p2Id, 'Enemy Char', 'Character', ZoneType.Play);   // opponent but wrong kind
        const targets = await resolve({ type: 'all_cards', filter: { zone: 'location', owner: 'opponent' } }, p1);
        expect(targets.map((c: any) => c.instanceId)).toEqual([foeLoc.instanceId]);
    });

    it('zone:discard with cardType + subtype → your matching discard cards (Perdita shape)', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const puppy = put(h.p1Id, 'Puppy', 'Character', ZoneType.Discard, { subtypes: ['Puppy'] });
        put(h.p1Id, 'Grown Dog', 'Character', ZoneType.Discard, { subtypes: ['Hero'] }); // not a Puppy
        put(h.p1Id, 'An Item', 'Item', ZoneType.Discard);                                 // wrong kind
        const targets = await resolve(
            { type: 'all_cards', filter: { zone: 'discard', cardType: 'character', subtype: 'Puppy' } }, p1);
        expect(targets.map((c: any) => c.instanceId)).toEqual([puppy.instanceId]);
    });
});
