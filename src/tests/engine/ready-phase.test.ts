import { TestHarness } from '../engine-test-utils';
import { ZoneType, CardType } from '../../engine/models';
import { executeReadyPhase } from '../../engine/phases/ready-phase';

describe('Turn Phase: Ready', () => {
    let harness: TestHarness;

    beforeEach(async () => {
        harness = new TestHarness();
        await harness.initialize();
    });

    it('should ready exerted characters, items, locations, and ink', async () => {
        const p1 = harness.getPlayer(harness.p1Id);
        
        // Setup exerted cards
        p1.play = [
            { id: 1, name: 'Char1', type: CardType.Character, exerted: true, ready: false } as any,
            { id: 2, name: 'Item1', type: CardType.Item, exerted: true, ready: false } as any,
            { id: 3, name: 'Loc1', type: CardType.Location, exerted: true, ready: false } as any,
        ];
        
        p1.inkwell = [
            { id: 4, name: 'Ink1', type: CardType.Character, ready: false } as any
        ];

        await executeReadyPhase(harness.turnManager, p1);

        expect(p1.play[0].ready).toBe(true);
        expect(p1.play[1].ready).toBe(true);
        expect(p1.play[2].ready).toBe(true);
        expect(p1.inkwell[0].ready).toBe(true);
    });

    it('should not ready a character with a "cannot ready" active effect', async () => {
        const p1 = harness.getPlayer(harness.p1Id);
        
        const character = { id: 1, instanceId: 'char-1', name: 'Char1', type: CardType.Character, exerted: true, ready: false } as any;
        p1.play = [character];
        
        // Add an active effect that prevents readying
        harness.game.state.activeEffects.push({
            id: 'freeze-effect',
            sourcePlayerId: harness.p2Id,
            sourceCardId: 'source-1',
            targetInstanceId: 'char-1',
            effect: {
                type: 'cant_ready',
                duration: 'until_next_turn_start'
            }
        });
        
        harness.turnManager.recalculateEffects(); // Apply active effects
        await executeReadyPhase(harness.turnManager, p1);

        expect(character.ready).toBe(false);
    });

    it('should not ready a character with an unconditional "cant_ready" static ability', async () => {
        const p1 = harness.getPlayer(harness.p1Id);
        
        const character = { 
            id: 1, 
            instanceId: 'char-1', 
            name: 'Char1', 
            type: CardType.Character, 
            exerted: true, 
            ready: false,
            parsedEffects: [{
                effects: [{
                    type: 'restriction',
                    restriction: 'cant_ready',
                    duration: 'permanent'
                }]
            }]
        } as any;
        p1.play = [character];
        
        await executeReadyPhase(harness.turnManager, p1);

        expect(character.ready).toBe(false);
    });
});
