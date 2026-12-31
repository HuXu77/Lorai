import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';
import * as t from './helpers';

/** Characters of set 13 with "Whenever …", with what does and what doesn't set them off. */
const { BIG, FLOODBORN, HUNNY, ITEM, PLACE, PLAIN, WEAK, Discard, Hand, Inkwell, Play, decline, keywords, offered, pick, resist, stat, zones } = t;

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });

describe('4*Town - Hottest Band of the Year', () => {
    const TOGETHER = 'Nobody Like U'; // Sing Together 5
    const TOWN = '4*Town - Hottest Band of the Year';
    const sing = (name: string, ...singers: any[]) => g.h.turnManager.resolveAction({
        type: ActionType.PlayCard, playerId: g.me.id, cardId: g.hand(name).instanceId, singerIds: singers.map(c => c.instanceId),
    } as any);

    it('draws for a Sing Together song, alone or with others', async () => {
        const [town, other] = [g.board(TOWN), g.board(PLAIN)];
        expect(await sing(TOGETHER, town, other)).toBe(true);
        expect([town.ready, g.me.hand.length]).toEqual([false, 1]);
    });

    it('not for another song, nor when someone else sings', async () => {
        const [town, big] = [g.board(TOWN), g.board(BIG)];
        await g.play(t.SONG, undefined, { singer: town });
        expect([town.ready, g.me.hand.length]).toEqual([false, 0]);
        expect(await sing(TOGETHER, big)).toBe(true);
        expect([big.ready, g.me.hand.length]).toEqual([false, 0]);
    });
});

it('Meilin Lee - Popular Red Panda: 3 lore for a song she sings, once a turn', async () => {
    const [meilin, other] = [g.board('Meilin Lee - Popular Red Panda'), g.board(PLAIN)];
    await g.play(t.SONG, undefined, { singer: other });
    expect(g.me.lore).toBe(0);
    for (let song = 0; song < 2; song++) {
        meilin.ready = true;
        await g.play(t.SONG, undefined, { singer: meilin });
        expect(g.me.lore).toBe(3);
    }
});

describe('whenever one of your Floodborn characters quests', () => {
    it.each([[FLOODBORN, -1], [PLAIN, 0]])('Ursula - Created by the Vine: %s: %i ¤ until your next turn', async (name, change) => {
        g.board('Ursula - Created by the Vine');
        const [target, quester] = [g.board(BIG, g.opp), g.board(name)];
        await g.quest(quester);
        expect(stat(g, target, 'strength')).toBe(6 + change);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(6 + change);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(6);
    });

    it("not the opponent's", async () => {
        g.board('Ursula - Created by the Vine', g.opp);
        const mine = g.board(FLOODBORN);
        await g.quest(mine);
        expect(stat(g, mine, 'strength')).toBe(9);
    });

    it.each([
        ['moves 1 damage', FLOODBORN, true, 1], ['declined', FLOODBORN, false, 0], ['not Floodborn', PLAIN, true, 0],
    ])('HeiHei - Created by the Vine: %s', async (_, name, yes, moved) => {
        g.board('HeiHei - Created by the Vine');
        const [hurt, target, quester] = [g.board(PLAIN, g.me, { damage: 2 }), g.board(BIG, g.opp), g.board(name)];
        if (yes) pick(g, hurt, target); else decline(g);
        await g.quest(quester);
        expect([hurt.damage, target.damage]).toEqual([2 - moved, moved]);
    });

    it.each([
        ['draws, then discards', FLOODBORN, true, 1], ['declined: neither', FLOODBORN, false, 0], ['not Floodborn', PLAIN, true, 0],
    ])('Aladdin - Created by the Vine: %s', async (_, name, yes, cards) => {
        g.board('Aladdin - Created by the Vine');
        const held = g.hand(PLAIN), deck = g.me.deck.length;
        if (yes) pick(g, held); else decline(g);
        await g.quest(g.board(name));
        expect([deck - g.me.deck.length, g.me.discard.length, g.me.hand.length]).toEqual([cards, cards, 1]);
        expect(held.zone).toBe(cards ? Discard : Hand);
    });
});

it('Abu - Wise Sultan is banished when he quests, after his lore', async () => {
    const [abu, other] = [g.board('Abu - Wise Sultan'), g.board(PLAIN)];
    await g.quest(other);
    expect(abu.zone).toBe(Play);
    await g.quest(abu);
    expect([...zones(abu, other), g.me.lore]).toEqual([Discard, Play, 4]);
});

describe('whenever you play', () => {
    it('Hera - Created by the Vine: herself or another Floodborn character', async () => {
        await g.play('Hera - Created by the Vine');
        expect(g.me.lore).toBe(1);
        await g.play(FLOODBORN);
        expect(g.me.lore).toBe(2);
        await g.play(PLAIN);
        await g.pass();
        await g.play(FLOODBORN);
        expect(g.me.lore).toBe(2);
    });

    it('Mulan - Created by the Vine: herself or another Floodborn character banishes an item, if you want', async () => {
        const [a, b, c] = [g.board(ITEM, g.opp), g.board(ITEM, g.opp), g.board(ITEM, g.opp)];
        pick(g, a, b, c);
        await g.play('Mulan - Created by the Vine');
        expect(zones(a, b, c)).toEqual([Discard, Play, Play]);
        await g.play(PLAIN);
        expect(b.zone).toBe(Play);
        await g.play(FLOODBORN);
        expect(zones(b, c)).toEqual([Discard, Play]);
        decline(g);
        await g.play(FLOODBORN);
        expect(c.zone).toBe(Play);
    });

    it('Ellie Fredricksen - Loving Wife: a location', async () => {
        g.board('Ellie Fredricksen - Loving Wife');
        await g.play(ITEM);
        expect(g.me.lore).toBe(0);
        await g.play(PLACE);
        expect(g.me.lore).toBe(1);
        await g.pass();
        await g.play(PLACE);
        expect(g.me.lore).toBe(1);
    });

    it('Alpha - Pack Leader: an item, for +1 ¤ and Resist +1 this turn', async () => {
        g.board('Alpha - Pack Leader');
        const target = g.board(PLAIN);
        pick(g, target);
        await g.play(PLACE);
        expect([stat(g, target, 'strength'), resist(g, target)]).toEqual([3, 0]);
        await g.play(ITEM);
        expect([stat(g, target, 'strength'), resist(g, target)]).toEqual([4, 1]);
        await g.pass();
        expect([stat(g, target, 'strength'), resist(g, target)]).toEqual([3, 0]);
    });
});

describe('Mushu - Stealthy Dragon', () => {
    it.each([[2, true, 1], [1, true, 0], [2, false, 0]])('the opponent holds %i cards to 1, accepted: %s, draws %i', async (theirs, yes, drawn) => {
        g.hand(PLAIN);
        for (let i = 0; i < theirs; i++) g.hand(PLAIN, g.opp);
        if (yes) pick(g); else decline(g);
        await g.quest(g.board('Mushu - Stealthy Dragon'));
        expect(g.me.hand).toHaveLength(1 + drawn);
    });
});

describe('challenges', () => {
    it('Captain Hook - Conniving Pirate gains lore for a character, not for a location', async () => {
        const [first, second] = [g.board('Captain Hook - Conniving Pirate'), g.board('Captain Hook - Conniving Pirate')];
        await g.challenge(first, g.board(PLACE, g.opp));
        expect(g.me.lore).toBe(0);
        await g.challenge(second, g.board(BIG, g.opp, { exerted: true }));
        expect(g.me.lore).toBe(1);
    });

    it('Captain Hook - Conniving Pirate, challenged: nothing', async () => {
        const hook = g.board('Captain Hook - Conniving Pirate', g.me, { exerted: true });
        await g.pass();
        await g.challenge(g.board(WEAK, g.opp), hook);
        expect(g.me.lore).toBe(0);
    });

    it.each([[WEAK, 2], [FLOODBORN, 2], [BIG, 0]])("Darkwing Duck & Launchpad - St. Canard's Finest against %s: %i lore", async (name, lore) => {
        const pair = g.board("Darkwing Duck & Launchpad - St. Canard's Finest"); // 5 ¤
        await g.challenge(pair, g.board(name, g.opp, { exerted: true }));
        expect(g.me.lore).toBe(lore);
    });

    it("Darkwing Duck & Launchpad: not for a location, nor in the opponent's turn", async () => {
        const place = g.board(PLACE, g.opp);
        const pair = g.board("Darkwing Duck & Launchpad - St. Canard's Finest");
        await g.challenge(pair, place);
        expect([place.zone, g.me.lore]).toEqual([Discard, 0]);
        const attacker = g.board(WEAK, g.opp);
        await g.pass();
        await g.challenge(attacker, pair);
        expect([attacker.zone, g.me.lore]).toEqual([Discard, 0]);
    });

    it('Ming Lee - Giant Red Panda readies after challenging a character, but then can\'t quest', async () => {
        const ming = g.board('Ming Lee - Giant Red Panda');
        await g.challenge(ming, g.board(PLACE, g.opp));
        expect(ming.ready).toBe(false);
        ming.ready = true;
        await g.challenge(ming, g.board(WEAK, g.opp, { exerted: true }));
        expect(ming.ready).toBe(true);
        await expect(g.quest(ming)).rejects.toThrow();
    });

    it('Grandma Wu - Fierce Red Panda: 2 lore from them to you, not for a location', async () => {
        g.opp.lore = 3;
        const wu = g.board('Grandma Wu - Fierce Red Panda');
        await g.challenge(wu, g.board(PLACE, g.opp));
        expect([g.me.lore, g.opp.lore]).toEqual([0, 3]);
        wu.ready = true;
        await g.challenge(wu, g.board(BIG, g.opp, { exerted: true }));
        expect([g.me.lore, g.opp.lore]).toEqual([2, 1]);
    });
});

describe('Maid Marian - Created by the Vine', () => {
    it.each([['into the inkwell', FLOODBORN, true, 1], ['declined', FLOODBORN, false, 0], ['not Floodborn', PLAIN, true, 0]])('%s', async (_, name, yes, cards) => {
        g.board('Maid Marian - Created by the Vine');
        const victim = g.board(name), top = t.top(g.me), ink = g.me.inkwell.length;
        if (yes) pick(g, victim); else g.answer = choice => offered(choice).includes('no') ? ['no'] : [victim.instanceId];
        await g.play('Dragon Fire', victim);
        expect([victim.zone, g.me.inkwell.length - ink]).toEqual([Discard, cards]);
        if (cards) expect([top.zone, top.ready]).toEqual([Inkwell, false]);
    });
});

it('Rapunzel - Escaping the Tower: a card for +1 ◊ and Evasive until your next turn', async () => {
    const [rapunzel, card] = [g.board('Rapunzel - Escaping the Tower'), g.hand(ITEM)];
    await g.use(rapunzel);
    expect(card.zone).toBe(Discard);
    for (const lasts of [true, true, false]) {
        expect([stat(g, rapunzel, 'lore'), keywords(g, rapunzel).includes('evasive')]).toEqual([lasts ? 2 : 1, lasts]);
        if (lasts) await g.pass();
    }
});

it('Eeyore - Hunny Scholar: a Hunny character of yours gets +1 ◊ and Ward until your next turn', async () => {
    const [eeyore, hunny, plain, theirs] = [g.board('Eeyore - Hunny Scholar'), g.board(HUNNY), g.board(PLAIN), g.board(HUNNY, g.opp)];
    pick(g, hunny);
    await g.quest(eeyore);
    expect(offered(g.asked[0]).sort()).toEqual([eeyore.instanceId, hunny.instanceId].sort());
    for (const lasts of [true, true, false]) {
        expect([stat(g, hunny, 'lore'), keywords(g, hunny).includes('ward')]).toEqual([lasts ? 2 : 1, lasts]);
        if (lasts) await g.pass();
    }
    expect(zones(plain, theirs)).toEqual([Play, Play]);
});

describe('Belle & Beast - Certain as the Sun', () => {
    it('readies the inkwell when they quest', async () => {
        g.me.inkwell.forEach((card: any) => { card.ready = false; });
        await g.quest(g.board(PLAIN));
        expect(g.me.inkwell.some((card: any) => card.ready)).toBe(false);
        await g.quest(g.board('Belle & Beast - Certain as the Sun'));
        expect(g.me.inkwell.every((card: any) => card.ready)).toBe(true);
    });

    it('6 ⬡: readies the others, which can\'t quest this turn', async () => {
        const pair = g.board('Belle & Beast - Certain as the Sun', g.me, { exerted: true });
        const [mine, theirs] = [g.board(PLAIN, g.me, { exerted: true }), g.board(PLAIN, g.opp, { exerted: true })];
        await g.use(pair);
        expect([pair, mine, theirs].map(card => card.ready)).toEqual([false, true, false]);
        expect(g.me.inkwell.filter((card: any) => !card.ready)).toHaveLength(6);
        await expect(g.quest(mine)).rejects.toThrow();
        await g.pass();
        await g.pass();
        await g.quest(mine);
        expect(g.me.lore).toBe(2);
    });
});

describe('The Madrigal Family - Every Generation', () => {
    it('inks the top card once a turn when damage comes off a character of yours', async () => {
        g.board('The Madrigal Family - Every Generation');
        const [mine, theirs] = [g.board(PLAIN, g.me, { damage: 4 }), g.board(PLAIN, g.opp, { damage: 4 })];
        const HEAL = 'Healing Glow'; // "Remove up to 2 damage from chosen character."
        const ink = () => g.me.inkwell.length - 30;
        await g.play(HEAL, theirs);
        expect([theirs.damage, ink()]).toEqual([2, 0]);
        const top = t.top(g.me);
        await g.play(HEAL, mine);
        expect([ink(), top.zone, top.ready]).toEqual([1, Inkwell, false]);
        await g.play(HEAL, mine);
        expect([mine.damage, ink()]).toEqual([0, 1]);
    });
});
