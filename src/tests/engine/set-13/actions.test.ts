import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';
import * as t from './helpers';

/** The actions and songs of set 13, played. */
const { BIG, EVASIVE, FLOODBORN, ITEM, PLACE, PLAIN, WEAK, Discard, Hand, Inkwell, Play, canChallenge, decline, deckTop, keywords, offered, pick, stat, zones } = t;

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });

/** Who can be chosen for the last question. */
const choosable = (...cards: any[]) => cards.map(card => offered(g.asked[g.asked.length - 1]).includes(card.instanceId));

describe('drawing', () => {
    it("If I Didn't Have You: both players draw 2 cards", async () => {
        await g.play("If I Didn't Have You");
        expect([g.me.hand.length, g.opp.hand.length]).toEqual([2, 2]);
    });

    it("If I Didn't Have You, sung by a character with cost 3 or more", async () => {
        await expect(g.play("If I Didn't Have You", undefined, { singer: g.board(WEAK) })).rejects.toThrow();
        g.me.hand = [];
        const singer = g.board(PLAIN);
        await g.play("If I Didn't Have You", undefined, { singer });
        expect([singer.ready, g.me.hand.length, g.opp.hand.length]).toEqual([false, 2, 2]);
    });

    it.each(['me', 'opp'] as const)('With a Few Good Friends: %s draws one for each ink type of your characters', async who => {
        g.board(PLAIN); // Sapphire
        g.board(PLAIN);
        g.board(WEAK); // Amethyst
        g.board(BIG, g.opp); // Emerald, not yours
        g.board(PLACE); // not a character
        g.answer = choice => [choice.options.find((o: any) => o.id === g[who].id)?.id ?? choice.options[0].id];
        await g.play('With a Few Good Friends');
        expect([g.me.hand.length, g.opp.hand.length]).toEqual(who === 'me' ? [2, 0] : [0, 2]);
    });
});

describe('the top 4 cards', () => {
    it.each([
        ['Besties, Assemble!', PLAIN, [PLAIN, WEAK]],
        ['Focused Search', 'Kevin - Flightless Bird', ['Kevin - Flightless Bird', ITEM]],
        ['Focused Search', ITEM, ['Kevin - Flightless Bird', ITEM]],
    ])('%s: %s into the hand, the rest to the bottom', async (name, wanted, allowed) => {
        const cards = deckTop(g, g.me, t.SONG, name === 'Focused Search' ? PLAIN : ITEM, ...allowed);
        const card = cards.find(c => c.fullName === wanted)!;
        const next = g.me.deck[g.me.deck.length - 5];
        pick(g, card);
        await g.play(name);
        expect(offered(g.asked[0]).sort()).toEqual(cards.slice(2).map(c => c.instanceId).sort());
        expect(g.me.hand).toEqual([card]);
        expect(g.me.deck.slice(0, 3).map((c: any) => c.instanceId).sort()).toEqual(cards.filter(c => c !== card).map(c => c.instanceId).sort());
        expect(t.top(g.me)).toBe(next);
    });

    it.each(['Besties, Assemble!', 'Focused Search'])('%s: nothing taken', async name => {
        const cards = deckTop(g, g.me, 'Kevin - Flightless Bird', ITEM, PLAIN, PLAIN);
        decline(g);
        await g.play(name);
        expect(g.me.hand).toEqual([]);
        expect(g.me.deck.slice(0, 4).map((c: any) => c.instanceId).sort()).toEqual(cards.map(c => c.instanceId).sort());
    });
});

describe('Nobody Like U', () => {
    it('plays a character with cost 4 or less for free', async () => {
        const [cheap, dear, item] = [g.hand(PLAIN), g.hand(BIG), g.hand(ITEM)];
        pick(g, dear, item, cheap);
        await g.play('Nobody Like U');
        expect(zones(cheap, dear, item)).toEqual([Play, Hand, Hand]);
        expect(g.me.inkwell.filter((card: any) => !card.ready)).toHaveLength(5);
    });
});

describe('changes to a character', () => {
    it.each([['Rahr!', 3], ['Startle', -3]])('%s: %i ¤ this turn', async (name, change) => {
        const [target, other] = [g.board(BIG, g.opp), g.board(BIG)];
        await g.play(name, target);
        expect([stat(g, target, 'strength'), stat(g, other, 'strength')]).toEqual([6 + change, 6]);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(6);
    });

    it("You've Got Some Punch: Rush and Challenger +2 this turn", async () => {
        const target = g.board(BIG, g.opp, { exerted: true });
        const [fresh, other] = [await g.play(PLAIN), await g.play(PLAIN)];
        await g.play("You've Got Some Punch", fresh);
        expect(await canChallenge(g, other, target)).toBe(false);
        await g.challenge(fresh, target);
        expect(target.damage).toBe(3 + 2);
        await g.pass();
        expect(keywords(g, fresh)).toEqual([]);
    });

    it("It's Gonna Be Great!: ready, but no quest this turn", async () => {
        const mine = g.board(PLAIN, g.me, { exerted: true });
        await g.play("It's Gonna Be Great!", mine);
        expect(mine.ready).toBe(true);
        await expect(g.quest(mine)).rejects.toThrow();
        expect(await canChallenge(g, mine, g.board(WEAK, g.opp, { exerted: true }))).toBe(true);
    });

    it('Petrify exerts an opposing character', async () => {
        const [theirs, mine] = [g.board(PLAIN, g.opp), g.board(PLAIN)];
        pick(g, mine, theirs);
        await g.play('Petrify');
        expect([theirs.ready, mine.ready]).toEqual([false, true]);
        expect(choosable(theirs, mine)).toEqual([true, false]);
    });

    it('Protective Aura: Evasive for your Floodborn characters until your next turn', async () => {
        const [mine, plain, theirs] = [g.board(FLOODBORN, g.me, { exerted: true }), g.board(PLAIN), g.board(FLOODBORN, g.opp)];
        await g.play('Protective Aura');
        const evasive = () => [mine, plain, theirs].map(card => keywords(g, card).includes('evasive'));
        expect(evasive()).toEqual([true, false, false]);
        await g.pass();
        expect(evasive()).toEqual([true, false, false]);
        expect(await canChallenge(g, theirs, mine)).toBe(false);
        expect(await canChallenge(g, g.board(EVASIVE, g.opp), mine)).toBe(true);
        await g.pass();
        expect(evasive()).toEqual([false, false, false]);
    });
});

describe('Red Moon Ritual', () => {
    it('banishes any character, sung together by 7', async () => {
        const [a, b, target] = [g.board(PLAIN), g.board(BIG), g.board(FLOODBORN, g.opp)];
        const sing = (...singers: any[]) => g.h.turnManager.resolveAction({
            type: ActionType.PlayCard, playerId: g.me.id, cardId: g.hand('Red Moon Ritual').instanceId, singerIds: singers.map(c => c.instanceId),
        } as any);
        pick(g, target);
        expect(await sing(b)).toBe(false);
        expect(await sing(a, b)).toBe(true);
        expect([target.zone, a.ready, b.ready]).toEqual([Discard, false, false]);
    });
});

describe('To Wither a Flower', () => {
    it('2 damage to each opposing damaged character', async () => {
        const [hurt, whole, mine] = [g.board(BIG, g.opp, { damage: 1 }), g.board(BIG, g.opp), g.board(BIG, g.me, { damage: 1 })];
        await g.play('To Wither a Flower');
        expect([hurt.damage, whole.damage, mine.damage]).toEqual([3, 0, 1]);
        expect(g.asked).toEqual([]);
    });
});

describe('back to the hand', () => {
    it.each([[PLAIN, 'me'], [ITEM, 'opp'], [PLAIN, 'opp']] as const)('Put That Thing Back: %s of %s', async (name, who) => {
        const target = g.board(name, g[who]), place = g.board(PLACE, g.opp);
        pick(g, place, target);
        await g.play('Put That Thing Back');
        expect(zones(target, place)).toEqual([Hand, Play]);
        expect(g[who].hand).toContain(target);
        expect(choosable(target, place)).toEqual([true, false]);
    });

    it('Narrow Escape: up to 2 characters, items or locations with cost 2 or less', async () => {
        const [item, place, weak, dear] = [g.board(ITEM, g.opp), g.board(PLACE), g.board(WEAK, g.opp), g.board(PLAIN, g.opp)];
        pick(g, dear, item, place, weak);
        await g.play('Narrow Escape');
        expect(zones(item, place, weak, dear)).toEqual([Hand, Hand, Play, Play]);
        expect([g.opp.hand, g.me.hand]).toEqual([[item], [place]]);
        decline(g);
        await g.play('Narrow Escape');
        expect(weak.zone).toBe(Play);
        pick(g, weak);
        await g.play('Narrow Escape');
        expect(weak.zone).toBe(Hand);
    });
});

it.each([[3, 2, 2], [2, 2, 0], [1, 2, 0]])('Scout Ahead with %i lore against your %i: gain %i', async (theirs, mine, gained) => {
    [g.me.lore, g.opp.lore] = [mine, theirs];
    await g.play('Scout Ahead');
    expect([g.me.lore, g.opp.lore]).toEqual([mine + gained, theirs]);
});

describe('into the inkwell', () => {
    it('Power Surge: the top 2 cards of each deck, exerted', async () => {
        const cards = [g.me, g.opp].flatMap(player => deckTop(g, player, PLAIN, WEAK));
        const ink = [g.me.inkwell.length, g.opp.inkwell.length];
        await g.play('Power Surge');
        expect(cards.map(card => [card.zone, card.ready])).toEqual(cards.map(() => [Inkwell, false]));
        expect([g.me.inkwell.length, g.opp.inkwell.length]).toEqual(ink.map(n => n + 2));
    });

    it.each([ITEM, PLACE])("We've Got a Lot to Do!: %s, into its player's inkwell", async name => {
        const [target, character] = [g.board(name, g.opp), g.board(PLAIN, g.opp)];
        pick(g, character, target);
        await g.play("We've Got a Lot to Do!");
        expect([...zones(target, character), target.ready]).toEqual([Inkwell, Play, false]);
        expect(g.opp.inkwell).toContain(target);
        expect(choosable(character)).toEqual([false]);
    });
});

it('Red Alert: the lore loss needs a Monster character', async () => {
    g.opp.lore = 2;
    const weak = [g.board(WEAK, g.opp), g.board(WEAK, g.opp)];
    await g.play('Red Alert', weak[0]);
    expect(g.opp.lore).toBe(2);
    g.board('Sulley - Strategic Scarer');
    await g.play('Red Alert', weak[1]);
    expect([g.opp.lore, ...zones(...weak)]).toEqual([1, Discard, Discard]);
});
