import { beforeEach, describe, expect, it } from 'vitest';
import type { CardInstance } from '../../../engine/models';
import { ActionType } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';
import * as t from '../set-13/helpers';

/** Set 11: actions, activated abilities, and what happens when a character quests or challenges. */
const { BIG, EVASIVE, HUNNY, ITEM, PLACE, PLAIN, SONG, WEAK, Discard, Hand, Play, canChallenge, decline, keywords, offered, pick, stat, zones } = t;
const FIRE = 'Fire the Cannons!'; // 2 damage to chosen character

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });
const spent = () => g.me.inkwell.filter((c: any) => !c.ready).length;
const choosable = (...cards: CardInstance[]) => cards.map(card => g.asked.some(c => offered(c).includes(card.instanceId)));
const around = async () => { await g.pass(); await g.pass(); };
/** Use the nth activated ability of a card; whether that was allowed. */
const use = (card: CardInstance, n = 0): Promise<boolean> => {
    const abilityIndex = card.parsedEffects!.map((e: any, i) => e.type === 'activated' ? i : -1).filter(i => i >= 0)[n];
    return g.h.turnManager.resolveAction({ type: ActionType.UseAbility, playerId: g.active.id, cardId: card.instanceId, abilityIndex } as any)
        .then(ok => !!ok, () => false);
};
/** Choose this mode of "choose one", then these cards. */
const mode = (index: number, ...cards: CardInstance[]) => {
    pick(g, ...cards);
    const rest = g.answer!;
    g.answer = choice => offered(choice).includes(`option_${index}`) ? [`option_${index}`] : rest(choice);
};

describe('actions', () => {
    it('Raging Storm banishes all characters, and only those', async () => {
        const cards = [g.board(BIG), g.board(PLAIN, g.opp), g.board('Lady Kluck - Protective Confidant', g.opp), g.board(ITEM), g.board(PLACE, g.opp)];
        await g.play('Raging Storm');
        expect(zones(...cards)).toEqual([Discard, Discard, Discard, Play, Play]);
    });

    it('Freeze the Vine banishes all locations, draws 2 and discards one', async () => {
        const cards = [g.board(PLACE), g.board(PLACE, g.opp), g.board(PLACE, g.opp), g.board(PLAIN, g.opp), g.board(ITEM)];
        const held = g.hand(PLAIN);
        pick(g, held);
        await g.play('Freeze the Vine');
        expect(zones(...cards, held)).toEqual([Discard, Discard, Discard, Play, Play, Discard]);
        expect([g.me.hand.length, g.me.deck.length]).toEqual([2, 18]);
    });

    it("I Find 'Em, I Flatten 'Em banishes all items", async () => {
        const cards = [g.board(ITEM), g.board(ITEM, g.opp), g.board(ITEM, g.opp), g.board(PLACE, g.opp), g.board(PLAIN, g.opp)];
        await g.play("I Find 'Em, I Flatten 'Em");
        expect(zones(...cards)).toEqual([Discard, Discard, Discard, Play, Play]);
    });

    it('Swordplay: Challenger +3 this turn', async () => {
        const [mine, target] = [g.board(PLAIN), g.board(BIG, g.opp, { exerted: true })];
        pick(g, mine);
        await g.play('Swordplay');
        expect([keywords(g, mine), stat(g, mine, 'strength')]).toEqual([['challenger +3'], 3]);
        await g.challenge(mine, target);
        expect(target.damage).toBe(6);
        await g.pass();
        expect(keywords(g, mine)).toEqual([]);
    });

    it('Force of a Great Typhoon: +5 ¤ this turn', async () => {
        const target = g.board(PLAIN);
        pick(g, target);
        await g.play('Force of a Great Typhoon');
        expect(stat(g, target, 'strength')).toBe(8);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(3);
    });

    it.each([['banished', 2], ['nothing', 0], ['last turn', 0], ['an item', 0]])('Marching Off to Battle: %s: draws %i', async (what, drawn) => {
        const target = g.board(HUNNY, g.opp);
        pick(g, target);
        if (what === 'an item') await (g.h.turnManager as any).banishCard(g.me, g.board(ITEM));
        if (what === 'banished' || what === 'last turn') await g.play(FIRE);
        if (what === 'last turn') await around();
        const before = g.me.deck.length;
        await g.play('Marching Off to Battle');
        expect(before - g.me.deck.length).toBe(drawn);
    });

    it.each([0, 1, 2])('Grab Your Bow: banishes %i with 2 ¤ or less', async count => {
        const weak = [g.board(HUNNY, g.opp), g.board(WEAK, g.opp), g.board(WEAK, g.opp)];
        const strong = g.board(PLAIN, g.opp);
        pick(g, ...weak.slice(0, count));
        await g.play('Grab Your Bow');
        expect(zones(...weak, strong)).toEqual([...weak.map((_, i) => i < count ? Discard : Play), Play]);
        expect(choosable(strong)).toEqual([false]);
    });

    it('Education or Elimination: a card, and +1 ◊ and Evasive until your next turn', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp, { damage: 1 })];
        mode(0, mine);
        await g.play('Education or Elimination');
        const now = () => [stat(g, mine, 'lore'), keywords(g, mine)];
        expect([now(), g.me.hand.length, theirs.zone, ...choosable(theirs)]).toEqual([[3, ['evasive']], 1, Play, false]);
        await g.pass();
        expect(now()).toEqual([3, ['evasive']]);
        await g.pass();
        expect(now()).toEqual([2, []]);
    });

    it('Education or Elimination: or banishes a damaged character', async () => {
        const [hurt, whole] = [g.board(PLAIN, g.opp, { damage: 1 }), g.board(PLAIN, g.opp)];
        mode(1, hurt);
        await g.play('Education or Elimination');
        expect([...zones(hurt, whole), g.me.hand.length, ...choosable(whole)]).toEqual([Discard, Play, 0, false]);
    });
});

describe('activated abilities', () => {
    it('Sarabi - Protecting the Pride: -4 ¤ until your next turn', async () => {
        const [sarabi, target, mine] = [g.board('Sarabi - Protecting the Pride'), g.board(BIG, g.opp), g.board(BIG)];
        pick(g, target);
        expect(await use(sarabi)).toBe(true);
        expect([stat(g, target, 'strength'), sarabi.ready, ...choosable(mine)]).toEqual([2, false, false]);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(2);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(6);
    });

    it('Ling - Snow Warrior: 1 ⬡ for +1 ¤ this turn, as often as you can pay', async () => {
        const [ling, target] = [g.board('Ling - Snow Warrior'), g.board(PLAIN)];
        for (const _ of [1, 2]) { pick(g, target); await use(ling); }
        expect([stat(g, target, 'strength'), spent(), ling.ready]).toEqual([5, 2, true]);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(3);
    });

    it('Mystical Inkcaster: a character with cost 5 or less, with Rush, until the end of the turn', async () => {
        const caster = g.board('Mystical Inkcaster');
        const [cheap, dear, item, target] = [g.hand(PLAIN), g.hand(BIG), g.hand(ITEM), g.board(BIG, g.opp, { exerted: true })];
        pick(g, cheap);
        await use(caster);
        expect([...zones(caster, cheap, dear, item), spent(), caster.ready]).toEqual([Play, Play, Hand, Hand, 3, false]);
        expect([keywords(g, cheap), ...choosable(dear, item)]).toEqual([['rush'], false, false]);
        await expect(g.quest(cheap)).rejects.toThrow();
        cheap.damage = -9; // it lives through this
        await g.challenge(cheap, target);
        expect([target.damage, cheap.zone]).toEqual([3, Play]);
        await g.pass();
        expect(cheap.zone).toBe(Discard);
    });

    it("Pot of Honey: chosen exerted character can't ready at the start of their next turn", async () => {
        const [pot, target, other] = [g.board('Pot of Honey'), g.board(PLAIN, g.opp, { exerted: true }), g.board(PLAIN, g.opp, { exerted: true })];
        const ready = g.board(PLAIN, g.opp);
        pick(g, target);
        await use(pot);
        expect([pot.zone, ...choosable(ready)]).toEqual([Discard, false]);
        await g.pass();
        expect([target.ready, other.ready]).toEqual([false, true]);
        await around();
        expect(target.ready).toBe(true);
    });

    it("Rafiki's Bakora Staff: draws and discards, or 1 damage", async () => {
        const [staff, held, target] = [g.board("Rafiki's Bakora Staff"), g.hand(PLAIN), g.board(BIG, g.opp)];
        pick(g, held);
        await use(staff);
        expect([held.zone, g.me.hand.length, g.me.deck.length, spent(), staff.ready]).toEqual([Discard, 1, 19, 1, false]);
        pick(g, target);
        await use(staff, 1); // exerted, which this one allows
        expect([target.damage, staff.zone, spent()]).toEqual([1, Discard, 2]);
    });

    it('Battering Ram: 1 damage to a damaged character, or banishes a location', async () => {
        const [ram, hurt, whole, place] = [g.board('Battering Ram'), g.board(BIG, g.opp, { damage: 1 }), g.board(BIG, g.opp), g.board(PLACE, g.opp)];
        pick(g, hurt);
        await use(ram);
        expect([hurt.damage, whole.damage, ram.zone, ram.ready, ...choosable(whole)]).toEqual([2, 0, Play, false, false]);
        expect([await use(ram, 1), place.zone]).toEqual([false, Play]); // it is exerted
        await around();
        pick(g, place);
        await use(ram, 1);
        expect(zones(place, ram, hurt)).toEqual([Discard, Discard, Play]);
    });

    it('Blue Smoke: Ward until your next turn', async () => {
        const [smoke, mine] = [g.board('Blue Smoke'), g.board(PLAIN)];
        pick(g, mine);
        await use(smoke);
        expect([smoke.zone, spent(), keywords(g, mine)]).toEqual([Discard, 1, ['ward']]);
        await g.pass();
        g.asked = [];
        pick(g, mine);
        await g.play(FIRE);
        expect([mine.damage, ...choosable(mine)]).toEqual([0, false]);
        await g.pass();
        expect(keywords(g, mine)).toEqual([]);
    });

    it.each([true, false])("Tiny Tim's Crutch: Support this turn, used: %s", async yes => {
        const [crutch, mine, other] = [g.board("Tiny Tim's Crutch"), g.board(PLAIN), g.board(BIG)];
        pick(g, mine);
        await use(crutch);
        expect([crutch.ready, crutch.zone, keywords(g, mine)]).toEqual([false, Play, ['support']]);
        if (yes) pick(g, other); else decline(g);
        await g.quest(mine);
        expect(stat(g, other, 'strength')).toBe(yes ? 9 : 6);
        await g.pass();
        expect([keywords(g, mine), stat(g, other, 'strength')]).toEqual([[], 6]);
    });

    it.each([0, 1])('Hidden Trap: mode %i', async index => {
        const [trap, item, target, mine] = [g.board('Hidden Trap'), g.board(ITEM, g.opp), g.board(BIG, g.opp), g.board(BIG)];
        mode(index, index ? target : item);
        await use(trap);
        expect([trap.zone, item.zone, stat(g, target, 'strength')]).toEqual(index ? [Discard, Play, 4] : [Discard, Discard, 6]);
        expect(choosable(mine, index ? item : target)).toEqual([false, false]);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(6);
    });

    it('Infra-Pink Ultra Scan Specs: Alert this turn', async () => {
        const [specs, mine, target] = [g.board('Infra-Pink Ultra Scan Specs'), g.board(PLAIN), g.board(EVASIVE, g.opp, { exerted: true })];
        expect(await canChallenge(g, mine, target)).toBe(false);
        pick(g, mine);
        await use(specs);
        expect([specs.zone, keywords(g, mine)]).toEqual([Discard, ['alert']]);
        expect(await canChallenge(g, mine, target)).toBe(true);
        await g.pass();
        expect(keywords(g, mine)).toEqual([]);
    });
});

describe('whenever this character quests or challenges', () => {
    it.each([[2, true, 1], [1, true, 0], [2, false, 0]])('Stitch - Carefree Snowboarder: %i others, %s: draws %i', async (others, yes, drawn) => {
        const stitch = g.board('Stitch - Carefree Snowboarder');
        for (let i = 0; i < others; i++) g.board(HUNNY);
        for (let i = 0; i < 2; i++) g.board(HUNNY, g.opp);
        if (yes) pick(g); else decline(g);
        await g.quest(stitch);
        expect(g.me.hand.length).toBe(drawn);
    });

    it.each([true, false])('Jumba Jookiba - Prolific Inventor: may remove all damage: %s', async yes => {
        const [jumba, hurt, other] = [g.board('Jumba Jookiba - Prolific Inventor'), g.board(BIG, g.me, { damage: 5 }), g.board(BIG, g.me, { damage: 2 })];
        if (yes) pick(g, hurt); else decline(g);
        await g.quest(jumba);
        expect([hurt.damage, other.damage]).toEqual([yes ? 0 : 5, 2]);
    });

    it("Marshmallow - Cranky Climber: each opponent can't ready more than 1 character at the start of their next turn", async () => {
        const marshmallow = g.board('Marshmallow - Cranky Climber');
        const theirs = [1, 2, 3].map(() => g.board(PLAIN, g.opp, { exerted: true }));
        const item = g.board(ITEM, g.opp, { exerted: true });
        await g.quest(marshmallow);
        pick(g, theirs[1]);
        await g.pass();
        expect([...theirs, item].map(c => c.ready)).toEqual([false, true, false, true]);
        await g.pass();
        expect(marshmallow.ready).toBe(true);
        await g.pass();
        expect(theirs.map(c => c.ready)).toEqual([true, true, true]);
    });

    it.each([[0, 1], [5, 6], [10, 6]])('Mulan - Resourceful Recruit with +%i ¤ gains %i lore', async (plus, lore) => {
        const mulan = g.board('Mulan - Resourceful Recruit');
        for (let i = 0; i < plus; i += 5) { pick(g, mulan); await g.play('Force of a Great Typhoon'); }
        await g.quest(mulan);
        expect(g.me.lore).toBe(lore);
    });

    it('Copper - Champion of the Forest: your Evasive characters have +1 ◊ this turn', async () => {
        const [copper, mine, plain, theirs] = [g.board('Copper - Champion of the Forest'), g.board(EVASIVE), g.board(PLAIN), g.board(EVASIVE, g.opp)];
        const lore = () => [copper, mine, plain, theirs].map(c => stat(g, c, 'lore'));
        await g.quest(copper);
        expect([lore(), g.me.lore]).toEqual([[2, 2, 2, 1], 2]);
        await g.pass();
        expect(lore()).toEqual([2, 1, 2, 1]);
    });

    it('Aladdin - On the Edge of Adventure: Evasive for an action, until your next turn', async () => {
        const aladdin = g.board('Aladdin - On the Edge of Adventure');
        await g.play(ITEM);
        expect(keywords(g, aladdin)).toEqual([]);
        pick(g, g.board(BIG, g.opp));
        await g.play(FIRE);
        expect(keywords(g, aladdin)).toEqual(['evasive']);
        await g.pass();
        expect(keywords(g, aladdin)).toEqual(['evasive']);
        await g.pass();
        expect(keywords(g, aladdin)).toEqual([]);
        await g.pass();
        pick(g, g.board(BIG, g.opp));
        await g.play(SONG); // the opponent's
        expect(keywords(g, aladdin)).toEqual([]);
    });

    it.each([['a character', [1, 2]], ['a location', [0, 3]], ['challenged', [0, 3]]])('Negaduck - Public Enemy Number One: %s', async (what, lore) => {
        const negaduck = g.board('Negaduck - Public Enemy Number One', g.me, { exerted: what === 'challenged' });
        g.opp.lore = 3;
        if (what === 'challenged') { await g.pass(); await g.challenge(g.board(HUNNY, g.opp), negaduck); }
        else await g.challenge(negaduck, what === 'a location' ? g.board(PLACE, g.opp) : g.board(HUNNY, g.opp, { exerted: true }));
        expect([g.me.lore, g.opp.lore]).toEqual(lore);
    });

    it('Piglet - Cocoa Maker: up to 2 damage from each of yours at the end of your turn', async () => {
        g.board('Piglet - Cocoa Maker');
        const cards = [g.board(BIG, g.me, { damage: 3 }), g.board(PLAIN, g.me, { damage: 1 }), g.board(BIG, g.opp, { damage: 3 }), g.board(PLACE, g.me, { damage: 2 })];
        await g.pass();
        expect(cards.map(c => c.damage)).toEqual([1, 0, 3, 2]);
        await g.pass(); // the end of the opponent's turn
        expect(cards[0].damage).toBe(1);
    });
});
