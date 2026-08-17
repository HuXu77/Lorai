import { TestHarness } from '../engine-test-utils';
import { CardType, ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 19 — each_player_chooses (Metal Scorpion - Deadly Statue).
 *
 * "When Jafar plays this character, each Illumineer chooses and banishes one of their characters,
 * one of their items, and one of their locations." Parses to `{type:'banish', target:{type:
 * 'each_player_chooses', filter:{characters:1, items:1, locations:1}}}`. The target had no branch,
 * so nothing was banished. It now resolves to each player's least-valuable card of each requested
 * kind (the "least bad" bot choice), and the wrapping `banish` effect banishes them.
 */
describe('APP-612 batch 19 — each_player_chooses', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;

    function put(ownerId: string, name: string, type: CardType, cost: number) {
        const c = { instanceId: `${ownerId}:${name}`, name, type, cost, ownerId, zone: ZoneType.Play, ready: true, damage: 0 };
        h.getPlayer(ownerId).play.push(c);
        return c;
    }

    it('reports as implemented', () => {
        expect(isTargetTypeImplemented('each_player_chooses')).toBe(true);
    });

    it('picks the least-valuable card of each requested kind, for every player', async () => {
        // p1: two characters, one item; no location.
        put(h.p1Id, 'Cheap Char', CardType.Character, 1);
        put(h.p1Id, 'Pricey Char', CardType.Character, 6);
        put(h.p1Id, 'The Item', CardType.Item, 3);
        // p2: one character, one location.
        put(h.p2Id, 'Foe Char', CardType.Character, 2);
        put(h.p2Id, 'Foe Loc', CardType.Location, 4);

        const targets = await executorOf().resolveTargets(
            { type: 'each_player_chooses', filter: { characters: 1, items: 1, locations: 1 } },
            { player: h.getPlayer(h.p1Id), card: { instanceId: 'scorpion', ownerId: h.p1Id }, eventContext: {} });

        const ids = targets.map((c: any) => c.instanceId).sort();
        // p1: cheapest character (Cheap Char) + The Item (no p1 location). p2: Foe Char + Foe Loc.
        expect(ids).toEqual([`${h.p1Id}:Cheap Char`, `${h.p1Id}:The Item`, `${h.p2Id}:Foe Char`, `${h.p2Id}:Foe Loc`].sort());
        // The pricey character was NOT chosen (least-valuable rule).
        expect(ids).not.toContain(`${h.p1Id}:Pricey Char`);
    });

    it('end to end: the wrapping banish removes exactly those cards', async () => {
        const cheap = put(h.p1Id, 'Cheap Char', CardType.Character, 1);
        const pricey = put(h.p1Id, 'Pricey Char', CardType.Character, 6);
        const foe = put(h.p2Id, 'Foe Char', CardType.Character, 2);

        await executorOf().execute(
            { type: 'banish', target: { type: 'each_player_chooses', filter: { characters: 1 } } },
            { player: h.getPlayer(h.p1Id), card: { instanceId: 'scorpion', name: 'Metal Scorpion', ownerId: h.p1Id }, eventContext: {} });

        const p1Play = h.getPlayer(h.p1Id).play.map((c: any) => c.instanceId);
        const p2Play = h.getPlayer(h.p2Id).play.map((c: any) => c.instanceId);
        expect(p1Play).not.toContain(cheap.instanceId); // p1's cheapest character banished
        expect(p1Play).toContain(pricey.instanceId);    // pricey survives
        expect(p2Play).not.toContain(foe.instanceId);   // p2's only character banished
    });
});
