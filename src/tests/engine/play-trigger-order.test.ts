import { describe, expect, it, vi } from 'vitest';
import { Phase } from '../../engine/actions';
import { executePlayCard } from '../../engine/game-actions/play-card-action';
import { CardType, ZoneType } from '../../engine/models';

function card(id: string, type: CardType, parsedEffects: any[] = [], subtypes?: string[]) {
    return {
        instanceId: id,
        ownerId: 'p1',
        name: id,
        type,
        subtypes,
        cost: 0,
        zone: ZoneType.Hand,
        ready: true,
        damage: 0,
        parsedEffects,
        meta: {},
    } as any;
}

function harness(cardToPlay: any, board: any[]) {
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
    const order: string[] = [];
    const turnManager = {
        game: {
            state: {
                phase: Phase.Main,
                turnCount: 1,
                activeEffects: [],
                players: { p1: player },
            },
        },
        abilitySystem: {
            getModifiedCost: vi.fn(() => 0),
            registerCard: vi.fn(),
            executeActionCard: vi.fn(async () => undefined),
            emitEvent: vi.fn(async () => []),
        },
        logger: {
            debug: vi.fn(),
            error: vi.fn(),
            action: vi.fn(),
            effect: vi.fn(),
        },
        recalculateEffects: vi.fn(),
        resolveEffect: vi.fn(async (_player: any, effect: any) => {
            order.push(`${effect.id}:start`);
            await Promise.resolve();
            order.push(`${effect.id}:end`);
        }),
    } as any;

    return { player, turnManager, order };
}

describe('play trigger ordering', () => {
    it('awaits character-played and global play triggers in board/effect order', async () => {
        const watcher = card('watcher', CardType.Character, [
            { id: 'character-1', trigger: 'on_character_played' },
            { id: 'character-2', trigger: 'on_character_played' },
            { id: 'global-1', trigger: 'on_play_other' },
            { id: 'global-2', trigger: 'on_play_other' },
        ]);
        watcher.zone = ZoneType.Play;
        const playedCard = card('played', CardType.Character);
        const { player, turnManager, order } = harness(playedCard, [watcher]);

        await executePlayCard(turnManager, player, playedCard.instanceId);

        expect(order).toEqual([
            'character-1:start', 'character-1:end',
            'character-2:start', 'character-2:end',
            'global-1:start', 'global-1:end',
            'global-2:start', 'global-2:end',
        ]);
    });

    it('awaits song-play triggers in board/effect order', async () => {
        const watcher = card('watcher', CardType.Character, [
            { id: 'song-1', trigger: 'on_play_song' },
            { id: 'song-2', trigger: 'on_play_song' },
        ]);
        watcher.zone = ZoneType.Play;
        const song = card('song', CardType.Action, [], ['Song']);
        const { player, turnManager, order } = harness(song, [watcher]);

        await executePlayCard(turnManager, player, song.instanceId);

        expect(order).toEqual([
            'song-1:start', 'song-1:end',
            'song-2:start', 'song-2:end',
        ]);
    });
});
