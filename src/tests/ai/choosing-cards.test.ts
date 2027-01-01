import { beforeEach, describe, expect, it } from 'vitest';
import { HeuristicBot } from '../../ai/heuristic-bot';
import { Game } from '../engine/conditions/turn-history-game';
import * as t from '../engine/set-13/helpers';

/** Real cards played by the bot: harm goes to the opponent, help to itself. */
const { BIG, HUNNY, ITEM, PLACE, PLAIN, WEAK, Deck, Discard, Hand, Inkwell, Play, zones } = t;
let g: Game;
beforeEach(async () => {
    g = await Game.start();
    g.me.lore = 0;
    const bot = new HeuristicBot(g.h.turnManager);
    g.h.turnManager.registerChoiceHandler(g.me.id, async (request: any) => {
        g.asked.push(request);
        return bot.respondToChoiceRequest(request);
    });
});
const state = (card: any) => [card.zone, card.damage, card.ready];

describe('harm', () => {
    it.each(['Fire the Cannons!', 'Dragon Fire', 'Control Your Temper!', 'Befuddle'])('%s: not on its own, even if they are the biggest', async name => {
        const [mine, theirs] = [g.board(BIG), g.board(HUNNY, g.opp)];
        const before = [...state(mine), t.stat(g, mine, 'strength')];
        await g.play(name);
        expect([...state(mine), t.stat(g, mine, 'strength')]).toEqual(before);
        expect([...state(theirs), t.stat(g, theirs, 'strength')]).not.toEqual([Play, 0, true, 2]);
    });

    it('damage that banishes is better than damage that does not', async () => {
        const [big, small] = [g.board(BIG, g.opp), g.board(HUNNY, g.opp)];
        await g.play('Fire the Cannons!');
        expect(zones(big, small)).toEqual([Play, Discard]);
    });

    it('with nothing of the opponent in play, "may" is declined', async () => {
        const [hans, mine] = [g.board('Hans - Thirteenth in Line'), g.board(BIG)];
        await g.quest(hans);
        expect([hans.damage, mine.damage]).toEqual([0, 0]);
    });

    it('"up to 2": both, if the opponent has two; exerting, only ready ones', async () => {
        const [a, b, mine] = [g.board(BIG, g.opp), g.board(PLAIN, g.opp), g.board(BIG)];
        await g.play('Double Trouble');
        expect([a, b, mine].map(card => card.damage)).toEqual([1, 1, 0]);
        a.ready = false;
        await g.play('Elsa - Spirit of Winter');
        expect([b.ready, mine.ready]).toEqual([false, true]);
    });

    it('a price is paid with what is worth least', async () => {
        const [weak, good, theirs] = [g.board(WEAK), g.board(BIG), g.board(BIG, g.opp)];
        await g.play('Glimmer vs Glimmer');
        expect(zones(weak, good, theirs)).toEqual([Discard, Play, Discard]);
    });
});

describe('help', () => {
    it('¤ goes to its own, though the opponent has the biggest', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(BIG, g.opp)];
        await g.play("He's Got a Sword!");
        expect([t.stat(g, mine, 'strength'), t.stat(g, theirs, 'strength')]).toEqual([5, 6]);
    });

    it('healing goes to its own damaged character', async () => {
        const [whole, hurt, theirs] = [g.board(BIG), g.board(PLAIN, g.me, { damage: 3 }), g.board(BIG, g.opp, { damage: 5 })];
        await g.play('Hold Still');
        expect([whole.damage, hurt.damage, theirs.damage]).toEqual([0, 0, 5]);
    });

    it('readying goes to its own exerted character', async () => {
        const [ready, tired, theirs] = [g.board(BIG), g.board(PLAIN, g.me, { exerted: true }), g.board(BIG, g.opp, { exerted: true })];
        await g.play('LeFou - Instigator');
        expect([ready.ready, tired.ready, theirs.ready]).toEqual([true, true, false]);
    });

    it('healing nobody hurt: the opponent gets nothing', async () => {
        const theirs = g.board(BIG, g.opp, { damage: 5 });
        g.board(PLAIN);
        await g.play('Timon - Grub Rustler');
        expect(theirs.damage).toBe(5);
    });
});

describe('"any number" and "up to"', () => {
    it('Royal Tantrum: banishes cheap items for cards, keeps dear ones', async () => {
        const [a, b, dear] = [g.board(ITEM), g.board(ITEM), g.board('Sword of Truth')];
        await g.play('Royal Tantrum');
        expect([...zones(a, b, dear), g.me.hand.length]).toEqual([Discard, Discard, Play, 2]);
    });
    it('Geppetto - Skilled Craftsman: every item for lore', async () => {
        const [gep, a, b, c] = [g.board('Geppetto - Skilled Craftsman'), g.hand(ITEM), g.hand(ITEM), g.hand(PLAIN)];
        await g.quest(gep);
        expect(zones(a, b, c)).toEqual([Discard, Discard, Hand]);
    });
    it('Moana - Kakamora Leader: moves everybody', async () => {
        const [place, a, b] = [g.board(PLACE), g.board(PLAIN), g.board(WEAK)];
        await g.play('Moana - Kakamora Leader');
        expect([a, b].map(card => card.locationId)).toEqual([place.instanceId, place.instanceId]);
        expect(g.me.lore).toBeGreaterThanOrEqual(2);
    });
    it('All Is Found: 2 cards', async () => {
        const cards = [1, 2, 3].map(() => g.add(g.me, PLAIN, Discard));
        await g.play('All Is Found');
        expect(cards.filter(card => card.zone === Inkwell)).toHaveLength(2);
    });
    it('Desperate Plan: discards what it cannot pay for', async () => {
        g.h.setInk(g.me.id, 4);
        const [dear, cheap] = [g.hand('Be Prepared'), g.hand(HUNNY)];
        await g.play('Desperate Plan');
        expect(zones(dear, cheap)).toEqual([Discard, Hand]);
    });
    it('Aladdin & Genie - Mischievous Pals: puts back what it cannot pay for', async () => {
        g.h.setInk(g.me.id, 6);
        const [dear, cheap] = [g.hand(FAR), g.hand(HUNNY)];
        await g.play('Aladdin & Genie - Mischievous Pals');
        expect(zones(dear, cheap)).toEqual([Deck, Hand]);
    });
    it('Beyond the Horizon: itself with few cards, not an opponent with few', async () => {
        g.hand(PLAIN); g.hand(PLAIN, g.opp);
        await g.play('Beyond the Horizon');
        expect([g.me.hand.length, g.opp.hand.length]).toEqual([3, 1]);
    });
    it('Beyond the Horizon: an opponent with many, not itself with many', async () => {
        for (let i = 0; i < 5; i++) { g.hand(PLAIN); g.hand(PLAIN, g.opp); }
        await g.play('Beyond the Horizon');
        expect([g.me.hand.length, g.opp.hand.length]).toEqual([5, 3]);
    });
    it('You Have Forgotten Me, against it: discards what it cannot pay for, then what is worth least', async () => {
        g.h.setInk(g.me.id, 4);
        const [cheap, dear, good] = [g.hand(WEAK), g.hand(FAR), g.hand(PLAIN)];
        await g.pass();
        const drawn = g.me.hand.filter((card: any) => ![cheap, dear, good].includes(card));
        expect(drawn).toEqual([]);
        await g.play('You Have Forgotten Me');
        expect(zones(cheap, dear, good)).toEqual([Discard, Discard, Hand]);
    });
    it('The Leviathan - Guardian of Atlantis: the best under the limit', async () => {
        g.h.setInk(g.me.id, 30);
        const cards = [g.board(BIG, g.opp), g.board(PLAIN, g.opp), g.board(WEAK, g.opp), g.board('Li Shang - Valiant Leader', g.opp)]; // 6, 3, 1 and 9 ¤
        await g.play('Double Trouble'); await g.play('Dragon Fire', g.board(WEAK, g.opp));
        await g.play('The Leviathan - Guardian of Atlantis');
        expect(zones(...cards)).toEqual([Discard, Discard, Discard, Play]);
    });
});
const FAR = 'Mickey Mouse - Brave Little Tailor'; // cost 8
