import { TestHarness } from '../engine-test-utils';
import { ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 location-relative, batch 5 — characters at a location, and the location a card is at.
 *   - characters_here / characters_at_location / chosen_character_at_self: the source is a
 *     LOCATION; resolve to the characters sitting at it (filtered).
 *   - location_at_self: the source is a character; resolve to the location it's at.
 */
describe('APP-612 target aliases — batch 5 (location-relative)', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;
    const resolve = async (target: any, source: any, player: any) =>
        executorOf().resolveTargets(target, { player, card: source, eventContext: {} });

    function add(ownerId: string, name: string, type: 'Character' | 'Location', extra: any = {}) {
        const c = h.createCard(ownerId, { name, type: type as any, ...extra });
        c.zone = ZoneType.Play;
        Object.assign(c, extra);
        h.getPlayer(ownerId).play.push(c);
        return c;
    }

    it('the four batch-5 types report as implemented', () => {
        for (const t of ['characters_here', 'characters_at_location', 'chosen_character_at_self', 'location_at_self']) {
            expect(isTargetTypeImplemented(t), `${t} should be implemented`).toBe(true);
        }
    });

    it('characters_here / _at_location resolve to characters AT the source location only', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const location = add(h.p1Id, 'Bad-Anon - Villain Support Center', 'Location');
        const here = add(h.p1Id, 'Maleficent - Sorceress', 'Character', { locationId: location.instanceId });
        add(h.p1Id, 'Mickey Mouse - True Friend', 'Character'); // NOT at the location (no locationId)

        for (const type of ['characters_here', 'characters_at_location', 'chosen_character_at_self']) {
            const targets = await resolve({ type }, location, p1);
            expect(targets.map((c: any) => c.instanceId), `${type}: only the character here`).toEqual([here.instanceId]);
        }
    });

    it('characters_here honours the filter (e.g. subtype)', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const location = add(h.p1Id, 'Bad-Anon - Villain Support Center', 'Location');
        const villain = add(h.p1Id, 'Maleficent - Sorceress', 'Character',
            { locationId: location.instanceId, subtypes: ['Villain'] });
        add(h.p1Id, 'Mickey Mouse - True Friend', 'Character',
            { locationId: location.instanceId, subtypes: ['Hero'] }); // here but not a Villain

        const targets = await resolve({ type: 'characters_here', filter: { subtype: 'Villain' } }, location, p1);
        expect(targets.map((c: any) => c.instanceId)).toEqual([villain.instanceId]);
    });

    it('location_at_self resolves to the location the source character is at', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const location = add(h.p1Id, 'Never Land - Mermaid Lagoon', 'Location');
        const mover = add(h.p1Id, 'Carl Fredricksen - On the Move', 'Character', { locationId: location.instanceId });

        const targets = await resolve({ type: 'location_at_self' }, mover, p1);
        expect(targets.map((c: any) => c.instanceId)).toEqual([location.instanceId]);

        // Not at any location → resolves to nothing.
        const stray = add(h.p1Id, 'Goofy - Musketeer', 'Character');
        expect(await resolve({ type: 'location_at_self' }, stray, p1)).toEqual([]);
    });
});
