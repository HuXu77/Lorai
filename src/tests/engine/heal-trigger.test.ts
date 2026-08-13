import { TestHarness } from '../engine-test-utils';

/**
 * `card_healed` triggers, and the filter that gates them (APP-614).
 *
 * "Heal" (remove damage) was hand-rolled at eight sites, so `CARD_HEALED` had no single place
 * to be emitted from — and the six cards that listen for "whenever you remove damage from one
 * of your characters" were silently dead. Healing now funnels through the one `healCharacter`
 * helper (combat/healing.ts), which emits `CARD_HEALED` exactly when damage came off.
 *
 * ⚠️ As with the quest-trigger work, the NEGATIVE cases matter as much as the positive:
 *   - a heal on an OPPONENT's character must NOT fire a `{ mine: true }` trigger, and
 *   - a no-op heal (nothing to remove) must NOT fire at all — "healed" means damage left.
 * Firing on either would be worse than the original silence.
 */
describe('card_healed triggers and their mine filter', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    // Aurora - Waking Beauty: "Whenever you remove 1 or more damage from a character, ready
    // this character." Non-optional and self-targeting, so the trigger is observable as Aurora
    // going from exerted → ready with no prompt to answer.
    const AURORA = 'Aurora - Waking Beauty';

    it('premise: Aurora registers a card_healed triggered ability', async () => {
        // If the parser stops producing the listener, every assertion below would pass
        // vacuously. Pin the premise so a parser regression fails loudly here instead.
        h.setPlay(h.p1Id, [{ name: AURORA, ready: false, turnPlayed: 0 } as any]);
        const aurora = h.getPlayer(h.p1Id).play[0];
        const listens = (aurora.parsedEffects || []).some(
            (e: any) => e?.type === 'triggered' && e?.event === 'card_healed'
        );
        expect(listens, `${AURORA} should listen for card_healed`).toBe(true);
    });

    it('readies Aurora when you remove damage from one of your characters', async () => {
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [
            { name: AURORA, ready: false, turnPlayed: 0 } as any,
            { name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 } as any,
        ]);

        const aurora = p1.play[0];
        const wounded = p1.play[1];
        wounded.damage = 2;

        expect(aurora.ready, 'Aurora starts exerted').toBe(false);

        await h.turnManager.resolveEffect(p1, { action: 'heal', amount: 2 }, aurora, wounded);

        expect(wounded.damage, 'the heal itself must have removed the damage').toBe(0);
        expect(aurora.ready, 'removing damage from your character should ready Aurora').toBe(true);
    });

    it('does NOT fire when you remove damage from an OPPONENT\'s character (mine filter)', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const p2 = h.getPlayer(h.p2Id);
        h.setPlay(h.p1Id, [{ name: AURORA, ready: false, turnPlayed: 0 } as any]);
        h.setPlay(h.p2Id, [{ name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 } as any]);

        const aurora = p1.play[0];
        const enemy = p2.play[0];
        enemy.damage = 2;

        await h.turnManager.resolveEffect(p1, { action: 'heal', amount: 2 }, aurora, enemy);

        expect(enemy.damage, 'the enemy was still healed').toBe(0);
        expect(aurora.ready, 'healing an opponent must NOT ready Aurora (mine filter)').toBe(false);
    });

    it('does NOT fire on a no-op heal (no damage to remove)', async () => {
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [
            { name: AURORA, ready: false, turnPlayed: 0 } as any,
            { name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 } as any,
        ]);

        const aurora = p1.play[0];
        const undamaged = p1.play[1];
        undamaged.damage = 0;

        await h.turnManager.resolveEffect(p1, { action: 'heal', amount: 2 }, aurora, undamaged);

        expect(aurora.ready, '"healing" an undamaged character removes nothing, so no trigger').toBe(false);
    });
});
