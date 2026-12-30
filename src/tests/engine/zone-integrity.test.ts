/**
 * A card is in exactly one place, and that place belongs to its owner. One test per way the random
 * games (random-games.test.ts) used to duplicate or lose a card.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { TestHarness } from '../engine-test-utils';
import { ActionType, ZoneType } from '../../engine/models';
import { moveCardToZone, putCardsOnBottom, putCardsOnTop } from '../../engine/state';
import { putCardUnder } from '../../engine/effects/put-card-under';
import { Game } from './conditions/turn-history-game';

let harness: TestHarness;
let me: any;
let opponent: any;

beforeEach(async () => {
    harness = new TestHarness();
    await harness.initialize();
    me = harness.getPlayer(harness.p1Id);
    opponent = harness.getPlayer(harness.p2Id);
});

const add = (player: any, name: string, zone: ZoneType): any => player.addCardToZone({ ...harness.getCard(name)!, parsedEffects: undefined }, zone);
const ink = (amount: number) => { for (let i = 0; i < amount; i++) add(me, 'Stitch - New Dog', ZoneType.Inkwell); };
const play = (card: any, extra = {}) =>
    harness.turnManager.resolveAction({ type: ActionType.PlayCard, playerId: me.id, cardId: card.instanceId, ...extra } as any);

describe("a card goes to its owner's zones, whoever's effect moves it", () => {
    it.each([
        ['moveCardToZone', (card: any) => moveCardToZone(me, card, ZoneType.Discard), 'discard'],
        ['putCardsOnTop', (card: any) => putCardsOnTop(me, card), 'deck'],
        ['putCardsOnBottom', (card: any) => putCardsOnBottom(me, card), 'deck'],
    ])('%s', (_name, move, zone) => {
        const card = add(opponent, 'Stitch - New Dog', ZoneType.Play);
        move(card);
        expect(opponent.play).toEqual([]);
        expect(opponent[zone]).toEqual([card]);
        expect(me[zone]).toEqual([]);
    });

    it('Revive offers only your own discard', async () => {
        const theirs = add(opponent, 'Stitch - New Dog', ZoneType.Discard);
        const mine = add(me, 'Stitch - New Dog', ZoneType.Discard);
        const offered: string[] = [];
        harness.turnManager.registerChoiceHandler(me.id, async (choice: any) => {
            offered.push(...choice.options.map((option: any) => option.id));
            return { requestId: choice.id, playerId: me.id, selectedIds: [choice.options[0].id], timestamp: 0 };
        });
        ink(10);
        await play(add(me, 'Revive', ZoneType.Hand));
        expect(offered).not.toContain(theirs.instanceId);
        expect(me.play).toContain(mine);
        expect(opponent.discard).toEqual([theirs]);
    });
});

describe('a stack leaves play together', () => {
    const shiftElsa = async () => {
        const under = add(me, 'Elsa - Snow Queen', ZoneType.Play);
        const top = add(me, 'Elsa - Spirit of Winter', ZoneType.Hand);
        ink(15);
        expect(await play(top, { shiftTargetId: under.instanceId })).toBe(true);
        expect(me.play).toEqual([top]);
        return { under, top };
    };

    it('banishing a shifted character discards the character under it', async () => {
        const { under, top } = await shiftElsa();
        await harness.turnManager.banishCard(me, top);
        expect(me.play).toEqual([]);
        expect(me.discard).toEqual(expect.arrayContaining([top, under]));
        expect(me.discard).toHaveLength(2);
        expect(under.zone).toBe(ZoneType.Discard);
    });

    it('Let It Go exerts every card of the stack in the inkwell', async () => {
        const { under, top } = await shiftElsa();
        await play(add(me, 'Let It Go', ZoneType.Hand), { targetId: top.instanceId });
        expect(me.play).toEqual([]);
        expect(me.inkwell).toEqual(expect.arrayContaining([top, under]));
        expect([top.ready, under.ready]).toEqual([false, false]);
    });

    it('a character taken from under a shifted one is no longer under it', async () => {
        const { under, top } = await shiftElsa();
        moveCardToZone(me, under, ZoneType.Hand);
        expect(top.meta.shiftedUnder).toBeUndefined();
        await harness.turnManager.banishCard(me, top);
        expect(me.hand).toEqual([under]);
        expect(me.discard).toEqual([top]);
    });

    it('cards put under a character go with it, and are not under it when it is played again', async () => {
        const host = add(me, 'Stitch - New Dog', ZoneType.Play);
        const under = add(me, 'Stitch - New Dog', ZoneType.Deck);
        await putCardUnder(harness.turnManager, host, under);
        expect(me.deck).toEqual([]);
        moveCardToZone(me, host, ZoneType.Hand);
        expect(me.hand).toEqual([host, under]);
        moveCardToZone(me, host, ZoneType.Play);
        expect(host.meta.cardsUnder ?? host.cardsUnder ?? []).toEqual([]);
    });
});

it('a card put under a character that has left play stays where it was', async () => {
    const host = add(me, 'Stitch - New Dog', ZoneType.Discard);
    const top = add(me, 'Stitch - New Dog', ZoneType.Deck);
    await putCardUnder(harness.turnManager, host, top);
    expect(me.deck).toEqual([top]);
    expect(top.zone).toBe(ZoneType.Deck);
    expect(host.meta.cardsUnder).toEqual([]);
});

describe('cards looked at stay in the deck until they are placed', () => {
    it("Hen Wen's Visions keeps all four cards", async () => {
        const deck = Array.from({ length: 6 }, () => add(me, 'Stitch - New Dog', ZoneType.Deck));
        let inDeckWhileChoosing = 0;
        harness.turnManager.registerChoiceHandler(me.id, async (choice: any) => {
            inDeckWhileChoosing = me.deck.length;
            return { requestId: choice.id, playerId: me.id, selectedIds: [deck[3].instanceId], timestamp: 0 };
        });
        ink(10);
        await play(add(me, "Hen Wen's Visions", ZoneType.Hand));
        expect(inDeckWhileChoosing).toBe(6);
        expect(me.deck).toHaveLength(6);
        expect(me.deck[5]).toBe(deck[3]);
        expect(me.deck.slice(3, 5)).toEqual([deck[0], deck[1]]);
    });
});

it('Kevin - Flightless Bird goes to the top of the deck when he quests, not the bottom', async () => {
    const game = await Game.start();
    const kevin = game.board('Kevin - Flightless Bird');
    await game.quest(kevin);
    expect(game.me.deck.indexOf(kevin)).toBe(20); // the end of the array is the top
    expect(game.me.play).not.toContain(kevin);
});
