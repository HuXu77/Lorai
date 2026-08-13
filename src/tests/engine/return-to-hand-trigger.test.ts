import { TestHarness } from '../engine-test-utils';

/**
 * `card_returned_to_hand` triggers, and the `fromZone` filter that gates them (APP-614).
 *
 * Returning a card to hand was hand-rolled at ~10 sites across five files, so the event had
 * nowhere to fire from and three cards were silently dead. All returns now route through the
 * one `returnCardToHand` helper (combat/return-to-hand.ts), which emits `CARD_RETURNED_TO_HAND`
 * carrying the zone the card came from.
 *
 * ⚠️ `fromZone` is load-bearing, not decoration: the parser gates these triggers on it
 * ("returned to your hand FROM PLAY" vs "FROM YOUR DISCARD"). Merlin - Shapeshifter listens for
 * a bounce from PLAY; a discard-return must NOT fire it, and a draw (deck → hand) must not fire
 * anything. The event bus now honours fromZone; these tests pin the negatives as hard as the
 * positive, because firing on the wrong zone is worse than the original silence.
 */
describe('card_returned_to_hand triggers and the fromZone filter', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    // Merlin - Shapeshifter: "Whenever one of your other characters is returned to your hand
    // from play, this character gets +1 ◊ this turn." Non-optional and self-buffing, so the
    // trigger is observable as Merlin's modified lore rising by 1.
    const MERLIN = 'Merlin - Shapeshifter';
    const loreOf = (card: any) => h.turnManager.abilitySystem.getModifiedStat(card, 'lore');

    it('premise: Merlin registers a card_returned_to_hand trigger gated on fromZone=play', async () => {
        h.setPlay(h.p1Id, [{ name: MERLIN, ready: true, turnPlayed: 0 } as any]);
        const merlin = h.getPlayer(h.p1Id).play[0];
        const trig = (merlin.parsedEffects || []).find(
            (e: any) => e?.type === 'triggered' && e?.event === 'card_returned_to_hand'
        );
        expect(trig, `${MERLIN} should listen for card_returned_to_hand`).toBeDefined();
        expect(trig.triggerFilter?.fromZone, 'gated on a play bounce').toBe('play');
    });

    it('fires when one of your other characters is bounced FROM PLAY', async () => {
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [
            { name: MERLIN, ready: true, turnPlayed: 0 } as any,
            { name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 } as any,
        ]);
        const merlin = p1.play[0];
        const mickey = p1.play[1];

        const before = loreOf(merlin);
        // Bounce Mickey (self target = the effect's source card) from play to hand.
        await h.turnManager.resolveEffect(p1, { type: 'return_to_hand', target: { type: 'self' } }, mickey);

        expect(p1.hand.some(c => c.instanceId === mickey.instanceId), 'Mickey went to hand').toBe(true);
        expect(loreOf(merlin), 'a friendly bounce from play should give Merlin +1 lore').toBe(before + 1);
    });

    it('does NOT fire on a return FROM DISCARD (fromZone gate)', async () => {
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [{ name: MERLIN, ready: true, turnPlayed: 0 } as any]);

        // A character sitting in the discard, returned to hand.
        const stitch = h.createCard(p1.id, { name: 'Stitch - New Dog', type: 'Character' as any });
        stitch.zone = 'discard' as any;
        p1.discard.push(stitch);

        const merlin = p1.play[0];
        const before = loreOf(merlin);

        await h.turnManager.resolveEffect(
            p1, { action: 'return_from_discard', params: { cardType: 'character' } }, merlin
        );

        expect(p1.hand.some(c => c.instanceId === stitch.instanceId), 'Stitch returned to hand').toBe(true);
        expect(loreOf(merlin), 'a return from DISCARD must not fire a from-PLAY trigger').toBe(before);
    });

    it('does NOT fire on a draw (deck → hand is not a return)', async () => {
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [{ name: MERLIN, ready: true, turnPlayed: 0 } as any]);
        h.setDeck(h.p1Id, ['Mickey Mouse - True Friend']);

        const merlin = p1.play[0];
        const before = loreOf(merlin);

        await h.turnManager.drawCards(h.p1Id, 1);

        expect(loreOf(merlin), 'drawing a card must not fire card_returned_to_hand').toBe(before);
    });
});
