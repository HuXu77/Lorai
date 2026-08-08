import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EffectExecutor } from '../../engine/abilities/executor';

/**
 * APP-619: the type gate for chosen targets.
 *
 * The preset path (an event-supplied `eventContext.targetCard`) and the mock path
 * (`turnManager.mockPendingChoice`, used by tests) used to skip the card-type check that
 * the options list (`getValidTargets`) enforced. So a `chosen_item` effect handed a
 * Character — a card the options list would NEVER offer — was accepted, and the effect
 * ran on a character. This proves those two paths now reject the wrong card type and
 * still accept the right one.
 *
 * Proven able to fail: delete the `chosenTargetTypeMatches` gate in
 * `passesChosenTargetFilter` and every "should be rejected" case below goes green-to-red
 * inverted (the character is accepted again).
 */
describe('Chosen-target type gate (preset + mock paths)', () => {
    let executor: EffectExecutor;
    let p1: any;
    let p2: any;
    let itemCard: any;
    let characterCard: any;
    let sourceCard: any;

    beforeEach(() => {
        itemCard = { instanceId: 'item1', name: 'Magic Broom', type: 'Item', ownerId: 'p2', zone: 'play' };
        characterCard = { instanceId: 'char1', name: 'Opp Char', type: 'Character', ownerId: 'p2', zone: 'play' };
        sourceCard = { instanceId: 'src1', name: 'Source', type: 'Character', ownerId: 'p1', zone: 'play' };

        p1 = { id: 'p1', name: 'Player 1', play: [sourceCard], hand: [], deck: [], discard: [], inkwell: [] };
        p2 = { id: 'p2', name: 'Player 2', play: [itemCard, characterCard], hand: [], deck: [], discard: [], inkwell: [] };

        const turnManager: any = {
            game: { state: { players: { p1, p2 } } },
            logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
        };
        executor = new EffectExecutor(turnManager);
    });

    function contextWithPreset(preset: any): any {
        return {
            player: p1,
            card: sourceCard,
            eventContext: { targetCard: preset },
        };
    }

    describe('preset target (from the event)', () => {
        it('rejects a Character supplied for a chosen_item target', async () => {
            const targets = await (executor as any).resolveTargets(
                { type: 'chosen_item' }, contextWithPreset(characterCard));
            expect(targets).toEqual([]);
        });

        it('accepts an Item supplied for a chosen_item target', async () => {
            const targets = await (executor as any).resolveTargets(
                { type: 'chosen_item' }, contextWithPreset(itemCard));
            expect(targets.map((c: any) => c.instanceId)).toEqual(['item1']);
        });

        it('rejects an Item supplied for a chosen_character target', async () => {
            const targets = await (executor as any).resolveTargets(
                { type: 'chosen_character' }, contextWithPreset(itemCard));
            expect(targets).toEqual([]);
        });
    });

    describe('mock choice (from a test)', () => {
        function ctx(): any {
            const turnManager: any = {
                game: { state: { players: { p1, p2 } } },
                logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
                mockPendingChoice: undefined,
            };
            const exec = new EffectExecutor(turnManager);
            return { exec, turnManager, context: { player: p1, card: sourceCard, eventContext: {} } };
        }

        it('rejects a Character mock-chosen for a chosen_item target', async () => {
            const { exec, turnManager, context } = ctx();
            turnManager.mockPendingChoice = ['char1'];
            const targets = await (exec as any).resolveTargets({ type: 'chosen_item' }, context);
            expect(targets).toEqual([]);
        });

        it('accepts an Item mock-chosen for a chosen_item target', async () => {
            const { exec, turnManager, context } = ctx();
            turnManager.mockPendingChoice = ['item1'];
            const targets = await (exec as any).resolveTargets({ type: 'chosen_item' }, context);
            expect(targets.map((c: any) => c.instanceId)).toEqual(['item1']);
        });
    });
});
