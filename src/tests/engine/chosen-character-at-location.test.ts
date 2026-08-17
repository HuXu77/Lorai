import { TestHarness } from '../engine-test-utils';
import { CardType, ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 18 — chosen_character_at_location.
 *
 * Training Grounds - Impossible Pillar: "1 ⬡ — Chosen character here gets +1 ¤ this turn."
 * The candidate pool is the characters AT the source location (the ones whose locationId is the
 * Training Grounds instance); the player picks one. Characters elsewhere (or at no location) are
 * not candidates.
 */
describe('APP-612 batch 18 — chosen_character_at_location', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;

    function put(name: string, extra: any = {}) {
        const c = { instanceId: name, name, type: CardType.Character, ownerId: h.p1Id, zone: ZoneType.Play, ...extra };
        h.getPlayer(h.p1Id).play.push(c);
        return c;
    }
    const resolve = (target: any) =>
        executorOf().resolveTargets(target, {
            player: h.getPlayer(h.p1Id),
            card: { instanceId: 'training-grounds', ownerId: h.p1Id },
            eventContext: {},
        });

    it('reports as implemented', () => {
        expect(isTargetTypeImplemented('chosen_character_at_location')).toBe(true);
    });

    it('only characters at the source location are candidates (auto-picks the one here)', async () => {
        put('Here Hero', { locationId: 'training-grounds' });
        put('Elsewhere Hero', { locationId: 'other-location' });
        put('Roaming Hero'); // no locationId

        const targets = await resolve({ type: 'chosen_character_at_location' });
        expect(targets.map((c: any) => c.instanceId)).toEqual(['Here Hero']);
    });

    it('resolves to nothing when no character is at the location', async () => {
        put('Elsewhere Hero', { locationId: 'other-location' });
        const targets = await resolve({ type: 'chosen_character_at_location' });
        expect(targets).toEqual([]);
    });

    it('honours a preset target only if it is actually here', async () => {
        const here = put('Here Hero', { locationId: 'training-grounds' });
        put('Elsewhere Hero', { locationId: 'other-location' });

        const chosenHere = await executorOf().resolveTargets(
            { type: 'chosen_character_at_location' },
            { player: h.getPlayer(h.p1Id), card: { instanceId: 'training-grounds', ownerId: h.p1Id },
              eventContext: { targetCard: here } });
        expect(chosenHere.map((c: any) => c.instanceId)).toEqual(['Here Hero']);
    });
});
