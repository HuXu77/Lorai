import { describe, expect, it, vi } from 'vitest';
import { TurnManager, Phase } from '../../engine/actions';
import { GameEvent } from '../../engine/abilities/events';
import { executePlayCard } from '../../engine/game-actions/play-card-action';
import { CardInstance, CardType, ZoneType } from '../../engine/models';
import { GameStateManager } from '../../engine/state';

describe('free play pipeline', () => {
    it('skips ink payment but preserves registration, events, and enters-exerted handling', async () => {
        const game = new GameStateManager();
        const playerId = game.addPlayer('p1', 'Player 1');
        const player = game.getPlayer(playerId);
        game.state.turnPlayerId = playerId;
        game.state.turnCount = 4;
        game.state.phase = Phase.Main;

        const card = {
            instanceId: 'free-card',
            ownerId: playerId,
            name: 'Free Character',
            type: CardType.Character,
            cost: 7,
            zone: ZoneType.Hand,
            ready: true,
            damage: 0,
            parsedEffects: [{ action: 'enters_play_exerted' }],
            meta: {},
        } as CardInstance;
        player.hand.push(card);

        const turnManager = new TurnManager(game);
        turnManager.recalculateEffects = vi.fn();
        const registerCard = vi.spyOn(turnManager.abilitySystem, 'registerCard');
        const emitEvent = vi.spyOn(turnManager.abilitySystem, 'emitEvent').mockResolvedValue([]);

        const played = await executePlayCard(
            turnManager,
            player,
            card.instanceId,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            { free: true }
        );

        expect(played).toBe(true);
        expect(player.inkwell).toHaveLength(0);
        expect(player.hand).toHaveLength(0);
        expect(player.play).toEqual([card]);
        expect(card.zone).toBe(ZoneType.Play);
        expect(card.ready).toBe(false);
        expect(card.turnPlayed).toBe(4);
        expect(registerCard).toHaveBeenCalledWith(card);
        expect(emitEvent).toHaveBeenCalledWith(GameEvent.CARD_PLAYED, {
            card,
            player,
            targetCard: undefined,
        });
    });
});
