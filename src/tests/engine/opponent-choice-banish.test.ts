import { TestHarness } from '../engine-test-utils';
import { CardType, ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 20 — opponent-forced-choice banish effects.
 *
 *  - opponents_choose_action: "each opposing player chooses and banishes one of their items or
 *    locations" (Disastrous Sandstorm) / "the opposing players together choose … of theirs and
 *    banish it" (Tamatoa - Grabby Crab). Newly implemented.
 *  - opponent_choice_action already existed; it now honours a nested `filter.cardType` so Be King
 *    Undisputed ("each opponent banishes one of their characters") banishes a character rather than
 *    a cheaper item, and still reads a top-level `mine` (Fortunate Hit banishes one of YOUR items).
 *
 * Choices are modelled with the engine's existing "least bad" bot heuristic (give up the cheapest).
 */
describe('APP-612 batch 20 — opponent forced-choice banish', () => {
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
    const has = (ownerId: string, id: string) => h.getPlayer(ownerId).play.some((c: any) => c.instanceId === id);

    it('reports the markers as implemented', () => {
        expect(isTargetTypeImplemented('opponent_chosen')).toBe(true);
        expect(isTargetTypeImplemented('opponent_chosen_character')).toBe(true);
    });

    it('opponents_choose_action (each): every opponent banishes their cheapest item/location', async () => {
        put(h.p2Id, 'Cheap Item', CardType.Item, 1);
        put(h.p2Id, 'Dear Item', CardType.Item, 4);
        put(h.p2Id, 'Their Char', CardType.Character, 2); // wrong kind — untouched

        await exec({ type: 'opponents_choose_action', action: 'banish', target: { type: 'opponent_chosen', cardType: ['item', 'location'] }, amount: 1 });

        expect(has(h.p2Id, `${h.p2Id}:Cheap Item`)).toBe(false);
        expect(has(h.p2Id, `${h.p2Id}:Dear Item`)).toBe(true);
        expect(has(h.p2Id, `${h.p2Id}:Their Char`)).toBe(true);
    });

    it('opponents_choose_action (together): banishes exactly one card total', async () => {
        put(h.p2Id, 'Item A', CardType.Item, 1);
        put(h.p2Id, 'Loc B', CardType.Location, 3);

        await exec({ type: 'opponents_choose_action', action: 'banish', target: { type: 'opponent_chosen', mine: false, cardType: ['item', 'location'] }, chooser: 'opponents_together' });

        const remaining = h.getPlayer(h.p2Id).play.filter((c: any) => ['Item', 'Location'].includes(c.type)).length;
        expect(remaining).toBe(1); // one banished, one kept
    });

    it('opponent_choice_action honours nested filter.cardType (Be King banishes a character, not the cheaper item)', async () => {
        put(h.p2Id, 'Cheap Item', CardType.Item, 1);
        const char = put(h.p2Id, 'Their Hero', CardType.Character, 5);

        await exec({ type: 'opponent_choice_action', action: 'banish', target: { type: 'chosen_card', filter: { cardType: 'character', mine: true, zone: 'play' } } });

        expect(has(h.p2Id, char.instanceId)).toBe(false);            // the character was banished
        expect(has(h.p2Id, `${h.p2Id}:Cheap Item`)).toBe(true);      // the cheaper item was NOT
    });

    it('opponent_choice_action with top-level mine banishes one of YOUR items (Fortunate Hit)', async () => {
        put(h.p1Id, 'My Cheap Item', CardType.Item, 2);
        put(h.p1Id, 'My Dear Item', CardType.Item, 5);

        await exec({ type: 'opponent_choice_action', action: 'banish', target: { type: 'opponent_chosen', mine: true, cardType: 'item' } });

        expect(has(h.p1Id, `${h.p1Id}:My Cheap Item`)).toBe(false);  // caster's cheapest item banished
        expect(has(h.p1Id, `${h.p1Id}:My Dear Item`)).toBe(true);
    });
});
