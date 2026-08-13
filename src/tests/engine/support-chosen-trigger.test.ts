import { TestHarness } from '../engine-test-utils';

/**
 * `character_chosen_for_support` triggers (APP-614).
 *
 * When a Support character quests it adds its ¤ to a chosen character — but nothing emitted
 * `CHARACTER_CHOSEN_FOR_SUPPORT`, so the two cards that react to it were dead:
 *   - Prince Phillip - Gallant Defender ("…gain Resist +1 this turn")
 *   - Rapunzel - Ready for Adventure ("…the next time they would be dealt damage, no damage")
 *
 * `applySupport` now emits it, with the CHOSEN character as the event target so `trigger_target`
 * resolves to it. The effect must land on the chosen character ONLY (not every friendly), which
 * is the negative asserted here.
 */
describe('character_chosen_for_support triggers', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initGame([], []);
    });

    const hasResist = (c: any) =>
        (c.keywords || []).some((k: string) => /resist/i.test(k)) || (c.meta?.resist || 0) > 0;

    it('Prince Phillip grants Resist +1 to the character chosen for Support, and only that one', async () => {
        const p1 = h.getPlayer(h.p1Id);
        // Order matters: with no choice handler the Support target auto-resolves to the first
        // eligible other character — Mickey here. Phillip is the listener; Donald is uninvolved.
        h.setPlay(h.p1Id, [
            { name: 'HeiHei - Boat Snack', ready: true, turnPlayed: 0 } as any,            // Support 1
            { name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 } as any,      // chosen
            { name: 'Prince Phillip - Gallant Defender', ready: true, turnPlayed: 0 } as any, // listener
            { name: 'Genie - On the Job', ready: true, turnPlayed: 0 } as any,              // uninvolved
        ]);
        const heihei = p1.play[0];
        const mickey = p1.play[1];
        const donald = p1.play[3];

        expect(hasResist(mickey), 'no Resist before').toBe(false);

        // HeiHei quests → Support → Mickey chosen → Phillip's trigger fires.
        await h.turnManager.quest(p1, heihei.instanceId);
        h.turnManager.recalculateEffects();

        expect(hasResist(mickey), 'the chosen character should gain Resist from Prince Phillip').toBe(true);
        expect(hasResist(donald), 'an uninvolved character must NOT gain Resist (trigger_target only)').toBe(false);
    });
});
