import { TestHarness } from '../engine-test-utils';
import { ZoneType } from '../../engine/models';
import { putCardUnder } from '../../engine/effects/put-card-under';

/**
 * `card_put_under` triggers, their gating, and the dual-representation cure (APP-614).
 *
 * Placing a card under a host was hand-rolled at five sites, none emitting — so nine "whenever
 * you put a card under …" cards were silently dead. Placement now routes through the one
 * `putCardUnder` helper (effects/put-card-under.ts), which emits `CARD_PUT_UNDER` AND keeps the
 * two historical representations (`host.cardsUnder` and `host.meta.cardsUnder`) pointing at the
 * SAME array so they can never diverge again.
 *
 * The host is the trigger's subject ("this character"). Gating is asserted in both directions:
 *   - target/destination 'self' fires only for the host it was placed under, and
 *   - `mine` fires only for YOUR hosts.
 */
describe('card_put_under triggers, gating, and dual-rep sync', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initGame([], []);
    });

    const dummy = (ownerId: string) =>
        h.createCard(ownerId, { name: 'Underling', type: 'Character' as any });

    it('readies Little John when a card is put under HIM, and syncs both cardsUnder arrays', async () => {
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [{ name: 'Little John - Impermanent Outlaw', ready: false, turnPlayed: 0 } as any]);
        const john = p1.play[0];

        await putCardUnder(h.turnManager, john, dummy(h.p1Id));

        expect(john.ready, 'a card under Little John should ready him').toBe(true);
        // Dual-source-of-truth cure: both names are the SAME array, length 1.
        expect(john.cardsUnder).toBe(john.meta.cardsUnder);
        expect(john.cardsUnder.length).toBe(1);
    });

    it('does NOT ready Little John when a card is put under a DIFFERENT character (self gate)', async () => {
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [
            { name: 'Little John - Impermanent Outlaw', ready: false, turnPlayed: 0 } as any,
            { name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 } as any,
        ]);
        const john = p1.play[0];
        const mickey = p1.play[1];

        await putCardUnder(h.turnManager, mickey, dummy(h.p1Id));

        expect(john.ready, 'a card under another character must NOT ready Little John').toBe(false);
    });

    it('Ares (mine filter) does not fire for a card put under an OPPONENT\'s character', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const p2 = h.getPlayer(h.p2Id);
        h.setPlay(h.p1Id, [{ name: 'Ares - God of War', ready: false, turnPlayed: 0 } as any]);
        h.setPlay(h.p2Id, [{ name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 } as any]);
        const ares = p1.play[0];
        const enemy = p2.play[0];

        await putCardUnder(h.turnManager, enemy, dummy(h.p2Id));

        expect(ares.ready, "Ares must NOT ready when a card goes under an opponent's character").toBe(false);

        // Positive control: a card under one of MY characters DOES fire Ares (mine + Character).
        await putCardUnder(h.turnManager, ares, dummy(h.p1Id));
        expect(ares.ready, 'a card under my own character should ready Ares').toBe(true);
    });
});
