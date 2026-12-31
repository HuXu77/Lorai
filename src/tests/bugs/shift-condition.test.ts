import { describe, it, expect, beforeEach } from 'vitest';
import { TestHarness } from '../engine-test-utils';
import { GameEvent } from '../../engine/abilities/events';

import { CardType } from '../../engine/models';

describe('APP-608: Shift Condition Silently Dropped', () => {
    let harness: TestHarness;

    beforeEach(async () => {
        harness = new TestHarness();
        await harness.initialize();
    });

    it("Baymax's Charging Station only draws a card when a character is played via shift", async () => {
        // Setup a situation where we can play a Floodborn normally, and via shift
        const station = harness.createCard(harness.p1Id, { name: "Baymax's Charging Station", type: CardType.Item });
        const bouncer1 = harness.createCard(harness.p1Id, { name: "Hades - King of Olympus", type: CardType.Character, cost: 8 }); // Floodborn
        const hadesTarget = harness.createCard(harness.p1Id, { name: "Hades - Lord of the Underworld", type: CardType.Character, cost: 4 }); // Base char to shift onto
        const bouncer2 = harness.createCard(harness.p1Id, { name: "Hades - King of Olympus", type: CardType.Character, cost: 8 }); // Floodborn to shift

        harness.setPlay(harness.p1Id, [station, hadesTarget]);
        harness.setHand(harness.p1Id, [bouncer1, bouncer2]);
        harness.setInk(harness.p1Id, 20); // Lots of ink

        const player = harness.game.getPlayer(harness.p1Id);
        
        // Add a card to the deck so we can actually draw it
        player.deck = [
            harness.createCard(harness.p1Id, { name: 'Deck Card 1', type: CardType.Character, cost: 1 }),
            harness.createCard(harness.p1Id, { name: 'Deck Card 2', type: CardType.Character, cost: 1 })
        ];

        await harness.turnManager.startGame(harness.p1Id);

        // 1. Play bouncer1 NORMALLY (not shifted)
        // Starts with 2 cards in hand (bouncer1, bouncer2).
        // Plays bouncer1 -> 1 card in hand.
        const handSizeBeforeNormal = player.hand.length;
        await harness.turnManager.resolveAction({
            type: 'PlayCard' as any,
            playerId: harness.p1Id,
            cardId: bouncer1.instanceId
        } as any);
        
        // Assert NO card was drawn (hand size should decrease by exactly 1 because we played bouncer1)
        expect(player.hand.length).toBe(handSizeBeforeNormal - 1);

        // 2. Play bouncer2 VIA SHIFT onto hadesTarget
        const handSizeBeforeShift = player.hand.length;
        await harness.turnManager.resolveAction({
            type: 'PlayCard' as any,
            playerId: harness.p1Id,
            cardId: bouncer2.instanceId,
            shiftTargetId: hadesTarget.instanceId
        } as any);

        // Assert 1 card was drawn because we used shift
        // We played bouncer2 (-1) but Baymax triggers and we draw (+1), so net change is 0.
        expect(player.hand.length).toBe(handSizeBeforeShift);
    });
});
