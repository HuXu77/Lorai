import { TestHarness } from '../engine-test-utils';
import { CardType, ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 21 — opponent_choice_return + global_banish_except_chosen.
 *
 *  - opponent_choice_return (Daisy Duck - Multitalented Pirate): "chosen opponent chooses one of
 *    their characters and returns that card to their hand." The bounce is bad for the opponent, so
 *    the bot gives up its least valuable character.
 *  - global_banish_except_chosen (Cataclysmic Cyclone): "each Illumineer chooses one of their
 *    characters, items, or locations [to keep]. Then banish all OTHER opposing characters, items,
 *    and locations." Each opponent keeps its most valuable permanent; the rest of theirs is banished.
 */
describe('APP-612 batch 21 — opponent return / keep-one-banish-rest', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;
    const exec = (effect: any) =>
        executorOf().execute(effect, {
            player: h.getPlayer(h.p1Id),
            card: { instanceId: 'src', name: 'Source', ownerId: h.p1Id },
            eventContext: {},
        });
    function put(ownerId: string, name: string, type: CardType, cost: number) {
        const c = { instanceId: `${ownerId}:${name}`, name, type, cost, ownerId, zone: ZoneType.Play, ready: true, damage: 0 };
        h.getPlayer(ownerId).play.push(c);
        return c;
    }
    const inPlay = (ownerId: string, id: string) => h.getPlayer(ownerId).play.some((c: any) => c.instanceId === id);
    const inHand = (ownerId: string, id: string) => h.getPlayer(ownerId).hand.some((c: any) => c.instanceId === id);

    it('reports the markers as implemented', () => {
        expect(isTargetTypeImplemented('opponent_character')).toBe(true);
        expect(isTargetTypeImplemented('each_opponent_chooses_one_card_to_keep')).toBe(true);
    });

    it('opponent_choice_return: opponent returns its cheapest character to hand', async () => {
        put(h.p2Id, 'Cheap Char', CardType.Character, 1);
        put(h.p2Id, 'Pricey Char', CardType.Character, 6);
        put(h.p2Id, 'An Item', CardType.Item, 2); // not a character — untouched

        await exec({ type: 'opponent_choice_return', target: { type: 'opponent_character' } });

        expect(inPlay(h.p2Id, `${h.p2Id}:Cheap Char`)).toBe(false);
        expect(inHand(h.p2Id, `${h.p2Id}:Cheap Char`)).toBe(true);   // returned to hand, not banished
        expect(inPlay(h.p2Id, `${h.p2Id}:Pricey Char`)).toBe(true);
        expect(inPlay(h.p2Id, `${h.p2Id}:An Item`)).toBe(true);
    });

    it('global_banish_except_chosen: each opponent keeps its best permanent, loses the rest', async () => {
        put(h.p2Id, 'Weak Char', CardType.Character, 1);
        put(h.p2Id, 'An Item', CardType.Item, 2);
        const best = put(h.p2Id, 'Big Char', CardType.Character, 7);

        await exec({ type: 'global_banish_except_chosen', target: { type: 'each_opponent_chooses_one_card_to_keep' } });

        expect(inPlay(h.p2Id, best.instanceId)).toBe(true);              // most valuable kept
        expect(inPlay(h.p2Id, `${h.p2Id}:Weak Char`)).toBe(false);      // rest banished
        expect(inPlay(h.p2Id, `${h.p2Id}:An Item`)).toBe(false);
    });

    it("global_banish_except_chosen leaves the caster's own board alone", async () => {
        put(h.p1Id, 'My Char', CardType.Character, 3);
        put(h.p1Id, 'My Other', CardType.Character, 4);
        put(h.p2Id, 'Foe A', CardType.Character, 2);
        put(h.p2Id, 'Foe B', CardType.Character, 5);

        await exec({ type: 'global_banish_except_chosen', target: { type: 'each_opponent_chooses_one_card_to_keep' } });

        // Only OPPOSING cards are banished; the caster keeps everything.
        expect(inPlay(h.p1Id, `${h.p1Id}:My Char`)).toBe(true);
        expect(inPlay(h.p1Id, `${h.p1Id}:My Other`)).toBe(true);
        // Opponent keeps exactly one (its best).
        expect(h.getPlayer(h.p2Id).play.length).toBe(1);
        expect(inPlay(h.p2Id, `${h.p2Id}:Foe B`)).toBe(true);
    });
});
