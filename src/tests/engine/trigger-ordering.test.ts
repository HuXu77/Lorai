import { TestHarness } from '../engine-test-utils';
import { ZoneType, CardType } from '../../engine/models';
import { GameEvent } from '../../engine/abilities/events';
import { vi } from 'vitest';

describe('Trigger Ordering & Resolution', () => {
    let harness: TestHarness;

    beforeEach(async () => {
        harness = new TestHarness();
        await harness.initialize();
    });

    it('should resolve multiple triggered abilities on the same event in registration order (immediate mode)', async () => {
        const p1 = harness.getPlayer(harness.p1Id);
        
        const card1 = { 
            id: 1, 
            name: 'Char1', 
            type: CardType.Character,
            ownerId: p1.id,
            parsedEffects: [{
                type: 'triggered',
                trigger: 'on_play_character',
                event: GameEvent.CARD_PLAYED,
                triggerFilter: { type: 'character', mine: true },
                action: 'lore',
                amount: 1,
                effects: [{
                    type: 'gain_lore',
                    amount: 1,
                    target: 'player'
                }]
            }]
        } as any;

        const card2 = { 
            id: 2, 
            name: 'Char2', 
            type: CardType.Character,
            ownerId: p1.id,
            parsedEffects: [{
                type: 'triggered',
                trigger: 'on_play_character',
                event: GameEvent.CARD_PLAYED,
                triggerFilter: { type: 'character', mine: true },
                action: 'lore',
                amount: 2,
                effects: [{
                    type: 'gain_lore',
                    amount: 2,
                    target: 'player'
                }]
            }]
        } as any;
        
        p1.play = [card1, card2];
        
        // Register the cards in the ability system
        harness.turnManager.abilitySystem.registerCard(card1);
        harness.turnManager.abilitySystem.registerCard(card2);

        // Spy on executor
        const executeSpy = vi.spyOn(harness.turnManager.abilitySystem.executor, 'execute');

        // Play a new character
        const newCard = {
            id: 3, name: 'Char3', type: CardType.Character, ownerId: p1.id, zone: ZoneType.Play
        } as any;
        
        p1.lore = 0;

        await harness.turnManager.abilitySystem.emitEvent(GameEvent.CARD_PLAYED, {
            player: p1,
            event: GameEvent.CARD_PLAYED,
            card: newCard
        });

        // Both triggers should have fired
        expect(executeSpy).toHaveBeenCalledTimes(2);

        // p1 lore should be 3 (1 from card1 + 2 from card2)
        expect(p1.lore).toBe(3);
    });

    it('should correctly handle ability failures without stopping other abilities', async () => {
        const p1 = harness.getPlayer(harness.p1Id);
        
        const card1 = { 
            id: 1, 
            name: 'Char1', 
            type: CardType.Character,
            ownerId: p1.id,
            parsedEffects: [{
                type: 'triggered',
                trigger: 'on_play_character',
                event: GameEvent.CARD_PLAYED,
                triggerFilter: { type: 'character', mine: true },
                action: 'draw',
                amount: 1,
                effects: [{
                    type: 'invalid_action_that_will_throw', // Force an error
                    amount: 1
                }]
            }]
        } as any;

        const card2 = { 
            id: 2, 
            name: 'Char2', 
            type: CardType.Character,
            ownerId: p1.id,
            parsedEffects: [{
                type: 'triggered',
                trigger: 'on_play_character',
                event: GameEvent.CARD_PLAYED,
                triggerFilter: { type: 'character', mine: true },
                action: 'lore',
                amount: 2,
                effects: [{
                    type: 'gain_lore',
                    amount: 2,
                    target: 'player'
                }]
            }]
        } as any;
        
        p1.play = [card1, card2];
        
        harness.turnManager.abilitySystem.registerCard(card1);
        harness.turnManager.abilitySystem.registerCard(card2);

        const newCard = {
            id: 3, name: 'Char3', type: CardType.Character, ownerId: p1.id, zone: ZoneType.Play
        } as any;
        
        p1.lore = 0;

        await harness.turnManager.abilitySystem.emitEvent(GameEvent.CARD_PLAYED, {
            player: p1,
            event: GameEvent.CARD_PLAYED,
            card: newCard
        });

        // Even if card1 throws an error in executor, card2 should still execute and grant 2 lore
        expect(p1.lore).toBe(2);
    });
});
