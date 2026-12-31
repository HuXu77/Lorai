import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it, vi } from 'vitest';
import { Phase } from '../../engine/actions';
import { GameEvent } from '../../engine/abilities/events';
import { executePlayCard } from '../../engine/game-actions/play-card-action';
import { executeSingSong } from '../../engine/game-actions/sing-song';
import { CardType, ZoneType } from '../../engine/models';

function card(id: string, type: CardType, parsedEffects: any[] = [], subtypes?: string[], cost = 0) {
    return {
        instanceId: id,
        ownerId: 'p1',
        name: id,
        type,
        subtypes,
        cost,
        zone: ZoneType.Hand,
        ready: true,
        damage: 0,
        parsedEffects,
        meta: {},
    } as any;
}

function harness(cardToPlay: any, board: any[] = [], opponentBoard: any[] = []) {
    const player = {
        id: 'p1',
        name: 'Player 1',
        hand: [cardToPlay],
        play: board,
        deck: [],
        discard: [],
        inkwell: [],
        restrictions: [],
        costReductions: [],
    } as any;
    const opponent = {
        id: 'p2',
        name: 'Player 2',
        hand: [],
        play: opponentBoard,
        deck: [],
        discard: [],
        inkwell: [],
        restrictions: [],
        costReductions: [],
    } as any;
    const turnManager = {
        game: {
            state: {
                phase: Phase.Main,
                turnCount: 1,
                activeEffects: [],
                players: { p1: player, p2: opponent },
            },
        },
        abilitySystem: {
            isRestricted: () => false,
            getModifiedCost: vi.fn(() => 0),
            playFromDiscard: vi.fn(),
            ownStaticEffects: vi.fn(() => []),
            damageOnEntry: () => 0,
            registerCard: vi.fn(),
            executeActionCard: vi.fn(async () => undefined),
            emitEvent: vi.fn(async () => []),
        },
        getSingingValue: vi.fn((singer: any) => singer.cost),
        logger: {
            debug: vi.fn(),
            error: vi.fn(),
            action: vi.fn(),
            effect: vi.fn(),
        },
        recalculateEffects: vi.fn(),
        resolveEffect: vi.fn(async () => undefined),
    } as any;

    return { player, opponent, turnManager };
}

describe('play trigger event dispatch', () => {
    it('uses one CARD_PLAYED dispatch and never executes legacy play loops', async () => {
        const watcher = card('watcher', CardType.Character, [
            { id: 'character', trigger: 'on_character_played' },
            { id: 'global', trigger: 'on_play_other' },
        ]);
        watcher.zone = ZoneType.Play;
        const playedCard = card('played', CardType.Character, [
            { id: 'self', trigger: 'on_play' },
        ]);
        const { player, turnManager } = harness(playedCard, [watcher]);

        await executePlayCard(turnManager, player, playedCard.instanceId);

        // Exactly ONE CARD_PLAYED dispatch (no double-fire), and no legacy resolveEffect loops.
        const emitCalls = (turnManager.abilitySystem.emitEvent as any).mock.calls;
        const cardPlayedCalls = emitCalls.filter((c: any[]) => c[0] === GameEvent.CARD_PLAYED);
        expect(cardPlayedCalls).toHaveLength(1);
        expect(turnManager.abilitySystem.emitEvent).toHaveBeenCalledWith(
            GameEvent.CARD_PLAYED,
            expect.objectContaining({ card: playedCard, player })
        );
        // A permanent entering play now also announces CARD_ENTERS_PLAY (APP-614), self-gated.
        expect(emitCalls.some((c: any[]) => c[0] === GameEvent.CARD_ENTERS_PLAY)).toBe(true);
        expect(turnManager.resolveEffect).not.toHaveBeenCalled();
    });

    it('emits CARD_PLAYED for a paid Song without claiming that a character sang it', async () => {
        const watcher = card('watcher', CardType.Character, [
            { id: 'song', trigger: 'on_play_song' },
        ]);
        watcher.zone = ZoneType.Play;
        const song = card('song', CardType.Action, [], ['Song']);
        const { player, turnManager } = harness(song, [watcher]);

        await executePlayCard(turnManager, player, song.instanceId);

        expect(turnManager.abilitySystem.emitEvent).toHaveBeenCalledTimes(1);
        expect(turnManager.abilitySystem.emitEvent).toHaveBeenCalledWith(
            GameEvent.CARD_PLAYED,
            expect.objectContaining({ card: song, player })
        );
        expect(turnManager.resolveEffect).not.toHaveBeenCalled();
    });

    it('emits one ordered singing event per singer after the Song is played', async () => {
        const singerOne = card('singer-1', CardType.Character, [], undefined, 2);
        const singerTwo = card('singer-2', CardType.Character, [], undefined, 2);
        singerOne.zone = ZoneType.Play;
        singerTwo.zone = ZoneType.Play;
        const song = card('song', CardType.Action, [], ['Song'], 4);
        const { player, turnManager } = harness(song, [singerOne, singerTwo]);

        await executePlayCard(
            turnManager,
            player,
            song.instanceId,
            undefined,
            undefined,
            undefined,
            undefined,
            [singerOne.instanceId, singerTwo.instanceId]
        );

        expect(turnManager.abilitySystem.emitEvent.mock.calls.map((call: any[]) => call[0])).toEqual([
            GameEvent.CARD_PLAYED,
            GameEvent.CARD_EXERTED,
            GameEvent.CARD_SINGS_SONG,
            GameEvent.CARD_EXERTED,
            GameEvent.CARD_SINGS_SONG,
        ]);
        expect(turnManager.abilitySystem.emitEvent.mock.calls[2][1]).toEqual(expect.objectContaining({
            card: singerOne,
            sourceCard: singerOne,
            songCard: song,
        }));
        expect(turnManager.abilitySystem.emitEvent.mock.calls[4][1]).toEqual(expect.objectContaining({
            card: singerTwo,
            sourceCard: singerTwo,
            songCard: song,
        }));
    });

    it('routes the public SingSong action through the same play pipeline', async () => {
        const singer = card('singer', CardType.Character, [], undefined, 3);
        singer.zone = ZoneType.Play;
        const song = card('song', CardType.Action, [], ['Song'], 3);
        const { player, turnManager } = harness(song, [singer]);

        const result = await executeSingSong(
            turnManager,
            player,
            song.instanceId,
            singer.instanceId
        );

        expect(result).toBe(true);
        expect(turnManager.abilitySystem.executeActionCard).toHaveBeenCalledWith(
            song,
            player,
            undefined,
            undefined
        );
        expect(turnManager.abilitySystem.emitEvent.mock.calls.map((call: any[]) => call[0])).toEqual([
            GameEvent.CARD_PLAYED,
            GameEvent.CARD_EXERTED,
            GameEvent.CARD_SINGS_SONG,
        ]);
    });

    it('turns a direct card target into one awaited CARD_CHOSEN event', async () => {
        const action = card('action', CardType.Action);
        const target = card('target', CardType.Character, [
            { id: 'targeted', trigger: 'on_targeted' },
        ]);
        target.ownerId = 'p2';
        target.zone = ZoneType.Play;
        const { player, turnManager } = harness(action, [], [target]);

        await executePlayCard(
            turnManager,
            player,
            action.instanceId,
            undefined,
            undefined,
            target.instanceId
        );

        expect(turnManager.abilitySystem.emitEvent.mock.calls.map((call: any[]) => call[0])).toEqual([
            GameEvent.CARD_PLAYED,
            GameEvent.CARD_CHOSEN,
        ]);
        expect(turnManager.abilitySystem.emitEvent.mock.calls[1][1]).toEqual({
            player,
            card: target,
            sourceCard: action,
        });
        expect(turnManager.resolveEffect).not.toHaveBeenCalled();
    });

    it('keeps manual play-trigger dispatch out of the play handler', () => {
        const source = fs.readFileSync(
            path.resolve(__dirname, '../../engine/game-actions/play-card-action.ts'),
            'utf8'
        );

        for (const trigger of ['on_play', 'on_play_song', 'on_character_played', 'on_play_other', 'on_targeted']) {
            expect(source, `${trigger} must resolve through an event, not a hand-written loop`)
                .not.toContain(`trigger === '${trigger}'`);
        }
    });
});
