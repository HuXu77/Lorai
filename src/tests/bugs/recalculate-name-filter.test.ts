import { describe, it, expect, beforeEach } from 'vitest';
import { TestHarness } from '../engine-test-utils';

/**
 * APP-619 (fold #5): recalculateEffects applied static buffs/grants using a hand-rolled
 * filter that understood only mine/subtype/subtypes/other and SILENTLY IGNORED `name`.
 * So "Your characters named Jetsam gain Rush" granted Rush to every one of your characters,
 * not just the ones named Jetsam. That path now delegates to the canonical `matchesFilter`.
 *
 * The negative assertion (a non-matching own character does NOT gain the keyword) is the one
 * that fails against the old code — the positive one passed either way, which is exactly why
 * the bug lived behind a green suite.
 */
describe('Bug: recalculate name-filtered static grant (APP-619)', () => {
    let harness: TestHarness;

    beforeEach(async () => {
        harness = new TestHarness();
        await harness.initialize();
    });

    it('grants only to the named character, not to your whole board', async () => {
        const p1 = harness.game.getPlayer(harness.p1Id);

        // Flotsam: "Your characters named Jetsam gain Rush."
        await harness.setPlay(harness.p1Id, [
            'Flotsam - Ursula\'s Spy',
            'Jetsam - Ursula\'s Spy',
            'Mickey Mouse - Wayward Sorcerer',
        ]);
        harness.turnManager.recalculateEffects();

        const jetsam = p1.play.find(c => c.name === 'Jetsam')!;
        const mickey = p1.play.find(c => c.name === 'Mickey Mouse')!;
        expect(jetsam).toBeDefined();
        expect(mickey).toBeDefined();

        const hasRush = (c: any) =>
            (c.keywords || []).some((k: any) => String(typeof k === 'string' ? k : k?.name).toLowerCase() === 'rush');

        // Positive: the named character gets it.
        expect(hasRush(jetsam), 'Jetsam should gain Rush from Flotsam').toBe(true);

        // Negative (the fix): an own character NOT named Jetsam must NOT gain Rush.
        // The old inline filter ignored `name`, so Mickey wrongly gained Rush here.
        expect(hasRush(mickey), 'Mickey is not named Jetsam and must NOT gain Rush').toBe(false);
    });
});
