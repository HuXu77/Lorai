import { TestHarness } from '../engine-test-utils';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 trigger-context, batch 4 — triggering_character and triggered_card.
 *
 * Both resolve from the event context, so they're driven with a crafted eventContext.
 *   - triggering_character (Te Kā, `card_exerted`): the event SUBJECT (`evt.card`).
 *   - triggered_card (Yzma, `challenge_banish`): the BANISHED card — `evt.banishedCard`. On that
 *     event `evt.card` is the *banisher*, so triggered_card must NOT alias event_target's
 *     `evt.card`; the negative test pins that.
 */
describe('APP-612 target aliases — batch 4 (trigger context)', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;
    const resolve = async (type: string, eventContext: any) =>
        executorOf().resolveTargets({ type }, { player: h.getPlayer(h.p1Id), card: { instanceId: 'src', name: 'Src' }, eventContext });

    it('both trigger-context types report as implemented', () => {
        expect(isTargetTypeImplemented('triggering_character')).toBe(true);
        expect(isTargetTypeImplemented('triggered_card')).toBe(true);
    });

    it('triggering_character resolves to the event subject (the exerted character)', async () => {
        const exerted = { instanceId: 'exerted-1', name: 'Exerted Foe' };
        const targets = await resolve('triggering_character', { card: exerted });
        expect(targets).toEqual([exerted]);
    });

    it('triggered_card resolves to the BANISHED card, not the banisher', async () => {
        const banished = { instanceId: 'banished-1', name: 'Banished One' };
        const banisher = { instanceId: 'banisher-1', name: 'The Banisher' };
        // CHALLENGE_BANISH shape: card = banisher, banishedCard = the one banished.
        const targets = await resolve('triggered_card', { card: banisher, banishedCard: banished });
        expect(targets).toEqual([banished]);
        expect(targets[0].instanceId).not.toBe(banisher.instanceId);
    });

    it('triggered_card falls back to targetCard when no banishedCard is present', async () => {
        const target = { instanceId: 'tgt-1', name: 'A Target' };
        const targets = await resolve('triggered_card', { targetCard: target });
        expect(targets).toEqual([target]);
    });
});
