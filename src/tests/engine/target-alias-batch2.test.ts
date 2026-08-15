import { TestHarness } from '../engine-test-utils';
import { ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 group aliases, batch 2 — this_character (→self), other_locations, and the inkwell
 * groups (all_inkwell_cards / all_ink). Ownership/kind pinned positively and negatively.
 */
describe('APP-612 target aliases — batch 2', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;
    const resolve = async (target: any, source: any, player: any) =>
        executorOf().resolveTargets(target, { player, card: source, eventContext: {} });

    function add(ownerId: string, name: string, type: 'Character' | 'Location', zone = ZoneType.Play) {
        const c = h.createCard(ownerId, { name, type: type as any });
        c.zone = zone;
        h.getPlayer(ownerId)[zone === ZoneType.Inkwell ? 'inkwell' : 'play'].push(c);
        return c;
    }

    it('the four batch-2 types report as implemented', () => {
        for (const t of ['this_character', 'other_locations', 'all_inkwell_cards', 'all_ink']) {
            expect(isTargetTypeImplemented(t), `${t} should be implemented`).toBe(true);
        }
    });

    it('this_character resolves to exactly the source card', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const source = add(h.p1Id, 'Hercules - Manipulated Hero', 'Character');
        add(h.p1Id, 'Mickey Mouse - True Friend', 'Character'); // a bystander that must NOT be returned
        const targets = await resolve({ type: 'this_character' }, source, p1);
        expect(targets).toEqual([source]);
    });

    it('other_locations resolves to your OTHER locations — excludes the source and the opponent', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const p2 = h.getPlayer(h.p2Id);
        const source = add(h.p1Id, 'The Wall - Border Fortress', 'Location');
        const otherMine = add(h.p1Id, 'Never Land - Mermaid Lagoon', 'Location');
        add(h.p2Id, "Tiana's Palace - Jazz Restaurant", 'Location'); // opponent's — excluded

        const targets = await resolve({ type: 'other_locations', filter: { mine: true } }, source, p1);
        expect(targets.map((c: any) => c.instanceId)).toEqual([otherMine.instanceId]);
        expect(targets.some((c: any) => c.ownerId === p2.id), 'no opponent location').toBe(false);
    });

    it('inkwell groups resolve to YOUR inkwell cards only', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const p2 = h.getPlayer(h.p2Id);
        add(h.p1Id, 'Mickey Mouse - True Friend', 'Character', ZoneType.Inkwell);
        add(h.p1Id, 'Goofy - Musketeer', 'Character', ZoneType.Inkwell);
        add(h.p2Id, 'Mickey Mouse - True Friend', 'Character', ZoneType.Inkwell);
        const source = add(h.p1Id, 'Mufasa - Ruler of Pride Rock', 'Character');

        for (const type of ['all_inkwell_cards', 'all_ink']) {
            const targets = await resolve({ type }, source, p1);
            expect(targets.length, `${type}: my two inkwell cards`).toBe(2);
            expect(targets.every((c: any) => c.ownerId === p1.id), `${type}: mine only`).toBe(true);
        }
    });
});
