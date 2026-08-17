import { TestHarness } from '../engine-test-utils';
import { CardType, ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 23 — chosen_characters (plural).
 *
 * "Remove up to 1 damage from each of 2 chosen characters" (Gumbo Pot) / "Move 2 chosen characters
 * of yours to the same location" (Voyage). The COUNT of characters to choose is carried on the
 * effect (heal.count / move.amount), not the chosen_characters target, so the heal and move
 * handlers thread it onto target.count before resolving. Resolution then honours target.count.
 */
describe('APP-612 batch 23 — chosen_characters', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
        // The default harness auto-selector picks a single option; a real multi-select chooser
        // returns up to `max`. Override locally so a count:2 choice actually yields 2 selections.
        h.turnManager.emitChoiceRequest = async (choice: any) => {
            const valid = (choice.options || []).filter((o: any) => o.valid !== false);
            const max = typeof choice.max === 'number' ? choice.max : 1;
            return {
                requestId: choice.id,
                playerId: choice.playerId,
                selectedIds: valid.slice(0, max).map((o: any) => o.id),
                timestamp: Date.now(),
            };
        };
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;

    function put(ownerId: string, name: string, extra: any = {}) {
        const c = { instanceId: `${ownerId}:${name}`, name, type: CardType.Character, ownerId, zone: ZoneType.Play, ready: true, damage: 0, ...extra };
        h.getPlayer(ownerId).play.push(c);
        return c;
    }

    it('reports as implemented', () => {
        expect(isTargetTypeImplemented('chosen_characters')).toBe(true);
    });

    it('resolves to exactly `count` characters', async () => {
        put(h.p1Id, 'A'); put(h.p1Id, 'B'); put(h.p1Id, 'C');
        const two = await executorOf().resolveTargets(
            { type: 'chosen_characters', count: 2 },
            { player: h.getPlayer(h.p1Id), card: { instanceId: 'src', ownerId: h.p1Id }, eventContext: {} });
        expect(two).toHaveLength(2);
    });

    it('Gumbo Pot: heal threads its count (2) onto the target and heals two characters', async () => {
        const a = put(h.p1Id, 'A', { damage: 2 });
        const b = put(h.p1Id, 'B', { damage: 2 });
        const c = put(h.p1Id, 'C', { damage: 2 });

        await executorOf().execute(
            { type: 'heal', amount: 1, count: 2, target: { type: 'chosen_characters' } },
            { player: h.getPlayer(h.p1Id), card: { instanceId: 'gumbo', name: 'Gumbo Pot', ownerId: h.p1Id }, eventContext: {} });

        // Exactly two characters were healed by 1 (2 -> 1); the third is untouched.
        const healed = [a, b, c].filter(x => x.damage === 1).length;
        const untouched = [a, b, c].filter(x => x.damage === 2).length;
        expect(healed).toBe(2);
        expect(untouched).toBe(1);
    });
});
