import { TestHarness } from '../engine-test-utils';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 9 — singing_characters (the character that sang; CARD_SINGS_SONG fires per
 * singer with the singer as the event subject) and players_with_most_cards (the player[s] with
 * the largest hand, including ties).
 */
describe('APP-612 target aliases — batch 9', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;
    const resolve = async (type: string, ctx: any) =>
        executorOf().resolveTargets({ type }, { player: h.getPlayer(h.p1Id), card: { instanceId: 'src' }, eventContext: {}, ...ctx });

    const setHand = (playerId: string, n: number) => {
        const p = h.getPlayer(playerId);
        p.hand = Array.from({ length: n }, (_, i) => h.createCard(playerId, { name: `Card ${i}`, type: 'Character' as any }));
    };

    it('both batch-9 types report as implemented', () => {
        expect(isTargetTypeImplemented('singing_characters')).toBe(true);
        expect(isTargetTypeImplemented('players_with_most_cards')).toBe(true);
    });

    it('singing_characters resolves to the singer (the event subject)', async () => {
        const singer = { instanceId: 'sng', name: 'Singer' };
        expect(await resolve('singing_characters', { eventContext: { card: singer } })).toEqual([singer]);
    });

    it('players_with_most_cards resolves to the single largest hand', async () => {
        setHand(h.p1Id, 3);
        setHand(h.p2Id, 1);
        const targets = await resolve('players_with_most_cards', {});
        expect(targets.map((p: any) => p.id)).toEqual([h.p1Id]);
    });

    it('players_with_most_cards includes ALL tied players', async () => {
        setHand(h.p1Id, 2);
        setHand(h.p2Id, 2);
        const targets = await resolve('players_with_most_cards', {});
        const ids = new Set(targets.map((p: any) => p.id));
        expect(ids.has(h.p1Id) && ids.has(h.p2Id)).toBe(true);
        expect(targets.length).toBe(2);
    });
});
