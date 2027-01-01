import { beforeEach, describe, expect, it } from 'vitest';
import type { CardInstance } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';
import * as t from '../set-13/helpers';

/** Set 12: what happens when a character quests, is banished, or another card is played. */
const { BIG, HUNNY, ITEM, PLACE, PLAIN, SONG, Deck, Discard, Hand, Inkwell, Play, decline, deckTop, offered, pick, stat, zones } = t;
const DRAGON_FIRE = 'Dragon Fire'; // cost 5, banish chosen character
const TOY = 'Buzz Lightyear - Space Ranger'; // cost 2, Toy
const SUPER = 'Darkwing Duck - Crime Fighter'; // cost 1, 1 ◊

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });
const discard = (name: string, player = g.me) => g.add(player, name, Discard);
/** Whether each of these could be chosen for the last question that had cards. */
const choosable = (...cards: CardInstance[]) => {
    const last = [...g.asked].reverse().find(c => offered(c).some(id => !['yes', 'no'].includes(id)));
    return cards.map(card => offered(last).includes(card.instanceId));
};

describe('whenever this character quests, if you played another character this turn', () => {
    /** What is chosen, what may not be, and what changes. */
    type Scene = { picks?: CardInstance[]; not?: CardInstance[]; value: () => unknown };
    const rows: [name: string, may: boolean, scene: () => Scene, before: unknown, after: unknown][] = [
        ['Pluto - Vigilant Traveler', false, () => {
            const [target, mine] = [g.board(BIG, g.opp), g.board(PLAIN)];
            return { picks: [target], not: [mine], value: () => stat(g, target, 'strength') };
        }, 6, 5],
        ['Mickey Mouse - Experienced Traveler', true, () => ({ value: () => [g.me.hand.length, g.me.deck.length] }), [0, 20], [1, 19]],
        ['Donald Duck - Distracted Traveler', false, () => {
            const [kept, thrown, mine] = [g.hand(PLAIN, g.opp), g.hand(ITEM, g.opp), g.hand(PLAIN)];
            return { picks: [thrown], not: [mine], value: () => zones(kept, thrown, mine) };
        }, [Hand, Hand, Hand], [Hand, Discard, Hand]],
        ['Cruella De Vil - Judgmental Traveler', true, () => {
            const [hurt, whole] = [g.board(BIG, g.opp, { damage: 1 }), g.board(PLAIN, g.opp)];
            return { picks: [hurt], not: [whole], value: () => zones(hurt, whole) };
        }, [Play, Play], [Discard, Play]],
        ['Cinderella - Resourceful Traveler', true, () => {
            const [card] = deckTop(g, g.me, PLAIN);
            card.ready = true;
            return { value: () => card.zone === Inkwell ? ['ink', card.ready] : card.zone };
        }, Deck, ['ink', false]],
        ['Pocahontas - Steadfast Traveler', false, () => {
            const [place, other] = [discard(PLACE), discard(PLAIN)];
            return { picks: [place], not: [other], value: () => zones(place, other) };
        }, [Discard, Discard], [Hand, Discard]],
        ['Goofy - Determined Traveler', true, () => {
            const [place, character] = [g.board(PLACE, g.opp), g.board(BIG, g.opp)];
            return { picks: [place], value: () => [place.damage, character.damage] };
        }, [0, 0], [1, 0]],
    ];

    it.each(rows.flatMap(row => (['played', 'alone', 'declined'] as const)
        .filter(how => how !== 'declined' || row[1]).map(how => [row[0], how, row] as const)))('%s: %s', async (name, how, [, , scene, before, after]) => {
        const traveler = g.board(name);
        await g.play(how === 'alone' ? ITEM : HUNNY);
        const { picks = [], not = [], value } = scene();
        g.asked = [];
        if (how === 'declined') decline(g); else pick(g, ...picks);
        expect(value()).toEqual(before);
        await g.quest(traveler);
        expect(value()).toEqual(how === 'played' ? after : before);
        if (how === 'played' && g.asked.length && not.length) expect(choosable(...not)).toEqual(not.map(() => false));
        if (how === 'alone') expect(g.asked).toEqual([]);
    });

    it('itself is not another character', async () => {
        const mickey = await g.play('Mickey Mouse - Experienced Traveler');
        mickey.turnPlayed = -1;
        await g.quest(mickey);
        expect(g.me.hand.length).toBe(0);
    });

    it('Pluto: until the start of your next turn', async () => {
        const [pluto, target] = [g.board('Pluto - Vigilant Traveler'), g.board(BIG, g.opp)];
        await g.play(HUNNY);
        pick(g, target);
        await g.quest(pluto);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(5);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(6);
    });
});

describe('Daisy Duck - Trendy Traveler', () => {
    it.each([['played', true], ['alone', false], ['declined', false]])('%s: readies another character, which cannot quest', async (how, readied) => {
        const [daisy, other] = [g.board('Daisy Duck - Trendy Traveler'), g.board(PLAIN, g.me, { exerted: true })];
        await g.play(how === 'alone' ? ITEM : HUNNY);
        g.asked = [];
        if (how === 'declined') decline(g); else pick(g, other);
        await g.quest(daisy);
        expect([daisy.ready, other.ready]).toEqual([false, readied]);
        if (!readied) return;
        expect(choosable(daisy)).toEqual([false]);
        await expect(g.quest(other)).rejects.toThrow();
        await g.pass();
        await g.pass();
        await g.quest(other);
    });
});

describe('two cards put into your discard this turn', () => {
    it.each([[1, true, false], [2, true, true], [2, false, false]])('Kida - Discovering the Unknown: %i, %s', async (count, yes, inked) => {
        const kida = g.board('Kida - Discovering the Unknown');
        for (let i = 0; i < count; i++) await g.play(SONG);
        const [card] = deckTop(g, g.me, PLAIN);
        if (yes) pick(g); else decline(g);
        await g.quest(kida);
        expect(card.zone).toBe(inked ? Inkwell : Deck);
        if (inked) expect(card.ready).toBe(false);
    });

    it('Milo Thatch - Courageous Explorer: +1 ◊, in your turn only', async () => {
        const milo = g.board('Milo Thatch - Courageous Explorer');
        const lore = [stat(g, milo, 'lore')];
        for (let i = 0; i < 2; i++) { await g.play(SONG); lore.push(stat(g, milo, 'lore')); }
        await g.pass();
        lore.push(stat(g, milo, 'lore'));
        expect(lore).toEqual([1, 1, 2, 1]);
    });

    it("Milo Thatch - Courageous Explorer: not the opponent's discard, nor the opponent's turn", async () => {
        const milo = g.board('Milo Thatch - Courageous Explorer', g.opp);
        for (let i = 0; i < 2; i++) await g.play(SONG);
        expect(stat(g, milo, 'lore')).toBe(1);
    });
});

describe('whenever this character quests', () => {
    it.each([['plays one', true], ['declined', false]])('Woody - Jungle Guide: draws, then %s with cost 2 or less for free', async (_, yes) => {
        const woody = g.board('Woody - Jungle Guide');
        const [cheap, dear, item] = [g.hand(TOY), g.hand(PLAIN), g.hand(ITEM)];
        const ink = g.me.inkwell.filter((c: any) => c.ready).length;
        if (yes) pick(g, cheap); else decline(g);
        await g.quest(woody);
        expect(g.me.deck.length).toBe(19);
        expect(zones(cheap, dear, item)).toEqual([yes ? Play : Hand, Hand, Hand]);
        expect(choosable(cheap, dear, item)).toEqual([true, false, false]);
        expect(g.me.inkwell.filter((c: any) => c.ready).length).toBe(ink);
    });

    it('Woody - Jungle Guide: the other Toys have +1 ⛉', () => {
        const [woody, toy, plain, theirs] = [g.board('Woody - Jungle Guide'), g.board(TOY), g.board(PLAIN), g.board(TOY, g.opp)];
        expect([woody, toy, plain, theirs].map(c => stat(g, c, 'willpower'))).toEqual([5, 4, 5, 3]);
    });

    it.each([['moves 1', 2, 1, 1], ['no damage', 0, 0, 0]])('Alma Madrigal - Heart of the Family: %s', async (_, damage, left, moved) => {
        const alma = g.board('Alma Madrigal - Heart of the Family');
        const [mine, target] = [g.board(PLAIN, g.me, { damage }), g.board(BIG, g.opp)];
        pick(g, mine, target);
        await g.quest(alma);
        expect([mine.damage, target.damage]).toEqual([left, moved]);
    });

    it("Alma Madrigal - Heart of the Family: from yours to an opponent's only", async () => {
        const alma = g.board('Alma Madrigal - Heart of the Family');
        const [mine, theirs] = [g.board(PLAIN, g.me, { damage: 1 }), g.board(BIG, g.opp, { damage: 1 })];
        pick(g, mine, theirs);
        await g.quest(alma);
        const cards = g.asked.filter(c => offered(c).some(id => [mine, theirs].some(x => x.instanceId === id)));
        expect(cards.map(c => [mine, theirs].map(x => offered(c).includes(x.instanceId)))).toEqual([[true, false], [false, true]]);
    });

    it('Edna Mode - Fashion Designer: your Supers have +1 ◊ this turn', async () => {
        const [edna, mine, other, theirs] = [g.board('Edna Mode - Fashion Designer'), g.board(SUPER), g.board(PLAIN), g.board(SUPER, g.opp)];
        await g.quest(edna);
        expect([mine, other, theirs].map(c => stat(g, c, 'lore'))).toEqual([2, 2, 1]);
        await g.pass();
        expect(stat(g, mine, 'lore')).toBe(1);
    });

    it.each([
        ['played', 'mine'], ['played', 'declined'], ['quests', 'mine'], ['quests', 'place'], ['quests', 'declined'],
    ])('Julieta Madrigal - Caring Baker %s: %s', async (how, whose) => {
        const julieta = how === 'quests' ? g.board('Julieta Madrigal - Caring Baker') : null;
        const [mine, place] = [g.board(PLAIN, g.me, { damage: 2 }), g.board(PLACE, g.me, { damage: 2 })];
        if (whose === 'declined') decline(g); else pick(g, whose === 'mine' ? mine : place);
        if (julieta) await g.quest(julieta); else await g.play('Julieta Madrigal - Caring Baker');
        expect([mine.damage, place.damage]).toEqual([whose === 'mine' ? 1 : 2, whose === 'place' ? 1 : 2]);
    });

    it.each([['played', true], ['quests', true], ['quests', false]])('Isabela Madrigal - Perfectly in Control %s: takes all damage of one of yours: %s', async (how, yes) => {
        const [hurt, theirs] = [g.board(PLAIN, g.me, { damage: 3 }), g.board(BIG, g.opp, { damage: 2 })];
        let isabela = how === 'quests' ? g.board('Isabela Madrigal - Perfectly in Control', g.me, { damage: 1 }) : null;
        const own = isabela ? 1 : 0;
        if (yes) pick(g, hurt); else decline(g);
        if (isabela) await g.quest(isabela); else isabela = await g.play('Isabela Madrigal - Perfectly in Control');
        expect([hurt.damage, isabela.damage, theirs.damage]).toEqual(yes ? [0, 3 + own, 2] : [3, own, 2]);
        if (yes) expect(choosable(theirs)).toEqual([false]);
    });

    it.each([[true, 0], [false, 4]])('Isabela Madrigal - Perfectly in Control: heals herself at the end of your turn: %s', async (yes, left) => {
        const [isabela, other] = [g.board('Isabela Madrigal - Perfectly in Control', g.me, { damage: 4 }), g.board(PLAIN, g.me, { damage: 1 })];
        if (yes) pick(g); else decline(g);
        await g.pass();
        expect([isabela.damage, other.damage]).toEqual([left, 1]);
        isabela.damage = 2;
        await g.pass(); // the end of the opponent's turn
        expect(isabela.damage).toBe(2);
    });
});

describe('challenged or banished', () => {
    it('The Witch - Wily Woodcarver: each opponent loses 1 lore when she is challenged', async () => {
        const [witch, other] = [g.board('The Witch - Wily Woodcarver', g.opp, { exerted: true }), g.board(PLAIN, g.opp, { exerted: true })];
        g.me.lore = g.opp.lore = 3;
        await g.challenge(g.board(PLAIN), other);
        expect([g.me.lore, g.opp.lore]).toEqual([3, 3]);
        await g.challenge(g.board(PLAIN), witch);
        expect([g.me.lore, g.opp.lore]).toEqual([2, 3]);
    });

    it('The Witch - Wily Woodcarver: not when she challenges', async () => {
        const witch = g.board('The Witch - Wily Woodcarver');
        g.opp.lore = 3;
        await g.challenge(witch, g.board(PLAIN, g.opp, { exerted: true }));
        expect(g.opp.lore).toBe(3);
    });

    it.each([['in a challenge', true, Hand], ['in a challenge, declined', false, Discard], ['by an action', true, Discard]])("Will o' the Wisp - Forest Spirit, %s", async (how, yes, zone) => {
        const wisp = g.board("Will o' the Wisp - Forest Spirit");
        if (how === 'by an action') {
            pick(g, wisp);
            await g.play(DRAGON_FIRE, wisp);
        } else {
            if (yes) pick(g); else decline(g);
            await g.challenge(wisp, g.board(BIG, g.opp, { exerted: true }));
        }
        expect(wisp.zone).toBe(zone);
    });

    it.each([['mine', [1, 2]], ['theirs', [0, 3]]])("Pterodactyl Janie Doll - Sid's Toy: lore in your turn only: %s", async (turn, lore) => {
        const doll = g.board("Pterodactyl Janie Doll - Sid's Toy", g.me, { exerted: turn === 'theirs' });
        g.opp.lore = 3;
        const big = g.board(BIG, g.opp, { exerted: turn === 'mine' });
        if (turn === 'mine') await g.challenge(doll, big);
        else { await g.pass(); await g.challenge(big, doll); }
        expect([doll.zone, g.me.lore, g.opp.lore]).toEqual([Discard, ...lore as number[]]);
    });

    it.each([['banished', true], ['returned', true], ['banished', false]])('Gadget Hackwrench - Finder of Lost Parts, %s: takes an item: %s', async (how, yes) => {
        const gadget = g.board('Gadget Hackwrench - Finder of Lost Parts');
        const [item, other] = [discard(ITEM), discard(PLAIN)];
        const left = [gadget, item];
        g.answer = choice => {
            const ids = offered(choice);
            if (ids.includes(gadget.instanceId)) return [gadget.instanceId];
            if (!yes) return ids.includes('no') ? ['no'] : [];
            return ids.includes(item.instanceId) ? [item.instanceId] : ids.includes('yes') ? ['yes'] : undefined;
        };
        await g.play(how === 'banished' ? DRAGON_FIRE : 'Befuddle', gadget);
        expect(zones(...left, other)).toEqual([how === 'banished' ? Discard : Hand, yes ? Hand : Discard, Discard]);
        if (yes) expect(choosable(other)).toEqual([false]);
    });

    it('Babyhead - Leader of Sid\'s Toys: draws when another of yours is banished in your turn', async () => {
        const baby = g.board("Babyhead - Leader of Sid's Toys");
        const [mine, weak, big] = [g.board(HUNNY), g.board(HUNNY, g.me, { exerted: true }), g.board(BIG, g.opp, { exerted: true })];
        await g.challenge(mine, big);
        expect([mine.zone, g.me.hand.length]).toEqual([Discard, 1]);
        await g.challenge(g.board(BIG), g.board(HUNNY, g.opp, { exerted: true })); // theirs
        expect(g.me.hand.length).toBe(1);
        await g.pass();
        weak.ready = false;
        await g.challenge(g.board(BIG, g.opp), weak); // in their turn
        expect([weak.zone, g.me.hand.length, baby.zone]).toEqual([Discard, 1, Play]);
    });

    it.each([['mine falls', true], ['theirs falls', true], ['declined', false], ['by an action', true]])('Mrs. Incredible - Determined Rescuer, %s: readies a Super, which cannot quest', async (how, yes) => {
        g.board('Mrs. Incredible - Determined Rescuer');
        const [hero, plain] = [g.board(SUPER, g.me, { exerted: true }), g.board(PLAIN, g.me, { exerted: true })];
        const big = g.board(BIG, g.opp, { exerted: true });
        if (yes) pick(g, how === 'by an action' ? big : hero, hero); else decline(g);
        if (how === 'by an action') await g.play(DRAGON_FIRE, big);
        else if (how === 'mine falls') await g.challenge(g.board(HUNNY), big);
        else await g.challenge(g.board(BIG), g.board(HUNNY, g.opp, { exerted: true }));
        const readied = yes && how !== 'by an action';
        expect([hero.ready, plain.ready]).toEqual([readied, false]);
        if (!readied) return;
        expect(choosable(plain)).toEqual([false]);
        await expect(g.quest(hero)).rejects.toThrow();
    });
});

describe('whenever you play a card', () => {
    it('Dopey - Drawn to Music: +1 ◊ for a song, once a turn, and he cannot sing', async () => {
        const dopey = g.board('Dopey - Drawn to Music');
        await expect(g.play(SONG, undefined, { singer: dopey })).rejects.toThrow();
        const lore = [stat(g, dopey, 'lore')];
        for (const name of [DRAGON_FIRE, SONG, SONG]) {
            await g.play(name, g.board(HUNNY, g.opp));
            lore.push(stat(g, dopey, 'lore'));
        }
        await g.pass();
        lore.push(stat(g, dopey, 'lore'));
        await g.play(SONG);
        lore.push(stat(g, dopey, 'lore'));
        expect(lore).toEqual([2, 2, 3, 3, 2, 2]);
    });

    it('Lenny - Toy Binoculars: may ready for an action, once a turn', async () => {
        const lenny = g.board('Lenny - Toy Binoculars', g.me, { exerted: true });
        pick(g);
        await g.play(ITEM);
        expect(lenny.ready).toBe(false);
        decline(g);
        await g.play(SONG);
        expect(lenny.ready).toBe(false);
        await g.pass();
        await g.pass();
        pick(g);
        for (const ready of [true, false]) {
            lenny.ready = false;
            await g.play(SONG);
            expect(lenny.ready).toBe(ready);
        }
    });

    it('Norton Nimnul - Misanthropic Genius: -2 ¤ for an item, once a turn', async () => {
        g.board('Norton Nimnul - Misanthropic Genius');
        const [target, mine] = [g.board(BIG, g.opp), g.board(BIG)];
        const strength: number[] = [];
        for (const name of [HUNNY, ITEM, ITEM]) {
            pick(g, target);
            await g.play(name);
            strength.push(stat(g, target, 'strength'));
        }
        expect(choosable(mine)).toEqual([false]);
        await g.pass();
        strength.push(stat(g, target, 'strength'));
        await g.play(ITEM);
        strength.push(stat(g, target, 'strength'));
        expect(strength).toEqual([6, 4, 4, 6, 6]);
    });

    it.each([[SONG, true], [ITEM, true], [PLACE, true], [HUNNY, false], ['Fishbone Quill', false]])('Buzz Lightyear - On the Way: %s for 2 ⬡ or less draws and discards: %s', async (name, draws) => {
        g.board('Buzz Lightyear - On the Way');
        const held = g.hand(PLAIN);
        pick(g, held);
        await g.play(name);
        expect([held.zone, g.me.deck.length, g.me.hand.length]).toEqual(draws ? [Discard, 19, 1] : [Hand, 20, 1]);
    });

    it.each([[HUNNY, 2], [TOY, 2], [PLAIN, 1], [ITEM, 1]])('Buzz Lightyear - On the Way: %s leaves the damaged one with %i damage', async (name, damage) => {
        g.board('Buzz Lightyear - On the Way');
        const [hurt, whole, mine] = [g.board(BIG, g.opp, { damage: 1 }), g.board(BIG, g.opp), g.board(BIG, g.me, { damage: 1 })];
        pick(g, hurt);
        await g.play(name);
        expect([hurt, whole, mine].map(c => c.damage)).toEqual([damage, 0, 1]);
        if (damage === 2 && g.asked.length) expect(choosable(whole, mine)).toEqual([false, false]);
    });

    it.each([[HUNNY, 8], [ITEM, 8], [SONG, 8], [PLAIN, 6]])("Babyhead - Leader of Sid's Toys: %s: %i ¤, this turn", async (name, strength) => {
        g.board("Babyhead - Leader of Sid's Toys");
        const target = g.board(BIG, g.opp);
        pick(g, target, target); // the song chooses too
        await g.play(name);
        expect(stat(g, target, 'strength')).toBe(strength);
        await g.pass();
        expect(stat(g, target, 'strength')).toBe(6);
        await g.play(HUNNY);
        expect(stat(g, target, 'strength')).toBe(6);
    });
});
