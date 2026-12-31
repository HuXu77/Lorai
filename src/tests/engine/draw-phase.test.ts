import { TestHarness } from '../engine-test-utils';
import { ZoneType, CardType } from '../../engine/models';
import { executeDrawPhase } from '../../engine/phases/draw-phase';
import { GameEvent } from '../../engine/abilities/events';
import { vi } from 'vitest';

describe('Turn Phase: Draw', () => {
    let harness: TestHarness;

    beforeEach(async () => {
        harness = new TestHarness();
        await harness.initialize();
    });

    it('should skip draw on first turn for starting player', async () => {
        const p1 = harness.getPlayer(harness.p1Id);
        
        // Mock a deck with one card
        p1.deck = [{ id: 1, name: 'Card 1', zone: ZoneType.Deck } as any];
        p1.hand = [];

        // harness.initialize sets turnCount = 1 and turnPlayerId = p1Id
        expect(harness.game.state.turnCount).toBe(1);
        expect(harness.game.state.turnPlayerId).toBe(harness.p1Id);

        await executeDrawPhase(harness.turnManager, p1);

        // Deck should still have 1 card, hand should have 0
        expect(p1.deck.length).toBe(1);
        expect(p1.hand.length).toBe(0);
    });

    it('should draw exactly 1 card in subsequent turns', async () => {
        const p2 = harness.getPlayer(harness.p2Id);
        
        // Mock a deck
        p2.deck = [
            { id: 1, name: 'Card 1', zone: ZoneType.Deck } as any,
            { id: 2, name: 'Card 2', zone: ZoneType.Deck } as any
        ];
        p2.hand = [];

        // Simulate turn 2
        harness.game.state.turnCount = 2;
        harness.game.state.turnPlayerId = harness.p2Id;

        const emitSpy = vi.spyOn(harness.turnManager.abilitySystem, 'emitEvent');

        await executeDrawPhase(harness.turnManager, p2);

        expect(p2.deck.length).toBe(1);
        expect(p2.hand.length).toBe(1);
        expect(p2.hand[0].name).toBe('Card 2'); // pop() gets the last element
        expect(p2.hand[0].zone).toBe(ZoneType.Hand);

        expect(emitSpy).toHaveBeenCalledWith(GameEvent.CARD_DRAWN, expect.objectContaining({
            event: GameEvent.CARD_DRAWN,
            player: p2
        }));
    });

    it('should cause the player to lose the game immediately if trying to draw from an empty deck', async () => {
        const p1 = harness.getPlayer(harness.p1Id);
        
        p1.deck = [];
        p1.hand = [];

        // Simulate turn 3 for player 1
        harness.game.state.turnCount = 3;
        harness.game.state.turnPlayerId = harness.p1Id;

        await executeDrawPhase(harness.turnManager, p1);

        // Player 2 should be the winner
        expect(harness.game.state.winnerId).toBe(harness.p2Id);
    });
});
