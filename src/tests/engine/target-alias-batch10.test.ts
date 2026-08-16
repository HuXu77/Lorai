import { TestHarness } from '../engine-test-utils';
import { ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 10 — chosen_item_from_discard (Tamatoa - Happy as a Clam: "return up to 2 item
 * cards from your discard"). Routed through the existing interactive discard-pick machinery,
 * gated to ITEMS in YOUR discard (never a character, never the opponent's discard).
 */
describe('APP-612 target aliases — batch 10 (chosen_item_from_discard)', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;

    function discard(ownerId: string, name: string, type: 'Item' | 'Character') {
        const c = h.createCard(ownerId, { name, type: type as any });
        c.zone = ZoneType.Discard;
        h.getPlayer(ownerId).discard.push(c);
        return c;
    }

    it('reports as implemented', () => {
        expect(isTargetTypeImplemented('chosen_item_from_discard')).toBe(true);
    });

    it('offers only ITEMS from YOUR discard — not characters, not the opponent\'s', async () => {
        const item1 = discard(h.p1Id, 'Fishbone Quill', 'Item');
        const item2 = discard(h.p1Id, 'Dinglehopper', 'Item');
        discard(h.p1Id, 'Mickey Mouse - True Friend', 'Character'); // wrong kind — excluded
        discard(h.p2Id, "Maui's Fish Hook", 'Item');               // opponent's — excluded

        // Pick everything offered; the gate should have offered only my two items.
        h.turnManager.registerChoiceHandler(h.p1Id, (req: any) => ({
            requestId: req.id, playerId: req.playerId,
            selectedIds: (req.options || []).map((o: any) => o.id), declined: false, timestamp: Date.now(),
        }));

        const targets = await executorOf().resolveTargets(
            { type: 'chosen_item_from_discard', count: 2 },
            { player: h.getPlayer(h.p1Id), card: { instanceId: 'src' }, eventContext: {} }
        );

        const ids = new Set(targets.map((c: any) => c.instanceId));
        expect(ids).toEqual(new Set([item1.instanceId, item2.instanceId]));
        expect(targets.every((c: any) => c.type === 'Item' && c.ownerId === h.p1Id)).toBe(true);
    });
});
