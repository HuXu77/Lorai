import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from '../conditions/turn-history-game';
import * as t from './helpers';

/** Characters of set 13 with "When you play this character, …", played. */
const { BIG, FLOODBORN, HUNNY, ITEM, PLACE, PLAIN, WEAK, Deck, Discard, Hand, Play, decline, offered, pick, stat, zones } = t;

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 3; });

it.each(['Miriam Mendelsohn - Ticket Holder', 'Jasmine - Vine Expert'])('%s: each player draws a card', async name => {
    const before = [g.me.deck.length, g.opp.deck.length];
    await g.play(name);
    expect([g.me.hand.length, g.opp.hand.length]).toEqual([1, 1]);
    expect([g.me.deck.length, g.opp.deck.length]).toEqual(before.map(n => n - 1));
});

describe('Gaston - Superior Archer', () => {
    it('may banish a character with 5 ¤ or more, not a weaker one', async () => {
        const [big, mine, weak] = [g.board(BIG, g.opp), g.board(FLOODBORN), g.board(PLAIN, g.opp)];
        pick(g, big);
        await g.play('Gaston - Superior Archer');
        expect(zones(big, mine, weak)).toEqual([Discard, Play, Play]);
        expect(offered(g.asked[0]).sort()).toEqual([big.instanceId, mine.instanceId].sort());
    });

    it('declined', async () => {
        const big = g.board(BIG, g.opp);
        decline(g);
        await g.play('Gaston - Superior Archer');
        expect(big.zone).toBe(Play);
    });
});

describe('you may pay', () => {
    it('Mike Wazowski - Well-Rounded Entertainer: 2 ⬡ for +1 ◊ this turn', async () => {
        const target = g.board(PLAIN);
        pick(g, target);
        await g.play('Mike Wazowski - Well-Rounded Entertainer');
        expect([stat(g, target, 'lore'), readyInk()]).toEqual([3, 27]);
        await g.pass();
        expect(stat(g, target, 'lore')).toBe(2);
    });

    it('Aladdin - Doing His Part: 1 ⬡ to banish an item', async () => {
        const [item, place] = [g.board(ITEM, g.opp), g.board(PLACE, g.opp)];
        pick(g, item);
        await g.play('Aladdin - Doing His Part');
        expect([...zones(item, place), readyInk()]).toEqual([Discard, Play, 27]);
    });

    it.each([['Mike Wazowski - Well-Rounded Entertainer', 29], ['Aladdin - Doing His Part', 28]])('%s, declined', async (name, ink) => {
        const [target, item] = [g.board(PLAIN), g.board(ITEM, g.opp)];
        decline(g);
        await g.play(name);
        expect([stat(g, target, 'lore'), item.zone, readyInk()]).toEqual([2, Play, ink]);
    });

    const readyInk = () => g.me.inkwell.filter((card: any) => card.ready).length;
});

describe('Lumpy - Hunny Druid', () => {
    it.each([[3, 2], [1, 1]])('moves up to 2 damage: of %i, %i', async (damage, moved) => {
        const [mine, theirs] = [g.board(PLAIN, g.me, { damage }), g.board(BIG, g.opp)];
        pick(g, mine, theirs);
        await g.play('Lumpy - Hunny Druid');
        expect([mine.damage, theirs.damage]).toEqual([damage - moved, moved]);
    });

    it('declined', async () => {
        const [mine, theirs] = [g.board(PLAIN, g.me, { damage: 3 }), g.board(BIG, g.opp)];
        decline(g);
        await g.play('Lumpy - Hunny Druid');
        expect([mine.damage, theirs.damage]).toEqual([3, 0]);
    });
});

it('Peter Pan - Playful Prankster: the chosen character skips one ready step', async () => {
    const [chosen, other] = [g.board(PLAIN, g.opp, { exerted: true }), g.board(PLAIN, g.opp, { exerted: true })];
    const mine = g.board(PLAIN);
    pick(g, chosen);
    await g.play('Peter Pan - Playful Prankster');
    expect(offered(g.asked[0])).not.toContain(mine.instanceId);
    await g.pass();
    expect([chosen.ready, other.ready]).toEqual([false, true]);
    await g.pass();
    await g.pass();
    expect(chosen.ready).toBe(true);
});

describe('Christopher Robin - Hunny Sage', () => {
    it('may search the deck for a Hunny card, and then shuffles', async () => {
        const [hunny] = t.deckTop(g, g.me, HUNNY);
        const order = g.me.deck.map((card: any) => card.instanceId);
        pick(g, hunny);
        await g.play('Christopher Robin - Hunny Sage');
        expect(hunny.zone).toBe(Hand);
        const after = g.me.deck.map((card: any) => card.instanceId);
        expect(after).toHaveLength(20);
        expect(after).not.toEqual(order.filter((id: string) => id !== hunny.instanceId));
        const search = g.asked.find(choice => offered(choice).includes(hunny.instanceId));
        expect(offered(search)).toEqual([hunny.instanceId]);
    });

    it('declined', async () => {
        const [hunny] = t.deckTop(g, g.me, HUNNY);
        decline(g);
        await g.play('Christopher Robin - Hunny Sage');
        expect([hunny.zone, t.top(g.me)]).toEqual([Deck, hunny]);
    });
});

describe('Carl Fredricksen - Loving Husband', () => {
    const ELLIE = 'Ellie Fredricksen - Adventure Partner'; // cost 3

    it('2 ⬡ less for the next Ellie this turn, once, and for nobody else', async () => {
        const [ellie, other] = [g.hand(ELLIE), g.hand(PLAIN)];
        await g.play('Carl Fredricksen - Loving Husband');
        expect([g.cost(ellie), g.cost(other)]).toEqual([1, 4]);
        await g.play(PLAIN);
        expect(g.cost(ellie)).toBe(1);
        await g.play(ELLIE);
        expect(g.cost(ellie)).toBe(3);
    });

    it('not next turn', async () => {
        const ellie = g.hand(ELLIE);
        await g.play('Carl Fredricksen - Loving Husband');
        await g.pass();
        await g.pass();
        expect(g.cost(ellie)).toBe(3);
    });
});

it('Yzma - Choosy Customer: the opponent loses 1 lore', async () => {
    g.me.lore = 2;
    await g.play('Yzma - Choosy Customer');
    expect([g.me.lore, g.opp.lore]).toEqual([2, 2]);
});

it('Rabbit - Hunny Paladin: +1 ◊ this turn for a Hunny character', async () => {
    const [hunny, other] = [g.board(HUNNY), g.board(PLAIN)];
    pick(g, hunny);
    const rabbit = await g.play('Rabbit - Hunny Paladin');
    expect([stat(g, hunny, 'lore'), stat(g, rabbit, 'lore'), stat(g, other, 'lore')]).toEqual([2, 1, 2]);
    expect(g.asked.some(choice => offered(choice).includes(other.instanceId))).toBe(false);
    await g.pass();
    expect(stat(g, hunny, 'lore')).toBe(1);
});

describe('Darkwing Duck - Shadowy Superhero', () => {
    it.each([[pick, 1], [decline, 0]])('may deal 1 damage', async (answer, damage) => {
        const target = g.board(WEAK, g.opp);
        answer(g, target);
        await g.play('Darkwing Duck - Shadowy Superhero');
        expect(target.damage).toBe(damage);
    });
});

describe('Sulley - The New Boss', () => {
    it('may return a character card from the discard', async () => {
        const [character, item] = [g.add(g.me, PLAIN, Discard), g.add(g.me, ITEM, Discard)];
        decline(g);
        await g.play('Sulley - The New Boss');
        expect(zones(character, item)).toEqual([Discard, Discard]);
        pick(g, character, item);
        await g.play('Sulley - The New Boss');
        expect(zones(character, item)).toEqual([Hand, Discard]);
    });
});

it('Morph - Little Imitator: any character can be shifted on top of him', async () => {
    const [morph, other] = [g.board('Morph - Little Imitator'), g.board(PLAIN)];
    await expect(g.play(FLOODBORN, undefined, { shiftOnto: other })).rejects.toThrow();
    const shifted = await g.play(FLOODBORN, undefined, { shiftOnto: morph });
    expect(g.me.play.includes(morph)).toBe(false);
    expect([shifted.zone, g.me.inkwell.filter((card: any) => !card.ready).length]).toEqual([Play, 4]);
});

it('Randall Boggs - Scary Smart: a character of yours goes into the inkwell, exerted', async () => {
    const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
    pick(g, theirs, mine);
    const randall = await g.play('Randall Boggs - Scary Smart');
    expect([...zones(mine, theirs, randall), mine.ready]).toEqual([t.Inkwell, Play, Play, false]);
    expect(offered(g.asked[0])).not.toContain(theirs.instanceId);
});
