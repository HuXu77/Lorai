import { describe, it, expect } from 'vitest';
import { Game } from './turn-history-game';
import { ActionType, CardInstance, ZoneType } from '../../../engine/models';
import { shiftOptions } from '../../../engine/turn-manager/card-play-helpers';

/** Playing a card for something other than its ink, and from somewhere other than the hand. */

const ITEM = 'Record Player';
const PLAIN = 'Triton - The Sea King';
const TOY = 'Bullseye - Loyal Horse';

const readyInk = (g: Game) => g.me.inkwell.filter((c: any) => c.ready).length;
const play = (g: Game, card: CardInstance, shiftOnto?: CardInstance) => g.h.turnManager.resolveAction({
    type: ActionType.PlayCard, playerId: g.active.id, cardId: card.instanceId, shiftTargetId: shiftOnto?.instanceId,
} as any);
const offered = (g: Game, card: CardInstance) => g.h.turnManager.getValidActions(g.me.id)
    .some(a => a.type === ActionType.PlayCard && a.cardId === card.instanceId);

describe('Alternative costs', () => {
    it('Belle - Apprentice Inventor: banish an item instead of paying', async () => {
        const g = await Game.start();
        g.h.setInk(g.me.id, 2);
        const belle = g.hand('Belle - Apprentice Inventor');
        expect(g.cost(belle)).toBe(3);
        expect(offered(g, belle)).toBe(false);
        expect(await play(g, belle)).toBe(false);

        const item = g.board(ITEM);
        expect(offered(g, belle)).toBe(true);
        expect(await play(g, belle)).toBe(true);
        expect(g.me.discard).toContain(item);
        expect(g.me.play).toContain(belle);
        expect(readyInk(g)).toBe(2);
    });

    it('may be declined: then the ink is paid, or the card stays in hand', async () => {
        const g = await Game.start();
        g.answer = () => [];
        const item = g.board(ITEM);
        g.h.setInk(g.me.id, 3);
        const [first, second] = [g.hand('Belle - Apprentice Inventor'), g.hand('Belle - Apprentice Inventor')];
        expect(await play(g, first)).toBe(true);
        expect(readyInk(g)).toBe(0);
        expect(await play(g, second)).toBe(false);
        expect(g.me.hand).toContain(second);
        expect(g.me.play).toContain(item);
    });

    it('Scrooge McDuck - Resourceful Miser: exert 4 ready items', async () => {
        const g = await Game.start();
        g.h.setInk(g.me.id, 0);
        const scrooge = g.hand('Scrooge McDuck - Resourceful Miser');
        const items = [1, 2, 3, 4].map(() => g.board(ITEM));
        items[0].ready = false;
        expect(await play(g, scrooge)).toBe(false);
        items[0].ready = true;
        expect(await play(g, scrooge)).toBe(true);
        expect(items.some(i => i.ready)).toBe(false);
    });

    it("Hand-in-the-Box - Sid's Toy: a Toy character card from the discard", async () => {
        const g = await Game.start();
        g.h.setInk(g.me.id, 0);
        const box = g.hand("Hand-in-the-Box - Sid's Toy");
        g.add(g.me, PLAIN, ZoneType.Discard);
        expect(await play(g, box)).toBe(false);
        const toy = g.add(g.me, TOY, ZoneType.Discard);
        expect(await play(g, box)).toBe(true);
        expect(g.me.deck[0]).toBe(toy);
    });

    it('Maleficent & Diablo: 5 character cards from the discard, to shift only', async () => {
        const g = await Game.start();
        g.h.setInk(g.me.id, 0);
        const card = g.hand('Maleficent & Diablo - Evil Incarnate');
        const onto = g.board('Maleficent - Uninvited');
        for (let i = 0; i < 4; i++) g.add(g.me, PLAIN, ZoneType.Discard);
        g.add(g.me, ITEM, ZoneType.Discard);
        expect(shiftOptions(g.h.turnManager, g.me, card)!.cost).toBe(5);
        expect(await play(g, card, onto)).toBe(false);
        g.add(g.me, PLAIN, ZoneType.Discard);
        expect(shiftOptions(g.h.turnManager, g.me, card)!.cost).toBe(0);
        expect(await play(g, card)).toBe(false);
        expect(await play(g, card, onto)).toBe(true);
        expect(g.me.discard.map((c: any) => c.fullName)).toEqual([ITEM]);
    });
});

describe('Anna - Soothing Sister', () => {
    it('has Shift 0 only in a turn in which a card left a discard', async () => {
        const g = await Game.start();
        g.h.setInk(g.me.id, 0);
        const anna = g.hand('Anna - Soothing Sister');
        const onto = g.board('Anna - Heir to Arendelle');
        expect(shiftOptions(g.h.turnManager, g.me, anna)).toBeNull();
        expect(await play(g, anna, onto)).toBe(false);

        const buried = g.add(g.opp, PLAIN, ZoneType.Discard);
        g.opp.moveCard(buried, ZoneType.Hand);
        expect(shiftOptions(g.h.turnManager, g.me, anna)).toMatchObject({ cost: 0, targets: [onto] });
        expect(await play(g, anna, onto)).toBe(true);
    });
});

describe('The Horned King - Merciless Master', () => {
    it('lets his player play characters from their discard while he is exerted; they enter exerted', async () => {
        const g = await Game.start();
        g.h.setInk(g.me.id, 7);
        const king = g.board('The Horned King - Merciless Master');
        const character = g.add(g.me, PLAIN, ZoneType.Discard);
        const item = g.add(g.me, ITEM, ZoneType.Discard);
        const theirs = g.add(g.opp, PLAIN, ZoneType.Discard);
        expect(offered(g, character)).toBe(false);
        expect(await play(g, character)).toBe(false);

        king.ready = false;
        expect(offered(g, character)).toBe(true);
        expect(await play(g, item)).toBe(false);
        expect(await play(g, theirs)).toBe(false);
        expect(await play(g, character)).toBe(true);
        expect(g.me.play).toContain(character);
        expect(character.ready).toBe(false);
        expect(readyInk(g)).toBe(0);
    });

    it('from the hand they enter ready, as usual', async () => {
        const g = await Game.start();
        g.board('The Horned King - Merciless Master', g.me, { exerted: true });
        expect((await g.play(PLAIN)).ready).toBe(true);
    });
});
