import { TestHarness } from '../engine-test-utils';

/**
 * `on_quest` triggers, and the filters that gate them.
 *
 * `GameEvent.ON_QUEST` is documented in `events.ts` as an alias of `CARD_QUESTED`, and the
 * parser emits it for some phrasings — but nothing ever emitted it, so four cards' abilities
 * were dead. (APP-614)
 *
 * ⚠️ The obvious fix — just fire the event — would have been WORSE than the bug. The event
 * bus checked `mine`/`opponent`/`type`/`cost`/`keyword` but ignored `name`, `subtype` and
 * `condition`. So "Whenever a character of yours named HeiHei quests" would have triggered on
 * EVERY friendly quest. Unfiltered triggering is silently wrong; no triggering is merely
 * silently absent. The filters were implemented first.
 *
 * These tests therefore assert the NEGATIVE case as hard as the positive one.
 */
describe('on_quest triggers and their filters', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const loreOf = (playerId: string) => h.getPlayer(playerId).lore;

    it('a name-filtered trigger does not fire for a different character', async () => {
        // Maui - Soaring Demigod: "Whenever a character of yours named HeiHei quests, this
        // character gets +1 ◊ and loses Reckless this turn."
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [
            { name: 'Maui - Soaring Demigod', ready: true, turnPlayed: 0 } as any,
            { name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 } as any,
        ]);

        const maui = p1.play[0];
        const notHeiHei = p1.play[1];

        const mauiLoreBefore = h.turnManager.abilitySystem.getModifiedStat(maui, 'lore');

        // A character that is NOT named HeiHei quests.
        await h.turnManager.quest(p1, notHeiHei.instanceId);

        const mauiLoreAfter = h.turnManager.abilitySystem.getModifiedStat(maui, 'lore');
        expect(
            mauiLoreAfter,
            'Maui must NOT gain +1 lore when a character other than HeiHei quests'
        ).toBe(mauiLoreBefore);
    });

    it('a name-filtered trigger DOES fire for the named character', async () => {
        // The positive half. Without this the negative tests above would still pass if the
        // filters simply blocked everything — which is the failure mode being guarded against.
        const p1 = h.getPlayer(h.p1Id);

        const heihei: any = (h as any).loader.getAllCards().find(
            (c: any) => c.type === 'Character' && /^HeiHei\b/.test(c.name || '')
        );
        expect(heihei, 'expected a HeiHei character in the database').toBeDefined();

        h.setPlay(h.p1Id, [
            { name: 'Maui - Soaring Demigod', ready: true, turnPlayed: 0 } as any,
            { name: heihei.fullName, ready: true, turnPlayed: 0 } as any,
        ]);

        const maui = p1.play[0];
        const heiheiInPlay = p1.play[1];

        const before = h.turnManager.abilitySystem.getModifiedStat(maui, 'lore');
        await h.turnManager.quest(p1, heiheiInPlay.instanceId);
        const after = h.turnManager.abilitySystem.getModifiedStat(maui, 'lore');

        expect(after, 'Maui should gain +1 lore when HeiHei quests').toBe(before + 1);
    });

    it('a location-conditioned trigger does not fire off-location', async () => {
        // Thaddeus E. Klang - Metallic Leader: "Whenever this character quests WHILE AT A
        // LOCATION, you may deal 1 damage to chosen character."
        const p1 = h.getPlayer(h.p1Id);
        const p2 = h.getPlayer(h.p2Id);

        h.setPlay(h.p1Id, [{ name: 'Thaddeus E. Klang - Metallic Leader', ready: true, turnPlayed: 0 } as any]);
        h.setPlay(h.p2Id, [{ name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 } as any]);

        const klang = p1.play[0];
        const victim = p2.play[0];

        // Premise guard: he is NOT at a location.
        expect(klang.locationId, 'setup expects Klang not to be at a location').toBeFalsy();

        const damageBefore = victim.damage || 0;
        await h.turnManager.quest(p1, klang.instanceId);

        expect(
            p2.play[0].damage || 0,
            'the "while at a location" condition must gate the trigger'
        ).toBe(damageBefore);
    });

    it('quest still works normally and awards lore', async () => {
        // Guards against the filter work accidentally suppressing ordinary questing.
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [{ name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 } as any]);

        const quester = p1.play[0];
        const loreBefore = loreOf(h.p1Id);

        await h.turnManager.quest(p1, quester.instanceId);

        expect(loreOf(h.p1Id), 'questing should still award lore').toBeGreaterThan(loreBefore);
        expect(p1.play[0].ready, 'questing should exert the character').toBe(false);
    });
});
