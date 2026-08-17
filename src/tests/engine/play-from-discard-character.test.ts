import { TestHarness } from '../engine-test-utils';
import { CardType, ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 17 — bare `character` target resolves to a your-discard pick.
 *
 * Pride Lands - Jungle Oasis: "…play a character from your discard for free" parses to
 * `{type:'play_from_discard', target:{type:'character'}, free:true}`. play_from_discard resolves
 * its target via the executor; `character` had no branch, so it resolved to nothing and Pride
 * Lands played no card. It now resolves to an interactive pick from YOUR discard, gated to
 * characters (items/locations and the opponent's discard are excluded).
 */
describe('APP-612 batch 17 — play_from_discard `character` target', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;

    function putDiscard(ownerId: string, card: any) {
        const c = { ...card, ownerId, zone: ZoneType.Discard, instanceId: card.instanceId };
        h.getPlayer(ownerId).discard.push(c);
        return c;
    }

    it('reports as implemented', () => {
        expect(isTargetTypeImplemented('character')).toBe(true);
    });

    it('resolves to characters in YOUR discard only (not items, not the opponent)', async () => {
        const p1 = h.getPlayer(h.p1Id);
        putDiscard(h.p1Id, { instanceId: 'mine-char', name: 'My Hero', type: CardType.Character, cost: 3 });
        putDiscard(h.p1Id, { instanceId: 'mine-item', name: 'My Item', type: CardType.Item, cost: 2 });     // wrong kind
        putDiscard(h.p2Id, { instanceId: 'foe-char', name: 'Foe Hero', type: CardType.Character, cost: 3 }); // opponent

        const targets = await executorOf().resolveTargets(
            { type: 'character' },
            { player: p1, card: { instanceId: 'src', ownerId: h.p1Id }, eventContext: {} });

        expect(targets.map((c: any) => c.instanceId)).toEqual(['mine-char']);
    });

    it('play_from_discard plays the chosen discard character (Pride Lands)', async () => {
        const p1 = h.getPlayer(h.p1Id);
        putDiscard(h.p1Id, { instanceId: 'hero-1', name: 'Discarded Hero', type: CardType.Character, cost: 4 });
        putDiscard(h.p1Id, { instanceId: 'item-1', name: 'Discarded Item', type: CardType.Item, cost: 2 });

        await executorOf().execute(
            { type: 'play_from_discard', target: { type: 'character' }, free: true },
            { player: p1, card: { instanceId: 'pride-lands', name: 'Pride Lands', ownerId: h.p1Id }, eventContext: {} });

        // The character left the discard and is now in play; the item was never a candidate.
        expect(p1.play.some((c: any) => c.instanceId === 'hero-1')).toBe(true);
        expect(p1.discard.some((c: any) => c.instanceId === 'hero-1')).toBe(false);
        expect(p1.discard.some((c: any) => c.instanceId === 'item-1')).toBe(true);
    });
});
