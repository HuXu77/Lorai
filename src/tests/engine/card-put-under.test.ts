import { TestHarness } from '../engine-test-utils';
import { CardType, ZoneType } from '../../engine/models';
import { putCardUnder } from '../../engine/effects/put-card-under';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 24 — card_put_under_this_turn (Graveyard of Christmas Future).
 *
 * "At the start of your turn, you may put ALL cards from under this location into your hand."
 * Despite the target-type name it is NOT turn-scoped — it is every card currently under the source
 * host. Returning them must also detach them from the host's cardsUnder (fixed in detachCard), or
 * they would dangle both in hand and under the location.
 */
describe('APP-612 batch 24 — card_put_under_this_turn', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;

    function location() {
        const loc = { instanceId: 'graveyard', name: 'Graveyard', type: CardType.Location, ownerId: h.p1Id, zone: ZoneType.Play, meta: {} };
        h.getPlayer(h.p1Id).play.push(loc);
        return loc;
    }
    async function stash(host: any, name: string) {
        const c: any = { instanceId: `under:${name}`, name, type: CardType.Character, ownerId: h.p1Id };
        await putCardUnder(h.turnManager, host, c, { facedown: true });
        return c;
    }

    it('reports as implemented', () => {
        expect(isTargetTypeImplemented('card_put_under_this_turn')).toBe(true);
    });

    it('resolves to every card under the source host', async () => {
        const loc = location();
        const a = await stash(loc, 'Stash A');
        const b = await stash(loc, 'Stash B');

        const targets = await executorOf().resolveTargets(
            { type: 'card_put_under_this_turn' },
            { player: h.getPlayer(h.p1Id), card: loc, eventContext: {} });

        expect(targets.map((c: any) => c.instanceId).sort()).toEqual([a.instanceId, b.instanceId].sort());
    });

    it('return_to_hand moves them to hand AND detaches them from under the location', async () => {
        const loc = location();
        await stash(loc, 'Stash A');
        await stash(loc, 'Stash B');

        await executorOf().execute(
            { type: 'return_to_hand', target: { type: 'card_put_under_this_turn' } },
            { player: h.getPlayer(h.p1Id), card: loc, abilityName: 'ANOTHER CHANCE', eventContext: {} });

        const hand = h.getPlayer(h.p1Id).hand.map((c: any) => c.instanceId);
        expect(hand).toContain('under:Stash A');
        expect(hand).toContain('under:Stash B');
        // No longer dangling under the location.
        expect(loc.meta.cardsUnder ?? (loc as any).cardsUnder ?? []).toHaveLength(0);
    });
});
