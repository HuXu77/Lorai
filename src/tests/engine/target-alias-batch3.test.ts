import { TestHarness } from '../engine-test-utils';
import { ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 chosen-variants, batch 3 — chosen_own_character (your characters) and
 * chosen_other_character (any board, excluding the source). Driven through the interactive
 * chosen path via a preset event target, so the owner gate and the source-exclusion are pinned
 * positively AND negatively.
 */
describe('APP-612 target aliases — batch 3 (chosen variants)', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const executorOf = () =>
        (h.turnManager.abilitySystem as any).executor ?? (h.turnManager.abilitySystem as any).effectExecutor;

    function add(ownerId: string, name: string) {
        const c = h.createCard(ownerId, { name, type: 'Character' as any });
        c.zone = ZoneType.Play;
        h.getPlayer(ownerId).play.push(c);
        return c;
    }

    // Resolve with a preset event target (the interactive branch that takes eventContext.targetCard).
    const resolveWithPreset = async (type: string, source: any, preset: any, player: any) =>
        executorOf().resolveTargets({ type }, { player, card: source, eventContext: { targetCard: preset } });

    it('both chosen-variants report as implemented', () => {
        expect(isTargetTypeImplemented('chosen_own_character')).toBe(true);
        expect(isTargetTypeImplemented('chosen_other_character')).toBe(true);
    });

    it('chosen_own_character accepts YOUR character and rejects the opponent\'s', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const source = add(h.p1Id, 'Mickey Mouse - True Friend');
        const mine = add(h.p1Id, 'Goofy - Musketeer');
        const enemy = add(h.p2Id, 'Mickey Mouse - True Friend');

        expect((await resolveWithPreset('chosen_own_character', source, mine, p1)).map((c: any) => c.instanceId))
            .toEqual([mine.instanceId]);
        expect(await resolveWithPreset('chosen_own_character', source, enemy, p1))
            .toEqual([]); // opponent's card is not "one of your characters"
    });

    it('chosen_other_character accepts another character (either board)', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const source = add(h.p1Id, 'Mickey Mouse - True Friend');
        const otherMine = add(h.p1Id, 'Goofy - Musketeer');
        const enemy = add(h.p2Id, 'Maleficent - Sorceress');

        expect((await resolveWithPreset('chosen_other_character', source, otherMine, p1)).map((c: any) => c.instanceId))
            .toEqual([otherMine.instanceId]);
        expect((await resolveWithPreset('chosen_other_character', source, enemy, p1)).map((c: any) => c.instanceId))
            .toEqual([enemy.instanceId]);
    });

    it('chosen_other_character excludes the source — with only the source in play it resolves to nothing', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const source = add(h.p1Id, 'Mickey Mouse - True Friend'); // the only character anywhere

        // Preset is the source itself: the interactive path skips a preset that IS the source and
        // falls through to the candidate list, which excludes the source — so nothing is choosable.
        const targets = await resolveWithPreset('chosen_other_character', source, source, p1);
        expect(targets).toEqual([]);
    });
});
