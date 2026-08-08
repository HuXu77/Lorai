import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EffectExecutor } from '../../engine/abilities/executor';

/**
 * APP-619 (projection): the group target types `all_opposing_characters`,
 * `each_opposing_character` and `all_friendly_characters` used to IGNORE their filter —
 * they returned every character on the relevant side regardless of what the card said. So
 * "deal 1 to each DAMAGED opposing character" hit undamaged ones, and "opposing characters
 * with 2 ¤ or less" hit everyone. They now go through the shared candidate query, which
 * applies the filter.
 *
 * Proven able to fail: revert any of these cases to `.filter(c => c.type === 'Character')`
 * and the matching assertion below (which asserts the NARROW, correct set) goes red.
 */
describe('Group target types honour their filter', () => {
    let executor: EffectExecutor;
    let p1: any;
    let p2: any;

    beforeEach(() => {
        p1 = { id: 'p1', name: 'P1', play: [], hand: [], deck: [], discard: [], inkwell: [] };
        p2 = { id: 'p2', name: 'P2', play: [], hand: [], deck: [], discard: [], inkwell: [] };
        const turnManager: any = {
            game: { state: { players: { p1, p2 } } },
            logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
        };
        executor = new EffectExecutor(turnManager);
    });

    const ctx = () => ({ player: p1, card: { instanceId: 'src', type: 'Character', ownerId: 'p1' }, eventContext: {} } as any);
    const ids = (cards: any[]) => cards.map(c => c.instanceId).sort();

    it('all_opposing_characters + {damaged:true} keeps only damaged opponents', async () => {
        p2.play = [
            { instanceId: 'hurt', type: 'Character', ownerId: 'p2', damage: 2 },
            { instanceId: 'fine', type: 'Character', ownerId: 'p2', damage: 0 },
        ];
        const targets = await (executor as any).resolveTargets(
            { type: 'all_opposing_characters', filter: { damaged: true } }, ctx());
        expect(ids(targets)).toEqual(['hurt']);
    });

    it('all_opposing_characters + {maxStrength:2} keeps only weak opponents', async () => {
        p2.play = [
            { instanceId: 'weak', type: 'Character', ownerId: 'p2', strength: 1 },
            { instanceId: 'strong', type: 'Character', ownerId: 'p2', strength: 5 },
        ];
        const targets = await (executor as any).resolveTargets(
            { type: 'all_opposing_characters', filter: { maxStrength: 2 } }, ctx());
        expect(ids(targets)).toEqual(['weak']);
    });

    it('all_friendly_characters + {subtype} keeps only that subtype', async () => {
        p1.play = [
            { instanceId: 'princess', type: 'Character', ownerId: 'p1', subtypes: ['Princess'] },
            { instanceId: 'villain', type: 'Character', ownerId: 'p1', subtypes: ['Villain'] },
        ];
        const targets = await (executor as any).resolveTargets(
            { type: 'all_friendly_characters', filter: { subtype: 'Princess' } }, ctx());
        expect(ids(targets)).toEqual(['princess']);
    });

    it('no filter still returns the whole side', async () => {
        p2.play = [
            { instanceId: 'a', type: 'Character', ownerId: 'p2' },
            { instanceId: 'b', type: 'Character', ownerId: 'p2' },
        ];
        const targets = await (executor as any).resolveTargets({ type: 'all_opposing_characters' }, ctx());
        expect(ids(targets)).toEqual(['a', 'b']);
    });
});
