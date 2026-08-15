import { TestHarness } from '../engine-test-utils';
import { ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 cost-superlatives, batch 6 — opposing_character (lowest/highest cost among the
 * opponent's board) and highest_cost (the highest-cost character per opponent). Ownership and
 * the cost pick are pinned; the negative (never the controller's own character) is asserted.
 */
describe('APP-612 target aliases — batch 6 (cost superlatives)', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;
    const resolve = async (target: any, source: any, player: any) =>
        executorOf().resolveTargets(target, { player, card: source, eventContext: {} });

    function add(ownerId: string, name: string, cost: number) {
        const c = h.createCard(ownerId, { name, type: 'Character' as any, cost });
        c.zone = ZoneType.Play;
        c.cost = cost;
        h.getPlayer(ownerId).play.push(c);
        return c;
    }

    it('both cost-superlative types report as implemented', () => {
        expect(isTargetTypeImplemented('opposing_character')).toBe(true);
        expect(isTargetTypeImplemented('highest_cost')).toBe(true);
    });

    it('opposing_character lowest_cost picks the opponent\'s cheapest — never yours', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const source = add(h.p1Id, 'Gaston - Egotistical Bully', 1);
        add(h.p1Id, 'Mickey Mouse - True Friend', 0); // mine, cheapest overall — must be ignored
        const cheapFoe = add(h.p2Id, 'Goofy - Musketeer', 2);
        add(h.p2Id, 'Maleficent - Sorceress', 6);

        const targets = await resolve({ type: 'opposing_character', criteria: 'lowest_cost' }, source, p1);
        expect(targets.map((c: any) => c.instanceId)).toEqual([cheapFoe.instanceId]);
        expect(targets.every((c: any) => c.ownerId === h.p2Id)).toBe(true);
    });

    it('opposing_character highest_cost_per_player picks each opponent\'s most expensive', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const source = add(h.p1Id, 'Endless Staircase - Perilous Ascent', 1);
        add(h.p2Id, 'Goofy - Musketeer', 2);
        const priciest = add(h.p2Id, 'Maleficent - Sorceress', 6);

        const targets = await resolve({ type: 'opposing_character', criteria: 'highest_cost_per_player' }, source, p1);
        expect(targets.map((c: any) => c.instanceId)).toEqual([priciest.instanceId]);
    });

    it('highest_cost (each_opponent) picks the opponent\'s most expensive character', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const source = add(h.p1Id, 'Choppy Waters', 3);
        add(h.p1Id, 'Mickey Mouse - True Friend', 9); // mine, priciest overall — must be ignored
        add(h.p2Id, 'Goofy - Musketeer', 2);
        const priciestFoe = add(h.p2Id, 'Maleficent - Sorceress', 5);

        const targets = await resolve({ type: 'highest_cost', scope: 'each_opponent', cardType: 'character' }, source, p1);
        expect(targets.map((c: any) => c.instanceId)).toEqual([priciestFoe.instanceId]);
    });

    it('resolves to nothing when the opponent has no characters', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const source = add(h.p1Id, 'Gaston - Egotistical Bully', 1);
        add(h.p1Id, 'Mickey Mouse - True Friend', 4); // only my own board is populated
        expect(await resolve({ type: 'opposing_character', criteria: 'lowest_cost' }, source, p1)).toEqual([]);
    });
});
