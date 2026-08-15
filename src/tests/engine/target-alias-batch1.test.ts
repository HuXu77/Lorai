import { TestHarness } from '../engine-test-utils';
import { ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 group aliases, batch 1 — locations/items and my/other character groups.
 *
 * Each type was verified against every producing card (see target-resolution-guard + the
 * resolver comments). These tests pin the OWNERSHIP and KIND each resolves to, asserting the
 * negative (what must NOT be returned) as hard as the positive — a group target that leaks the
 * wrong board or the wrong card kind is the silent-inert failure mode inverted.
 */
describe('APP-612 target aliases — batch 1', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;

    function add(ownerId: string, name: string, type: 'Character' | 'Location' | 'Item') {
        const c = h.createCard(ownerId, { name, type: type as any });
        c.zone = ZoneType.Play;
        h.getPlayer(ownerId).play.push(c);
        return c;
    }

    // p1 gets a character, a location and an item; p2 the same. p1.play[0] is the source card.
    function board() {
        add(h.p1Id, 'Mickey Mouse - True Friend', 'Character'); // source (play[0])
        add(h.p1Id, 'Never Land - Mermaid Lagoon', 'Location');
        add(h.p1Id, 'Fishbone Quill', 'Item');
        add(h.p2Id, 'Goofy - Musketeer', 'Character');
        add(h.p2Id, "Tiana's Palace - Jazz Restaurant", 'Location');
        add(h.p2Id, 'Dinglehopper', 'Item');
        const p1 = h.getPlayer(h.p1Id);
        return { p1, p2: h.getPlayer(h.p2Id), source: p1.play[0] };
    }

    const resolve = async (target: any, source: any, player: any) =>
        executorOf().resolveTargets(target, { player, card: source, eventContext: {} });

    it('all eight batch-1 types report as implemented', () => {
        for (const t of ['all_friendly_locations', 'your_locations', 'all_locations', 'all_items',
                         'all_opposing_items', 'all_opponents_characters', 'all_my_characters',
                         'all_other_characters']) {
            expect(isTargetTypeImplemented(t), `${t} should be implemented`).toBe(true);
        }
    });

    it('friendly-location types resolve to MY locations only', async () => {
        const { p1, source } = board();
        for (const type of ['all_friendly_locations', 'your_locations']) {
            const targets = await resolve({ type }, source, p1);
            expect(targets.length, `${type}: exactly my one location`).toBe(1);
            expect(targets[0].type).toBe('Location');
            expect(targets[0].ownerId, `${type}: must be mine`).toBe(p1.id);
        }
    });

    it("all_locations (filter.mine) resolves to MY locations, not the opponent's", async () => {
        const { p1, source } = board();
        const targets = await resolve({ type: 'all_locations', filter: { mine: true } }, source, p1);
        expect(targets.every((c: any) => c.type === 'Location' && c.ownerId === p1.id)).toBe(true);
        expect(targets.length).toBe(1);
    });

    it('all_items (mine flag) resolves to MY items; all_opposing_items to the opponent\'s', async () => {
        const { p1, p2, source } = board();
        const mine = await resolve({ type: 'all_items', mine: true }, source, p1);
        expect(mine.every((c: any) => c.type === 'Item' && c.ownerId === p1.id)).toBe(true);
        expect(mine.length).toBe(1);

        const opposing = await resolve({ type: 'all_opposing_items' }, source, p1);
        expect(opposing.every((c: any) => c.type === 'Item' && c.ownerId === p2.id)).toBe(true);
        expect(opposing.length).toBe(1);
    });

    it("all_opponents_characters resolves to the opponent's characters only", async () => {
        const { p1, p2, source } = board();
        const targets = await resolve({ type: 'all_opponents_characters' }, source, p1);
        expect(targets.every((c: any) => c.type === 'Character' && c.ownerId === p2.id)).toBe(true);
        expect(targets.length).toBe(1);
    });

    it('all_my_characters with other:true excludes the source and the opponent', async () => {
        const { p1, source } = board();
        add(h.p1Id, 'Goofy - Musketeer', 'Character'); // a second friendly character
        const targets = await resolve({ type: 'all_my_characters', other: true }, source, p1);
        expect(targets.every((c: any) => c.type === 'Character' && c.ownerId === p1.id)).toBe(true);
        expect(targets.some((c: any) => c.instanceId === source.instanceId), 'source excluded').toBe(false);
    });

    it('all_other_characters spans both boards but excludes the source', async () => {
        const { p1, p2, source } = board();
        add(h.p1Id, 'Goofy - Musketeer', 'Character'); // a second friendly, so my board isn't only the source
        const targets = await resolve({ type: 'all_other_characters' }, source, p1);
        const owners = new Set(targets.map((c: any) => c.ownerId));
        expect(targets.every((c: any) => c.type === 'Character')).toBe(true);
        expect(owners.has(p1.id) && owners.has(p2.id), 'includes both boards').toBe(true);
        expect(targets.some((c: any) => c.instanceId === source.instanceId), 'source excluded').toBe(false);
    });
});
