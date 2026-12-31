import * as fs from 'fs';
import * as path from 'path';
import { describe, expect, it, vi } from 'vitest';
import { Phase } from '../../engine/actions';
import { executePlayCard } from '../../engine/game-actions/play-card-action';
import { CardType, ZoneType } from '../../engine/models';
import { canPlayCard } from '../../engine/turn-manager/card-play-helpers';

function makeCard(id: string, type: CardType, cost = 0, parsedEffects: any[] = [], subtypes?: string[]) {
    return {
        instanceId: id,
        ownerId: 'p1',
        name: id,
        type,
        cost,
        zone: ZoneType.Hand,
        ready: true,
        damage: 0,
        parsedEffects,
        subtypes,
        meta: {},
    } as any;
}

function makeInk(count: number) {
    return Array.from({ length: count }, (_, index) => ({
        instanceId: `ink-${index}`,
        ready: true,
        zone: ZoneType.Inkwell,
    }));
}

function harness(card: any, options?: { play?: any[]; ink?: number; activeEffects?: any[] }) {
    const player = {
        id: 'p1',
        name: 'Player 1',
        hand: [card],
        play: options?.play || [],
        deck: [],
        discard: [],
        inkwell: makeInk(options?.ink || 0),
        restrictions: [],
        costReductions: [],
    } as any;
    const turnManager = {
        game: {
            state: {
                phase: Phase.Main,
                turnCount: 1,
                activeEffects: options?.activeEffects || [],
                players: { p1: player },
            },
        },
        abilitySystem: {
            getModifiedCost: vi.fn((candidate: any) => candidate.cost),
            playFromDiscard: vi.fn(),
            ownStaticEffects: vi.fn(() => []),
            getModifiedShiftCost: vi.fn((_card: any, _player: any, cost: number) => cost),
            registerCard: vi.fn(),
            unregisterCard: vi.fn(),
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
    } as any;

    return { player, turnManager };
}

describe('canPlayCard', () => {
    it('is a pure normal-play affordability predicate', () => {
        const card = makeCard('card', CardType.Character, 3);
        const player = {
            id: 'p1',
            hand: [card],
            inkwell: makeInk(2),
            restrictions: [],
        } as any;
        const before = JSON.stringify(player);

        expect(canPlayCard(player, card, {
            mode: 'normal',
            phase: Phase.Main,
            effectiveCost: 3,
        })).toEqual({
            valid: false,
            reason: 'Not enough ink (need 3, have 2)',
        });
        expect(JSON.stringify(player)).toBe(before);
    });

    it('validates phase and hand membership before mode-specific rules', () => {
        const card = makeCard('card', CardType.Character);
        const player = { id: 'p1', hand: [card], inkwell: [], restrictions: [] } as any;

        expect(canPlayCard(player, card, {
            mode: 'normal',
            phase: Phase.End,
            effectiveCost: 0,
        })).toEqual({
            valid: false,
            reason: 'Cards can only be played during Main Phase. Current: End',
        });
        expect(canPlayCard({ ...player, hand: [] }, card, {
            mode: 'normal',
            phase: Phase.Main,
            effectiveCost: 0,
        })).toEqual({ valid: false, reason: 'Card not found in hand' });
    });

    it('applies action restrictions without changing the restriction or player', () => {
        const card = makeCard('action', CardType.Action);
        const restriction = {
            restrictionType: 'cant_play_actions',
            target: 'opponent',
            sourcePlayerId: 'p2',
        };
        const player = { id: 'p1', hand: [card], inkwell: [], restrictions: [] } as any;
        const before = JSON.stringify({ player, restriction });

        expect(canPlayCard(player, card, {
            mode: 'normal',
            phase: Phase.Main,
            activeEffects: [restriction],
            effectiveCost: 0,
        })).toEqual({ valid: false, reason: 'Cannot play actions due to restriction' });
        expect(JSON.stringify({ player, restriction })).toBe(before);
    });

    it('validates Shift target, keyword, and cost as one verdict', () => {
        const shiftCard = makeCard('Stitch', CardType.Character, 6, [
            { action: 'keyword_shift', amount: 4 },
        ]);
        const target = makeCard('Stitch', CardType.Character);
        target.zone = ZoneType.Play;
        const player = {
            id: 'p1',
            hand: [shiftCard],
            play: [target],
            inkwell: makeInk(3),
            restrictions: [],
        } as any;

        expect(canPlayCard(player, shiftCard, {
            mode: 'shift',
            phase: Phase.Main,
            shiftTarget: target,
            shiftEffect: shiftCard.parsedEffects[0],
            effectiveCost: 4,
        })).toEqual({
            valid: false,
            reason: 'Not enough ink (need 4, have 3)',
        });
    });

    it('validates every singer and their combined value', () => {
        const song = makeCard('song', CardType.Action, 5, [], ['Song']);
        const singer = makeCard('singer', CardType.Character, 3);
        singer.zone = ZoneType.Play;
        const player = {
            id: 'p1',
            hand: [song],
            play: [singer],
            inkwell: [],
            restrictions: [],
        } as any;

        expect(canPlayCard(player, song, {
            mode: 'sing',
            phase: Phase.Main,
            singers: [{ id: singer.instanceId, card: singer, singingValue: 3 }],
            requiredSingingValue: 5,
        })).toEqual({
            valid: false,
            reason: 'Not enough singing value. Need 5, have 3',
        });
    });
});

describe('play preflight mutation boundary', () => {
    it('does not consume a one-use reduction when the reduced card is still unaffordable', async () => {
        const card = makeCard('expensive', CardType.Character, 5);
        const { player, turnManager } = harness(card, { ink: 3 });
        const reduction = { amount: 1, filter: 'character', duration: 'one_use', sourceId: 'lantern' };
        player.costReductions = [reduction];
        turnManager.abilitySystem.getModifiedCost.mockReturnValue(4);

        const played = await executePlayCard(turnManager, player, card.instanceId);

        expect(played).toBe(false);
        expect(player.costReductions).toEqual([reduction]);
        expect(player.inkwell.every((ink: any) => ink.ready)).toBe(true);
        expect(player.hand).toEqual([card]);
        expect(player.play).toEqual([]);
        expect(turnManager.abilitySystem.registerCard).not.toHaveBeenCalled();
        expect(turnManager.abilitySystem.emitEvent).not.toHaveBeenCalled();
    });

    it('does not mutate hand, ink, board, or registrations when Shift preflight fails', async () => {
        const shiftCard = makeCard('Stitch', CardType.Character, 6, [
            { action: 'keyword_shift', amount: 4 },
        ]);
        const target = makeCard('Stitch', CardType.Character);
        target.zone = ZoneType.Play;
        const { player, turnManager } = harness(shiftCard, { play: [target], ink: 3 });

        const played = await executePlayCard(
            turnManager,
            player,
            shiftCard.instanceId,
            undefined,
            target.instanceId
        );

        expect(played).toBe(false);
        expect(player.hand).toEqual([shiftCard]);
        expect(player.play).toEqual([target]);
        expect(player.inkwell.every((ink: any) => ink.ready)).toBe(true);
        expect(turnManager.abilitySystem.unregisterCard).not.toHaveBeenCalled();
        expect(turnManager.abilitySystem.registerCard).not.toHaveBeenCalled();
        expect(turnManager.abilitySystem.emitEvent).not.toHaveBeenCalled();
    });

    it('does not exert a singer or move a Song when singing preflight fails', async () => {
        const song = makeCard('song', CardType.Action, 5, [], ['Song']);
        const singer = makeCard('singer', CardType.Character, 3);
        singer.zone = ZoneType.Play;
        const { player, turnManager } = harness(song, { play: [singer] });

        const played = await executePlayCard(
            turnManager,
            player,
            song.instanceId,
            singer.instanceId
        );

        expect(played).toBe(false);
        expect(singer.ready).toBe(true);
        expect(player.hand).toEqual([song]);
        expect(player.discard).toEqual([]);
        expect(turnManager.abilitySystem.executeActionCard).not.toHaveBeenCalled();
        expect(turnManager.abilitySystem.emitEvent).not.toHaveBeenCalled();
    });

    it('keeps all play mutations below the single preflight verdict', () => {
        const source = fs.readFileSync(
            path.resolve(__dirname, '../../engine/game-actions/play-card-action.ts'),
            'utf8'
        );
        const verdict = source.indexOf('const validation = canPlayCard');

        expect(verdict).toBeGreaterThan(-1);
        expect(source.match(/canPlayCard\(/g)).toHaveLength(1);
        for (const mutation of [
            'spendCostReductions(player',
            'askDrops(',
            'payWith(',
            'recordDropsToPlay(',
            's.ready = false',
            'moveCardToZone(',
            'abilitySystem.unregisterCard(',
            'abilitySystem.registerCard(',
        ]) {
            expect(source.indexOf(mutation), `${mutation} must occur after preflight`).toBeGreaterThan(verdict);
        }
    });

    it('keeps raw console output out of the card-play hot path', () => {
        const source = fs.readFileSync(
            path.resolve(__dirname, '../../engine/game-actions/play-card-action.ts'),
            'utf8'
        );

        expect(source).not.toMatch(/console\.(?:log|error|warn|debug)\s*\(/);
        expect(source).not.toMatch(/PlayCard(?:-Sing)?-DEBUG|DEBUG-ENGINE/);
    });
});
