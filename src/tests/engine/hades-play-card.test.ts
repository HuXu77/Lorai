import { TestHarness } from '../engine-test-utils';
import { CardType, ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 25 — Hades - Double Dealer (the last card_from_hand producer).
 *
 * "⟳, Banish one of your other characters — Play a character with the same name as the banished
 * character for free." This needed a genuine feature, not target wiring:
 *   - use-ability now pays a `banish` cost with target:'other_character' by banishing a CHOSEN
 *     other character (was self-banish) and records it on the source's meta;
 *   - a new play_card effect resolves the `same_as_banished` sentinel to that recorded name and
 *     plays a matching character from hand for free.
 */
describe('APP-612 batch 25 — Hades play_card (same_as_banished)', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;

    it('card_from_hand reports as implemented (marker)', () => {
        expect(isTargetTypeImplemented('card_from_hand')).toBe(true);
    });

    it('resolving the marker yields no cards (the play effect self-selects)', async () => {
        const targets = await executorOf().resolveTargets(
            { type: 'card_from_hand', filter: { name: 'same_as_banished' } },
            { player: h.getPlayer(h.p1Id), card: { instanceId: 'hades' }, eventContext: {} });
        expect(targets).toEqual([]);
    });

    it('play_card plays the hand card whose name matches the banished character', async () => {
        const p1 = h.getPlayer(h.p1Id);
        // Source records that a "Zeus" was banished to pay the cost.
        const hades: any = { instanceId: 'hades', name: 'Hades', type: CardType.Character, ownerId: h.p1Id,
            zone: ZoneType.Play, meta: { lastBanishedForCost: { name: 'Zeus' } } };
        p1.play.push(hades);
        // Hand: a same-named Zeus (eligible) and an unrelated card (not).
        p1.hand.push({ instanceId: 'zeus-hand', name: 'Zeus', type: CardType.Character, cost: 6, ownerId: h.p1Id, zone: ZoneType.Hand } as any);
        p1.hand.push({ instanceId: 'other', name: 'Someone Else', type: CardType.Character, cost: 2, ownerId: h.p1Id, zone: ZoneType.Hand } as any);

        await executorOf().execute(
            { type: 'play_card', target: { type: 'card_from_hand', filter: { name: 'same_as_banished' } }, free: true },
            { player: p1, card: hades, eventContext: {} });

        expect(p1.play.some((c: any) => c.instanceId === 'zeus-hand')).toBe(true);   // the Zeus was played
        expect(p1.hand.some((c: any) => c.instanceId === 'zeus-hand')).toBe(false);
        expect(p1.hand.some((c: any) => c.instanceId === 'other')).toBe(true);       // the unrelated card stayed
    });

    it('plays nothing when no same-named card is in hand', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const hades: any = { instanceId: 'hades', name: 'Hades', type: CardType.Character, ownerId: h.p1Id,
            zone: ZoneType.Play, meta: { lastBanishedForCost: { name: 'Zeus' } } };
        p1.play.push(hades);
        p1.hand.push({ instanceId: 'other', name: 'Someone Else', type: CardType.Character, cost: 2, ownerId: h.p1Id, zone: ZoneType.Hand } as any);

        await executorOf().execute(
            { type: 'play_card', target: { type: 'card_from_hand', filter: { name: 'same_as_banished' } }, free: true },
            { player: p1, card: hades, eventContext: {} });

        expect(p1.hand.some((c: any) => c.instanceId === 'other')).toBe(true);        // unchanged
        expect(p1.play.some((c: any) => c.instanceId === 'other')).toBe(false);
    });
});
