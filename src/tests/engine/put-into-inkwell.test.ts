import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/** "Whenever a card is put into your inkwell": by inking or by an effect (Comprehensive Rules 4.2.3). */

let g: Game;
beforeEach(async () => { g = await Game.start(); });
const TALA = 'Gramma Tala - Spirit of the Ocean'; // "Whenever a card is put into your inkwell, gain 1 lore."
const ink = (card: CardInstance) =>
    g.h.turnManager.resolveAction({ type: ActionType.InkCard, playerId: g.active.id, cardId: card.instanceId });

describe('a card that is put into your inkwell', () => {
    it('counts once when you ink it, and only for you', async () => {
        g.board(TALA);
        g.board(TALA, g.opp);
        expect(await ink(g.hand(VANILLA))).toBe(true);
        expect([g.me.lore, g.opp.lore]).toEqual([1, 0]);
    });

    it('counts when an effect puts it there: from the deck, the hand and play', async () => {
        g.board(TALA);
        await g.play('Mickey Mouse - Detective');
        expect(g.me.lore).toBe(1);
        const pooh = g.board('Winnie the Pooh - Having a Think');
        g.hand(VANILLA);
        const lore = g.me.lore + pooh.lore!;
        await g.quest(pooh);
        expect(g.me.lore).toBe(lore + 1);
        await g.play('Pleakley - Scientific Expert', g.board(VANILLA));
        expect(g.me.lore).toBe(lore + 2);
    });

    it('counts for the player whose inkwell it is, whoever did it', async () => {
        g.board(TALA);
        g.board(TALA, g.opp);
        const target = g.board(VANILLA, g.opp);
        await g.play('Hades - Infernal Schemer', target);
        expect([target.zone, g.me.lore, g.opp.lore]).toEqual([ZoneType.Inkwell, 0, 1]);
    });

    it('does not use up the one card a turn you may ink', async () => {
        await g.play('Mickey Mouse - Detective');
        expect(await ink(g.hand(VANILLA))).toBe(true);
        expect(await ink(g.hand(VANILLA))).toBe(false);
    });

    it('Capsize puts three there, and the second one draws a card for Chicha', async () => {
        g.h.setInk(g.me.id, 3);
        g.board(TALA);
        g.board('Chicha - Dedicated Mother');
        const hand = g.me.hand.length;
        await g.play('Capsize');
        expect(g.me.inkwell).toHaveLength(6);
        expect(g.me.lore).toBe(3);
        expect(g.me.hand).toHaveLength(hand + 1);
    });

    it('counts the card under a shifted character too', async () => {
        g.board(TALA);
        const stitch = g.board('Stitch - New Dog');
        const rockStar = g.hand('Stitch - Rock Star');
        expect(await g.h.turnManager.resolveAction({
            type: ActionType.PlayCard, playerId: g.me.id, cardId: rockStar.instanceId, shiftTargetId: stitch.instanceId,
        })).toBe(true);
        await g.play('Pleakley - Scientific Expert', rockStar);
        expect(stitch.zone).toBe(ZoneType.Inkwell);
        expect(g.me.lore).toBe(2);
    });

    it('is what Ratigan asks about at the end of the turn', async () => {
        const ratigan = g.board('Ratigan - Greedy Genius');
        await g.play('Mickey Mouse - Detective');
        await g.pass();
        expect(ratigan.zone).toBe(ZoneType.Play);
        await g.pass();
        await g.pass();
        expect(ratigan.zone).toBe(ZoneType.Discard);
    });
});
