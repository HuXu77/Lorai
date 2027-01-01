import { beforeEach, describe, expect, it } from 'vitest';
import type { CardInstance } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';
import * as t from '../set-13/helpers';

/** Set 12: "When you play this character …", actions, items and continuous abilities. */
const { BIG, EVASIVE, HUNNY, ITEM, PLACE, PLAIN, SONG, WEAK, Discard, Hand, Play, canChallenge, decline, deckTop, keywords, offered, pick, resist, stat, top, zones } = t;
const DRAGON_FIRE = 'Dragon Fire'; // cost 5, banish chosen character
const TOY = 'Buzz Lightyear - Space Ranger'; // 3 ¤, 3 ⛉
const SUPER = 'Darkwing Duck - Crime Fighter';
const MADRIGAL = 'Agustin Madrigal - Clumsy Dad';
const ROOM = "Andy's Room - Home Base";
const QUILL = 'Fishbone Quill'; // item, cost 3
const SUPPORT = 'HeiHei - Boat Snack'; // 1 ◊, Support

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });
const discard = (name: string, player = g.me) => g.add(player, name, Discard);
const choosable = (...cards: CardInstance[]) => {
    const last = [...g.asked].reverse().find(c => offered(c).some(id => !['yes', 'no'].includes(id)));
    return cards.map(card => offered(last).includes(card.instanceId));
};
const ids = (cards: CardInstance[]) => cards.map(c => c.instanceId).sort();

describe('the top cards of your deck', () => {
    /** Each finds these among the top 4, and not the others. */
    const searches: [name: string, found: string[], not: string[]][] = [
        ["You've Got a Friend in Me", [TOY, 'Woody - Waiting for a Friend'], [PLAIN, ITEM]],
        ['Woody - Leader of the Toys', [TOY], [PLAIN, PLACE, ITEM]],
        ['Woody - Leader of the Toys', [ROOM], [PLAIN, PLACE, ITEM]],
        ["Amazu's Inkcaster", [PLACE], [PLAIN, ITEM, TOY]],
    ];
    const search = async (name: string) => name === "Amazu's Inkcaster" ? g.use(g.board(name)) : void await g.play(name);

    it.each(searches)('%s finds %j', async (name, found, not) => {
        const cards = deckTop(g, g.me, ...not, ...found);
        const wanted = cards.slice(not.length);
        pick(g, ...wanted);
        await search(name);
        const first = offered(g.asked.find(c => offered(c).includes(wanted[0].instanceId)));
        expect(cards.map(c => first.includes(c.instanceId))).toEqual([...not.map(() => false), ...found.map(() => true)]);
        expect(ids(g.me.hand)).toEqual(ids(wanted));
        expect(ids(g.me.deck.slice(0, not.length))).toEqual(ids(cards.slice(0, not.length)));
    });

    it.each(searches)('%s: declined (%j)', async (name, found, not) => {
        const cards = deckTop(g, g.me, ...not, ...found);
        decline(g);
        await search(name);
        expect(g.me.hand).toEqual([]);
        expect(ids(g.me.deck.slice(0, 4))).toEqual(ids(cards));
    });

    it.each([
        ['a character', PLAIN, true, 'hand'], ['another card', ITEM, true, 'bottom'],
        ['not revealed', PLAIN, false, 'top'], ['not revealed', ITEM, false, 'top'],
    ])('Monterey Jack - Watchful Ranger: %s (%s, %s) to the %s', async (_, name, yes, place) => {
        const [card] = deckTop(g, g.me, name);
        if (yes) pick(g, card); else decline(g);
        await g.play('Monterey Jack - Watchful Ranger');
        expect([g.me.hand[0] === card, g.me.deck[0] === card, top(g.me) === card]).toEqual(['hand', 'bottom', 'top'].map(p => p === place));
    });

    it.each(['top', 'bottom'])('Dr. Sara Bellum - Head of Research: to the %s', async place => {
        const [card] = deckTop(g, g.me, ITEM);
        g.answer = choice => offered(choice).filter(id => id.includes(place)).slice(0, 1);
        await g.play('Dr. Sara Bellum - Head of Research');
        expect([top(g.me) === card, g.me.deck[0] === card, g.me.hand.length]).toEqual([place === 'top', place === 'bottom', 0]);
    });

    it.each([0, 1])("Gadget's Goggles: card %i to the top, the other to the bottom", async kept => {
        const cards = deckTop(g, g.me, ITEM, PLAIN);
        pick(g, cards[kept]);
        const goggles = g.board("Gadget's Goggles");
        await g.use(goggles);
        expect([goggles.ready, top(g.me) === cards[kept], g.me.deck[0] === cards[1 - kept]]).toEqual([false, true, true]);
    });

    it.each([['an action with cost 4 or less', true], ['declined', false]])('Lyle Tiberius Rourke - Crystallized Commander: %s', async (_, yes) => {
        const [song, dear] = deckTop(g, g.me, SONG, DRAGON_FIRE);
        const item = discard(ITEM);
        if (yes) pick(g, song); else decline(g);
        await g.play('Lyle Tiberius Rourke - Crystallized Commander');
        expect(zones(song, dear, item)).toEqual([yes ? Hand : Discard, Discard, Discard]);
        if (yes) expect(choosable(song, dear, item)).toEqual([true, false, false]);
    });
});

describe('when you play this character', () => {
    it.each([
        ['Alma Madrigal - Leading the Way', MADRIGAL, true, true], ['Alma Madrigal - Leading the Way', PLAIN, true, false], ['Alma Madrigal - Leading the Way', MADRIGAL, false, false],
        ['Frozone - Super Cool', SUPER, true, true], ['Frozone - Super Cool', PLAIN, true, false], ['Frozone - Super Cool', SUPER, false, false],
    ])('%s with %s, %s: exerts an opposing character: %s', async (name, other, yes, exerts) => {
        g.board(other === PLAIN ? name.startsWith('Alma') ? MADRIGAL : SUPER : PLAIN, g.opp); // theirs does not count
        const [mine, target] = [g.board(other), g.board(BIG, g.opp)];
        if (yes) pick(g, target); else decline(g);
        await g.play(name);
        expect([target.ready, mine.ready]).toEqual([!exerts, true]);
        if (exerts) expect(choosable(mine)).toEqual([false]);
    });

    it.each([[true, 1], [false, 0]])('Violet Parr - Learning New Powers moves 1 damage: %s', async (yes, moved) => {
        const [hurt, target] = [g.board(PLAIN, g.me, { damage: 2 }), g.board(BIG, g.opp)];
        if (yes) pick(g, hurt, target); else decline(g);
        await g.play('Violet Parr - Learning New Powers');
        expect([hurt.damage, target.damage]).toEqual([2 - moved, moved]);
        if (yes) expect(choosable(hurt)).toEqual([false]);
    });

    it.each(['me', 'opp', 'declined'])('Edna Mode - Fashion Designer: returns an item, and its player draws: %s', async whose => {
        const owner = whose === 'opp' ? g.opp : g.me;
        const [item, dear] = [g.board(ITEM, owner), g.board(QUILL, g.opp)];
        if (whose === 'declined') decline(g); else pick(g, item);
        await g.play('Edna Mode - Fashion Designer');
        expect(item.zone).toBe(whose === 'declined' ? Play : Hand);
        expect([g.me.hand.length, g.opp.hand.length]).toEqual(whose === 'me' ? [2, 0] : whose === 'opp' ? [0, 2] : [0, 0]);
        if (whose !== 'declined') expect(choosable(dear)).toEqual([false]);
    });

    it('Lenny - Toy Binoculars: you choose the action they discard', async () => {
        const [song, fire, character, mine] = [g.hand(SONG, g.opp), g.hand(DRAGON_FIRE, g.opp), g.hand(PLAIN, g.opp), g.hand(SONG)];
        pick(g, fire);
        await g.play('Lenny - Toy Binoculars');
        expect(zones(song, fire, character, mine)).toEqual([Hand, Discard, Hand, Hand]);
        expect(choosable(song, fire, character)).toEqual([true, true, false]);
        expect(g.asked[g.asked.length - 1].playerId).toBe(g.me.id);
    });

    it('Lenny - Toy Binoculars: nothing without an action', async () => {
        const character = g.hand(PLAIN, g.opp);
        await g.play('Lenny - Toy Binoculars');
        expect(character.zone).toBe(Hand);
    });

    it('Zeus - Defiant God enters play with 4 damage', async () => {
        const zeus = await g.play('Zeus - Defiant God');
        expect([zeus.zone, zeus.damage]).toEqual([Play, 4]);
    });

    it('Flora - Strong-Willed Fairy: your other characters have Resist +1 until your next turn', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        const flora = await g.play('Flora - Strong-Willed Fairy');
        const all = () => [mine, theirs, flora].map(c => resist(g, c));
        expect(all()).toEqual([1, 0, 0]);
        await g.pass();
        expect(all()).toEqual([1, 0, 0]);
        await g.pass();
        expect(all()).toEqual([0, 0, 0]);
    });

    it.each([[3, 1], [1, 0]])('Mirabel Madrigal - Resourceful Daughter: %i damage becomes %i', async (damage, left) => {
        const [hurt, other] = [g.board(PLAIN, g.me, { damage }), g.board(BIG, g.me, { damage: 3 })];
        pick(g, hurt);
        await g.play('Mirabel Madrigal - Resourceful Daughter');
        expect([hurt.damage, other.damage]).toEqual([left, 3]);
    });

    it('Kida - Guardian of the Path: -2 ¤ this turn', async () => {
        const [target, mine] = [g.board(BIG, g.opp), g.board(BIG)];
        g.board(PLAIN, g.opp);
        pick(g, target);
        await g.play('Kida - Guardian of the Path');
        expect([target, mine].map(c => stat(g, c, 'strength'))).toEqual([4, 6]);
        expect(choosable(mine)).toEqual([false]);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(6);
    });

    it.each([[true], [false]])('Gadget Hackwrench - Resourceful Mechanic plays an item with cost 3 or less for free: %s', async yes => {
        const [item, dear, character] = [g.hand(QUILL), g.hand('Maurice\'s Workshop'), g.hand(HUNNY)];
        dear.cost = 4;
        if (yes) pick(g, item); else decline(g);
        await g.play('Gadget Hackwrench - Resourceful Mechanic');
        expect(zones(item, dear, character)).toEqual([yes ? Play : Hand, Hand, Hand]);
        expect(choosable(item, dear, character)).toEqual([true, false, false]);
    });

    it.each([['mine', 1], ['theirs', 1], ['none', 0]])('Incrediboy - Buddy Pine: 1 lore with a Hero in play: %s', async (whose, lore) => {
        g.board(WEAK);
        if (whose !== 'none') g.board(SUPER, whose === 'mine' ? g.me : g.opp);
        await g.play('Incrediboy - Buddy Pine');
        expect(g.me.lore).toBe(lore);
    });

    it.each([
        ['Incrediboy - Buddy Pine', 'Syndrome - Out for Revenge'], ['Turbo - Royal Hack', 'King Candy - Sweet Abomination'],
    ])('%s: %s shifts onto him, and no other', async (name, floodborn) => {
        const [named, other] = [g.board(name), g.board(PLAIN)];
        await expect(g.play(floodborn, undefined, { shiftOnto: other })).rejects.toThrow();
        await expect(g.play('Li Shang - Valiant Leader', undefined, { shiftOnto: named })).rejects.toThrow();
        const card = await g.play(floodborn, undefined, { shiftOnto: named });
        expect([card.zone, g.me.play.includes(named)]).toEqual([Play, false]);
    });

    it('Mrs. Incredible - Helen Parr: Challenger +2 this turn', async () => {
        const [mine, target] = [g.board(PLAIN), g.board(BIG, g.opp, { exerted: true })];
        pick(g, mine);
        await g.play('Mrs. Incredible - Helen Parr');
        expect(stat(g, mine, 'strength')).toBe(3);
        await g.challenge(mine, target);
        expect(target.damage).toBe(5);
        await g.pass();
        expect(keywords(g, mine).some(k => k.includes('challenger'))).toBe(false);
    });
});

describe('actions and items', () => {
    it('Inner Strength: +1 ¤ this turn, and draw a card', async () => {
        const target = g.board(BIG, g.opp);
        await g.play('Inner Strength', target);
        expect([stat(g, target, 'strength'), g.me.hand.length]).toEqual([7, 1]);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(6);
    });

    it('Someone Will Lose His Head: each opposing character, this turn', async () => {
        const cards = [g.board(BIG, g.opp), g.board(PLAIN, g.opp), g.board(BIG)];
        await g.play('Someone Will Lose His Head');
        expect(cards.map(c => stat(g, c, 'strength'))).toEqual([4, 1, 6]);
        await g.pass();
        expect(cards.map(c => stat(g, c, 'strength'))).toEqual([6, 3, 6]);
    });

    it.each([['theirs, in a challenge', 2], ['mine, in a challenge', 0], ['theirs, by an action', 0], ['none', 0]])('Card Advantage: %s: %i cards', async (how, drawn) => {
        const [big, small] = [g.board(BIG), g.board(HUNNY)];
        if (how.startsWith('theirs, in')) await g.challenge(big, g.board(HUNNY, g.opp, { exerted: true }));
        if (how.startsWith('mine')) await g.challenge(small, g.board(BIG, g.opp, { exerted: true }));
        if (how.endsWith('action')) await g.play(DRAGON_FIRE, g.board(BIG, g.opp));
        await g.play('Card Advantage');
        expect(g.me.hand.length).toBe(drawn);
    });

    it('Plunger Crossbow: draws, then discards', async () => {
        const [held, bow] = [g.hand(PLAIN), g.board('Plunger Crossbow')];
        pick(g, held);
        await g.use(bow);
        expect([held.zone, bow.ready, g.me.hand.length, g.me.deck.length]).toEqual([Discard, false, 1, 19]);
    });

    it('Edna Mode - Super Suit Designer: readies an item', async () => {
        const [edna, item, character] = [g.board('Edna Mode - Super Suit Designer'), g.board(ITEM, g.me, { exerted: true }), g.board(PLAIN, g.me, { exerted: true })];
        g.board(QUILL, g.me, { exerted: true });
        pick(g, item);
        await g.use(edna, item);
        expect([edna.ready, item.ready, character.ready]).toEqual([false, true, false]);
    });
});

describe('continuous', () => {
    it('Edna Mode - Super Suit Designer: Ward with a Super Suit of yours', () => {
        const edna = g.board('Edna Mode - Super Suit Designer');
        const ward = [keywords(g, edna).includes('ward')];
        g.board('Super Suit', g.opp);
        ward.push(keywords(g, edna).includes('ward'));
        g.board('Super Suit');
        ward.push(keywords(g, edna).includes('ward'));
        expect(ward).toEqual([false, false, true]);
    });

    it('Dale - Excited Friend: +1 ◊ with a Chip of yours', () => {
        const dale = g.board('Dale - Excited Friend');
        const lore = [stat(g, dale, 'lore')];
        g.board('Chip - Team Player', g.opp);
        lore.push(stat(g, dale, 'lore'));
        g.board('Chip - Team Player');
        expect([...lore, stat(g, dale, 'lore')]).toEqual([1, 1, 2]);
    });

    it('Bo Peep - Caring Shepherd: your Woodys have Bodyguard', async () => {
        g.board('Bo Peep - Caring Shepherd');
        const woody = 'Woody - Waiting for a Friend';
        const [mine, theirs, other] = [g.board(woody, g.me, { exerted: true }), g.board(woody, g.opp), g.board(PLAIN, g.me, { exerted: true })];
        expect([mine, theirs, other].map(c => keywords(g, c).includes('bodyguard'))).toEqual([true, false, false]);
        mine.ready = other.ready = false;
        await g.pass();
        const attacker = g.board(BIG, g.opp);
        expect(await canChallenge(g, attacker, other)).toBe(false);
        expect(await canChallenge(g, attacker, mine)).toBe(true);
    });

    it('Gadget Hackwrench - Resourceful Mechanic: your characters with Support have +1 ◊', () => {
        const cards = [g.board(SUPPORT), g.board(SUPPORT, g.opp), g.board(EVASIVE)];
        const before = cards.map(c => stat(g, c, 'lore'));
        g.board('Gadget Hackwrench - Resourceful Mechanic');
        expect(cards.map((c, i) => stat(g, c, 'lore') - before[i])).toEqual([1, 0, 0]);
    });

    it('Rat Capone - Rodent Gangster: +3 ¤ without damage', () => {
        const rat = g.board('Rat Capone - Rodent Gangster');
        const before = stat(g, rat, 'strength');
        rat.damage = 1;
        expect([before, stat(g, rat, 'strength')]).toEqual([5, 2]);
    });

    it('Mrs. Incredible - Determined Rescuer: your characters have Resist +1', () => {
        const cards = [g.board('Mrs. Incredible - Determined Rescuer'), g.board(PLAIN), g.board(PLAIN, g.opp)];
        expect(cards.map(c => resist(g, c))).toEqual([1, 1, 0]);
    });
});
