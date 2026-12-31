import { TestHarness } from '../engine-test-utils';
import { ZoneType, CardType } from '../../engine/models';
import { executeSetPhase } from '../../engine/phases/set-phase';
import { GameEvent } from '../../engine/abilities/events';
import { vi } from 'vitest';

describe('Turn Phase: Set', () => {
    let harness: TestHarness;

    beforeEach(async () => {
        harness = new TestHarness();
        await harness.initialize();
    });

    it('should emit TURN_START event', async () => {
        const p1 = harness.getPlayer(harness.p1Id);
        
        const emitSpy = vi.spyOn(harness.turnManager.abilitySystem, 'emitEvent');

        await executeSetPhase(harness.turnManager, p1);

        expect(emitSpy).toHaveBeenCalledWith(GameEvent.TURN_START, expect.objectContaining({
            player: p1,
            event: GameEvent.TURN_START
        }));
    });

    it('should generate lore for locations in play', async () => {
        const p1 = harness.getPlayer(harness.p1Id);
        p1.lore = 0;
        
        p1.play = [
            { id: 1, name: 'Location 1', type: CardType.Location, lore: 1 } as any,
            { id: 2, name: 'Location 2', type: CardType.Location, lore: 2 } as any,
            { id: 3, name: 'Character 1', type: CardType.Character, lore: 1 } as any // Characters do NOT generate lore automatically
        ];

        await executeSetPhase(harness.turnManager, p1);

        expect(p1.lore).toBe(3); // 1 + 2 (from locations only)
    });

    it('should auto-trigger mandatory start of turn effects', async () => {
        const p1 = harness.getPlayer(harness.p1Id);
        
        const resolveSpy = vi.spyOn(harness.turnManager, 'resolveEffect');

        const card = { 
            id: 1, 
            name: 'Char1', 
            type: CardType.Character,
            parsedEffects: [{
                trigger: 'on_start_turn',
                action: 'damage',
                amount: 1,
                params: { optional: false }
            }, {
                trigger: 'on_start_turn',
                action: 'draw',
                params: { optional: true }
            }]
        } as any;
        
        p1.play = [card];

        await executeSetPhase(harness.turnManager, p1);

        // Should resolve the mandatory damage effect
        expect(resolveSpy).toHaveBeenCalledWith(p1, card.parsedEffects[0], card);
        // Should NOT resolve the optional draw effect automatically
        expect(resolveSpy).not.toHaveBeenCalledWith(p1, card.parsedEffects[1], card);
    });
});
