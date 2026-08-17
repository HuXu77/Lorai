import { TestHarness } from '../engine-test-utils';
import { CardType, ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 22 — self_and_chosen_other.
 *
 * "move him AND one of your other characters" (Tuk Tuk, Russell, Carl). The compound target
 * resolves to the source card PLUS one chosen OTHER character of yours — never the source twice,
 * never the opponent's characters.
 */
describe('APP-612 batch 22 — self_and_chosen_other', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;

    function put(ownerId: string, name: string, extra: any = {}) {
        const c = { instanceId: `${ownerId}:${name}`, name, type: CardType.Character, ownerId, zone: ZoneType.Play, ready: true, damage: 0, ...extra };
        h.getPlayer(ownerId).play.push(c);
        return c;
    }
    const resolve = (target: any, source: any) =>
        executorOf().resolveTargets(target, { player: h.getPlayer(h.p1Id), card: source, eventContext: {} });

    it('reports as implemented', () => {
        expect(isTargetTypeImplemented('self_and_chosen_other')).toBe(true);
    });

    it('resolves to the source plus one of YOUR other characters (not the source, not the opponent)', async () => {
        const self = put(h.p1Id, 'Mover');
        put(h.p1Id, 'My Buddy');            // eligible "other"
        put(h.p2Id, 'Their Char');          // opponent — never eligible

        const targets = await resolve({ type: 'self_and_chosen_other', filter: { owner: 'self', cardType: 'character' } }, self);
        const ids = targets.map((c: any) => c.instanceId);

        expect(ids).toContain(`${h.p1Id}:Mover`);        // self always included
        expect(ids).toContain(`${h.p1Id}:My Buddy`);     // the chosen other
        expect(ids).not.toContain(`${h.p2Id}:Their Char`);
        // The source appears exactly once.
        expect(ids.filter((id: string) => id === `${h.p1Id}:Mover`)).toHaveLength(1);
    });

    it('returns just the source when there is no other character to choose', async () => {
        const self = put(h.p1Id, 'Lonely');
        const targets = await resolve({ type: 'self_and_chosen_other', filter: { mine: true } }, self);
        expect(targets.map((c: any) => c.instanceId)).toEqual([`${h.p1Id}:Lonely`]);
    });
});
