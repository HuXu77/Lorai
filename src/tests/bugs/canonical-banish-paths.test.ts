import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GameEvent } from '../../engine/abilities/events';
import { CardType, ZoneType } from '../../engine/models';
import { TestHarness } from '../engine-test-utils';

describe('opponent-interaction banishment uses the canonical flow', () => {
    let harness: TestHarness;

    beforeEach(async () => {
        harness = new TestHarness();
        await harness.initialize();
    });

    function executor(): any {
        return harness.turnManager.abilitySystem.executor;
    }

    function context(player: any, source: any): any {
        return {
            player,
            card: source,
            gameState: harness.game.state,
            eventContext: { event: GameEvent.ABILITY_ACTIVATED, timestamp: Date.now() }
        };
    }

    function setDrawOnBanishCharacter(playerId: string, name: string): any {
        harness.setPlay(playerId, [{
            name,
            type: CardType.Character,
            cost: 1,
            willpower: 1,
            parsedEffects: [{
                trigger: 'on_banished',
                action: 'draw',
                target: 'player',
                amount: 1,
                rawText: 'When this character is banished, draw a card.'
            }]
        }]);
        return harness.getPlayer(playerId).play[0];
    }

    it('fires an on-banish ability when the opponent chooses a character to banish', async () => {
        const player = harness.getPlayer(harness.p1Id);
        const opponent = harness.getPlayer(harness.p2Id);
        const source = { instanceId: 'source', name: 'Source', ownerId: player.id };
        const victim = setDrawOnBanishCharacter(opponent.id, 'Draw-on-Banish Victim');
        harness.setDeck(opponent.id, ['Mickey Mouse - Detective']);

        await executor().execute(
            { type: 'opponent_choice_banish', amount: 1 },
            context(player, source)
        );

        expect(opponent.play).not.toContain(victim);
        expect(opponent.discard).toContain(victim);
        expect(victim.zone).toBe(ZoneType.Discard);
        expect(opponent.hand).toHaveLength(1);
    });

    it('puts an unpaid self-banish into discard and fires its on-banish ability', async () => {
        const player = harness.getPlayer(harness.p1Id);
        const source = setDrawOnBanishCharacter(player.id, 'Unpaid Source');
        harness.setDeck(player.id, ['Mickey Mouse - Detective']);

        await executor().execute(
            { type: 'opponent_pay_to_banish_self', cost: 1 },
            context(player, source)
        );

        expect(player.play).not.toContain(source);
        expect(player.discard).toContain(source);
        expect(source.zone).toBe(ZoneType.Discard);
        expect(player.hand).toHaveLength(1);
    });

    it('banishes both chosen cards to discard and emits one event for each', async () => {
        const player = harness.getPlayer(harness.p1Id);
        const opponent = harness.getPlayer(harness.p2Id);
        harness.setPlay(player.id, [{ name: 'Player Victim', type: CardType.Character }]);
        harness.setPlay(opponent.id, [{ name: 'Opponent Victim', type: CardType.Character }]);
        const playerVictim = player.play[0];
        const opponentVictim = opponent.play[0];
        const source = { instanceId: 'source', name: 'Source', ownerId: player.id };
        const emitSpy = vi.spyOn(harness.turnManager.abilitySystem, 'emitEvent');

        await executor().execute(
            { type: 'opponent_together_choice_banish', amount: 1 },
            context(player, source)
        );

        expect(player.discard).toContain(playerVictim);
        expect(opponent.discard).toContain(opponentVictim);
        const banishEvents = emitSpy.mock.calls.filter(([event]) => event === GameEvent.CARD_BANISHED);
        expect(banishEvents).toHaveLength(2);
    });

    it('uses the canonical event path for generic opponent-choice banish', async () => {
        const player = harness.getPlayer(harness.p1Id);
        const opponent = harness.getPlayer(harness.p2Id);
        harness.setPlay(opponent.id, [{ name: 'Chosen Victim', type: CardType.Character, cost: 1 }]);
        const victim = opponent.play[0];
        const source = { instanceId: 'source', name: 'Source', ownerId: player.id };
        const emitSpy = vi.spyOn(harness.turnManager.abilitySystem, 'emitEvent');

        await executor().execute(
            {
                type: 'opponent_choice_action',
                action: 'banish',
                target: { mine: false, cardType: 'character' }
            },
            context(player, source)
        );

        expect(opponent.discard).toContain(victim);
        expect(emitSpy).toHaveBeenCalledWith(
            GameEvent.CARD_BANISHED,
            expect.objectContaining({ card: victim, banisher: source })
        );
    });
});
