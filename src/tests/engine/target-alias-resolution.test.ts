import { TestHarness } from '../engine-test-utils';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 — target types that were parser output with no resolver branch, so the abilities
 * silently did nothing.
 *
 * Every alias here was checked against EVERY card that produces it before being wired up.
 * That matters: `card_enters_play` reads exactly like an alias of `card_played` and is NOT
 * one (it is a play-time choice), and firing `on_quest` before its filters worked would have
 * made an ability do the WRONG thing rather than nothing. A rename is only safe once you
 * have read all the producers.
 *
 * `all` is the load-bearing case: all four producers say "Ready all YOUR characters"
 * (On Your Feet! Now!, Don't Let the Frostbite Bite, We've Got Company!, Nothing We Won't
 * Do), never "all characters on the board" — so it must not touch the opponent.
 */
describe('APP-612 target aliases', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    it('all the newly wired types report as implemented', () => {
        for (const t of ['all', 'my_characters', 'opposing_characters', 'opponents',
                         'cards_in_hand', 'card_from_discard', 'event_target', 'trigger_target']) {
            expect(isTargetTypeImplemented(t), `${t} should be implemented`).toBe(true);
        }
    });

    it("'all' resolves to YOUR characters only — never the opponent's", async () => {
        const p1 = h.getPlayer(h.p1Id);
        const p2 = h.getPlayer(h.p2Id);
        h.setPlay(h.p1Id, ['Mickey Mouse - True Friend', 'Goofy - Musketeer']);
        h.setPlay(h.p2Id, ['Mickey Mouse - True Friend']);

        const executor = (h.turnManager.abilitySystem as any).executor
            ?? (h.turnManager.abilitySystem as any).effectExecutor;
        expect(executor, 'expected an executor on the ability system').toBeTruthy();

        const targets = await executor.resolveTargets(
            { type: 'all' },
            { player: p1, card: p1.play[0], eventContext: {} }
        );

        expect(targets.length, 'should be exactly the two friendly characters').toBe(2);

        // Asserted by OWNER, not instanceId. TestHarness.setPlay generates ids positionally
        // ("play-0-Mickey-Mouse"), so the same card on both boards collides — a latent
        // harness problem worth fixing separately, since instanceIds should be unique
        // game-wide. Ownership is the property this target type is actually about.
        for (const t of targets) {
            expect(t.ownerId, "only the controller's characters may be returned").toBe(p1.id);
        }
        expect(p2.play.length, 'the opponent had a character that must be excluded').toBe(1);
    });

    it("'opposing_characters' resolves to the opponent's board only", async () => {
        const p1 = h.getPlayer(h.p1Id);
        const p2 = h.getPlayer(h.p2Id);
        h.setPlay(h.p1Id, ['Mickey Mouse - True Friend']);
        h.setPlay(h.p2Id, ['Goofy - Musketeer', 'Mickey Mouse - True Friend']);

        const executor = (h.turnManager.abilitySystem as any).executor
            ?? (h.turnManager.abilitySystem as any).effectExecutor;

        const targets = await executor.resolveTargets(
            { type: 'opposing_characters' },
            { player: p1, card: p1.play[0], eventContext: {} }
        );

        expect(targets.length).toBe(2);
        for (const t of targets) {
            expect(t.ownerId, 'only opposing characters may be returned').toBe(p2.id);
        }
    });

    it("'event_target' resolves to the card the event acted on", async () => {
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, ['Mickey Mouse - True Friend', 'Goofy - Musketeer']);

        const source = p1.play[0];
        const acted = p1.play[1];

        const executor = (h.turnManager.abilitySystem as any).executor
            ?? (h.turnManager.abilitySystem as any).effectExecutor;

        const targets = await executor.resolveTargets(
            { type: 'event_target' },
            { player: p1, card: source, eventContext: { target: acted } }
        );

        expect(targets.map((c: any) => c.instanceId)).toEqual([acted.instanceId]);
    });

    it("'cards_in_hand' resolves to the controller's hand", async () => {
        const p1 = h.getPlayer(h.p1Id);
        h.setHand(h.p1Id, ['Mickey Mouse - True Friend', 'Goofy - Musketeer']);
        h.setPlay(h.p1Id, ['Mickey Mouse - True Friend']);

        const executor = (h.turnManager.abilitySystem as any).executor
            ?? (h.turnManager.abilitySystem as any).effectExecutor;

        const targets = await executor.resolveTargets(
            { type: 'cards_in_hand' },
            { player: p1, card: p1.play[0], eventContext: {} }
        );

        expect(targets.length, 'both hand cards').toBe(2);
    });
});
