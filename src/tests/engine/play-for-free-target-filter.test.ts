import { TestHarness } from '../engine-test-utils';
import { CardType, ZoneType } from '../../engine/models';

/**
 * APP-612 batch 16 — play_for_free reads the restriction off the TARGET marker.
 *
 * "You may play a character with cost 5 or less for free." (Just in Time) parses to
 * `{type:'play_for_free', target:{type:'card_from_hand', filter:{cardType:'character',
 * costLimit:5}}}`. executePlayForFree read `effect.filter` (undefined) — so it offered EVERY
 * card in hand for free, ignoring the type/cost/subtype restriction. It now reads
 * `effect.target.filter`, aliases `costLimit`→`maxCost`, and resolves the `same_name_as_self`
 * sentinel (Bad-Anon) against the source card.
 *
 * The TestHarness auto-selects the FIRST valid option, so each case puts an INELIGIBLE card
 * first: the old code offered it and played it; the fix excludes it and plays the eligible one.
 */
describe('APP-612 batch 16 — play_for_free honours the target filter', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;

    const run = async (effect: any, sourceName = 'Source') => {
        const player = h.getPlayer(h.p1Id);
        await executorOf().execute(effect, {
            player,
            card: { instanceId: 'src', name: sourceName, ownerId: h.p1Id },
            eventContext: {},
        });
        return player;
    };

    const inPlay = (player: any, name: string) => player.play.some((c: any) => c.name === name);
    const inHand = (player: any, name: string) => player.hand.some((c: any) => c.name === name);

    it('Just in Time: only a character with cost ≤ 5 is playable (costLimit alias)', async () => {
        h.setHand(h.p1Id, [
            { name: 'Costly Hero', type: CardType.Character, cost: 7 }, // ineligible: over the cost limit
            { name: 'Cheap Hero', type: CardType.Character, cost: 3 },  // eligible
        ]);
        const player = await run({ type: 'play_for_free', target: { type: 'card_from_hand', filter: { cardType: 'character', costLimit: 5 } } });
        expect(inPlay(player, 'Cheap Hero')).toBe(true);
        expect(inPlay(player, 'Costly Hero')).toBe(false);
        expect(inHand(player, 'Costly Hero')).toBe(true);
    });

    it('Just in Time: an Item is not offered even at low cost (cardType gate)', async () => {
        h.setHand(h.p1Id, [
            { name: 'Cheap Item', type: CardType.Item, cost: 1 },      // ineligible: wrong type
            { name: 'Cheap Hero', type: CardType.Character, cost: 3 }, // eligible
        ]);
        const player = await run({ type: 'play_for_free', target: { type: 'card_from_hand', filter: { cardType: 'character', costLimit: 5 } } });
        expect(inPlay(player, 'Cheap Hero')).toBe(true);
        expect(inPlay(player, 'Cheap Item')).toBe(false);
    });

    it('Aladdin: only an Ally character with cost ≤ 3 is playable', async () => {
        h.setHand(h.p1Id, [
            { name: 'Plain Hero', type: CardType.Character, cost: 2, subtypes: ['Hero'] }, // ineligible: not Ally
            { name: 'Ally Hero', type: CardType.Character, cost: 2, subtypes: ['Ally'] },  // eligible
        ]);
        const player = await run({ type: 'play_for_free', target: { type: 'character', filter: { classification: 'Ally', maxCost: 3 } } });
        expect(inPlay(player, 'Ally Hero')).toBe(true);
        expect(inPlay(player, 'Plain Hero')).toBe(false);
    });

    it("Bad-Anon: same_name_as_self resolves to the source card's name", async () => {
        h.setHand(h.p1Id, [
            { name: 'Other Guy', type: CardType.Character, cost: 2 },  // ineligible: different name
            { name: 'Bad Guy', type: CardType.Character, cost: 2 },    // eligible: same name as source
        ]);
        const player = await run(
            { type: 'play_for_free', target: { type: 'card_from_hand', filter: { name: 'same_name_as_self' } } },
            'Bad Guy');
        expect(inPlay(player, 'Bad Guy')).toBe(true);
        expect(inPlay(player, 'Other Guy')).toBe(false);
    });
});
