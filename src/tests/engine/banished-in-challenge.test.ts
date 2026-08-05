import { TestHarness } from '../engine-test-utils';

/**
 * "When this character is challenged and banished, banish the challenging character."
 *
 * Two separate bugs kept this whole family of cards dead (APP-614):
 *
 *  1. `GameEvent.CHARACTER_BANISHED_IN_CHALLENGE` was defined in `events.ts` and listened
 *     for by 19 cards, but the engine NEVER EMITTED IT. Only its mirror image,
 *     `CHALLENGE_BANISH` ("when this character banishes another"), was emitted — the two are
 *     easy to confuse because they describe the same moment from opposite sides.
 *  2. Even once it fired, the `challenging_character` target type had no branch in
 *     `_resolveTargetsInternal`, so it hit `default: return []`.
 *
 * Affected cards include Marshmallow - Persistent Guardian, whose e2e test was previously
 * suppressed with a fabricated reason (see METRIC-002 / APP-609).
 */
describe('Banished-in-challenge triggers', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    it('Cheshire Cat banishes the character that banished him', async () => {
        // LOSE SOMETHING? "When this character is challenged and banished, banish the
        // challenging character."
        const p1 = h.getPlayer(h.p1Id);
        const p2 = h.getPlayer(h.p2Id);

        // Goofy (3 str / 6 wp) banishes the Cat (3 wp) outright, and the Cat's 0 strength
        // means Goofy takes NO combat damage — so if Goofy is banished it can only be the
        // Cat's ability that did it.
        h.setPlay(h.p1Id, [{ name: 'Goofy - Musketeer', ready: true, turnPlayed: 0 } as any]);
        h.setPlay(h.p2Id, [{ name: 'Cheshire Cat - Not All There', ready: false, turnPlayed: 0 } as any]);

        const attacker = p1.play[0];
        const defender = p2.play[0];

        await h.turnManager.challenge(p1, attacker.instanceId, defender.instanceId);

        expect(
            p2.play.some((c: any) => c.instanceId === defender.instanceId),
            'the Cat should have been banished by the challenge'
        ).toBe(false);

        expect(
            p1.play.some((c: any) => c.instanceId === attacker.instanceId),
            'the CHALLENGER should also have been banished by the Cat\'s ability'
        ).toBe(false);
    });

    it('does not fire when the character survives the challenge', async () => {
        // The trigger is "challenged AND banished" — surviving must not banish the attacker.
        const p1 = h.getPlayer(h.p1Id);
        const p2 = h.getPlayer(h.p2Id);

        // A 1-strength attacker cannot banish the Cat (willpower > 1).
        h.setPlay(h.p1Id, [{ name: 'HeiHei - Boat Snack', ready: true, turnPlayed: 0 } as any]);
        h.setPlay(h.p2Id, [{ name: 'Cheshire Cat - Not All There', ready: false, turnPlayed: 0 } as any]);

        const attacker = p1.play[0];
        const defender = p2.play[0];
        const catWillpower = defender.willpower ?? 0;
        const attackerStrength = attacker.strength ?? 0;

        // Guard the premise: if this stops holding the test is meaningless.
        expect(attackerStrength, 'attacker must NOT be able to banish the Cat').toBeLessThan(catWillpower);

        await h.turnManager.challenge(p1, attacker.instanceId, defender.instanceId);

        expect(
            p2.play.some((c: any) => c.instanceId === defender.instanceId),
            'the Cat should have survived'
        ).toBe(true);
        expect(
            p1.play.some((c: any) => c.instanceId === attacker.instanceId),
            'the attacker must NOT be banished when the Cat survives'
        ).toBe(true);
    });
});
