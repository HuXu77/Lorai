import { beforeEach, describe, expect, it } from 'vitest';
import type { CardInstance } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';
import * as t from '../set-13/helpers';

/** Set 11: what happens when a character or an item is played, and when it leaves play. */
const { BIG, EVASIVE, HUNNY, ITEM, PLACE, PLAIN, SONG, WEAK, Deck, Discard, Hand, Play, canChallenge, decline, deckTop, keywords, offered, pick, stat, zones } = t;
const DRAGON_FIRE = 'Dragon Fire'; // cost 5, banish chosen character
const DETECTIVE = 'Basil - Perceptive Investigator'; // cost 4

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });
const discard = (name: string, player = g.me) => g.add(player, name, Discard);
const spent = () => g.me.inkwell.filter((c: any) => !c.ready).length;
const choosable = (...cards: CardInstance[]) =>
    cards.map(card => g.asked.some(c => offered(c).includes(card.instanceId)));

describe('when you play this character', () => {
    /** What is chosen, what may not be, and what changes. */
    type Scene = { picks?: CardInstance[]; not?: CardInstance[]; value: () => unknown };
    const rows: [name: string, may: boolean, scene: () => Scene, before: unknown, after: unknown][] = [
        ['Pumbaa - Winter Warthog', false, () => {
            const [kept, thrown, mine] = [g.hand(PLAIN, g.opp), g.hand(ITEM, g.opp), g.hand(PLAIN)];
            return { picks: [thrown], not: [mine], value: () => zones(kept, thrown, mine) };
        }, [Hand, Hand, Hand], [Hand, Discard, Hand]],
        ['Fangmeyer - Icy Officer', true, () => {
            const [detective, other, theirs] = [discard(DETECTIVE), discard(PLAIN), discard(DETECTIVE, g.opp)];
            return { picks: [detective], not: [other, theirs], value: () => zones(detective, other, theirs) };
        }, [Discard, Discard, Discard], [Hand, Discard, Discard]],
        ['Timon - Snowball Swiper', false, () => {
            const [character, kept, thrown, mine] = [g.hand(PLAIN, g.opp), g.hand(SONG, g.opp), g.hand(ITEM, g.opp), g.hand(ITEM)];
            return { picks: [thrown], not: [character, mine], value: () => zones(character, kept, thrown, mine) };
        }, [Hand, Hand, Hand, Hand], [Hand, Hand, Discard, Hand]],
        ['Simba - Playful Pouncer', false, () => {
            const [target, mine] = [g.board(BIG, g.opp), g.board(BIG)];
            return { picks: [target], not: [mine], value: () => stat(g, target, 'strength') };
        }, 6, 4],
        ['Nala - Romping in the Snow', false, () => {
            const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
            return { picks: [mine], not: [theirs], value: () => keywords(g, mine) };
        }, [], ['evasive']],
        ...([HUNNY, ITEM, PLACE] as const).map(kind => ['Tigger - Bouncing All the Way', true, () => {
            const [target, dear] = [g.board(kind, g.opp), g.board(PLAIN, g.opp)];
            return { picks: [target], not: [dear], value: () => [target.zone, g.opp.hand.includes(target)] };
        }, [Play, false], [Hand, true]] as [string, boolean, () => Scene, unknown, unknown]),
        ['Isis Vanderchill - Ice Queen of St. Canard', false, () => {
            const [target, mine] = [g.board(BIG, g.opp), g.board(BIG)];
            return { picks: [target], not: [mine], value: () => [target.ready, mine.ready] };
        }, [true, true], [false, true]],
        ['Flit - Reflective Hummingbird', false, () => {
            const [from, to] = [g.board(PLAIN, g.me, { damage: 2 }), g.board(BIG, g.opp)];
            return { picks: [from, to], value: () => [from.damage, to.damage] };
        }, [2, 0], [1, 1]],
        ['Anna - Little Sister', true, () => {
            const card = discard(PLAIN, g.opp);
            return { picks: [card], value: () => [card.zone, g.opp.deck[0] === card] };
        }, [Discard, false], [Deck, true]],
        ['Anna - Little Sister', true, () => {
            const card = discard(PLAIN);
            return { picks: [card], value: () => [card.zone, g.me.deck[0] === card] };
        }, [Discard, false], [Deck, true]],
        ['Witches of Morva - Orddu, Orwen, and Orgoch', true, () => {
            const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
            return { picks: [mine], not: [theirs], value: () => [mine.zone, g.me.lore] };
        }, [Play, 0], [Hand, 1]],
        ['Boomer - Has the Beak', true, () => {
            const [hurt, whole] = [g.board(BIG, g.opp, { damage: 1 }), g.board(BIG, g.opp)];
            return { picks: [hurt], not: [whole], value: () => [hurt.ready, whole.ready] };
        }, [true, true], [false, true]],
        ['Mushu - Sneaky Dragon', false, () => {
            const [target, other] = [g.board(BIG, g.opp), g.board(BIG, g.opp)];
            return { picks: [target], value: () => [target.damage, other.damage] };
        }, [0, 0], [2, 0]],
        ["Goofy - Marley's Clumsy Spirit", true, () => {
            const target = g.board(PLAIN, g.me, { exerted: true });
            return { picks: [target], value: () => target.ready };
        }, false, true],
        ['Olaf - Snowman of Action', false, () => {
            g.me.lore = g.opp.lore = 3;
            return { value: () => [g.me.lore, g.opp.lore] };
        }, [3, 3], [3, 1]],
        ['Elsa - Ice Artisan', true, () => {
            const [weak, strong] = [g.board(PLAIN, g.opp), g.board(BIG, g.opp)];
            return { picks: [weak], not: [strong], value: () => [weak.ready, strong.ready] };
        }, [true, true], [false, true]],
        ["Gantu - Hamsterviel's Accomplice", false, () => {
            const [kept, thrown, theirs] = [g.hand(PLAIN), g.hand(ITEM), g.hand(ITEM, g.opp)];
            return { picks: [thrown], not: [theirs], value: () => zones(kept, thrown, theirs) };
        }, [Hand, Hand, Hand], [Hand, Discard, Hand]],
        ['Winnie the Pooh - Hungry Bear', true, () => {
            const [item, other, theirs] = [discard(ITEM), discard(PLAIN), discard(ITEM, g.opp)];
            return { picks: [item], not: [other, theirs], value: () => zones(item, other, theirs) };
        }, [Discard, Discard, Discard], [Hand, Discard, Discard]],
        ['Gosalyn Mallard - Curious Child', true, () => {
            const [other, item, , , fifth] = deckTop(g, g.me, PLAIN, ITEM, PLAIN, PLAIN, ITEM);
            return { picks: [item], not: [fifth], value: () => [item.zone, other.zone, fifth.zone] };
        }, [Deck, Deck, Deck], [Hand, Deck, Deck]],
        ['Infra-Pink Ultra Scan Specs', false, () => {
            const thrown = g.hand(PLAIN);
            return { picks: [thrown], value: () => [thrown.zone, g.me.hand.length, g.me.deck.length] };
        }, [Hand, 1, 20], [Discard, 1, 19]],
        ['Mickey Mouse - Snowboard Ace', false, () => {
            const [kept, thrown, mine] = [g.hand(PLAIN, g.opp), g.hand(ITEM, g.opp), g.hand(PLAIN)];
            return { picks: [thrown], not: [mine], value: () => zones(kept, thrown, mine) };
        }, [Hand, Hand, Hand], [Hand, Discard, Hand]],
    ];

    it.each(rows.flatMap((row, i) => [true, false].filter(yes => yes || row[1]).map(yes => [row[0], yes, i, row] as const)))('%s: %s (%i)', async (name, yes, _, [, , scene, before, after]) => {
        const { picks = [], not = [], value } = scene();
        if (yes) pick(g, ...picks); else decline(g);
        expect(value()).toEqual(before);
        await g.play(name);
        expect(value()).toEqual(yes ? after : before);
        if (yes) expect(choosable(...not)).toEqual(not.map(() => false));
    });

    it.each([['Pumbaa - Winter Warthog', 'opp'], ['Mickey Mouse - Snowboard Ace', 'opp'], ['Timon - Snowball Swiper', 'me']] as const)('%s: %s chooses the discarded card', async (name, who) => {
        const cards = [g.hand(SONG, g.opp), g.hand(ITEM, g.opp)];
        pick(g, cards[1]);
        await g.play(name);
        expect(g.asked.find(c => offered(c).includes(cards[1].instanceId)).playerId).toBe(g[who].id);
    });

    it('Simba - Playful Pouncer and Nala - Romping in the Snow: until the start of your next turn', async () => {
        const [target, mine] = [g.board(BIG, g.opp), g.board(PLAIN, g.me, { exerted: true })];
        pick(g, target, mine);
        await g.play('Simba - Playful Pouncer');
        await g.play('Nala - Romping in the Snow');
        await g.pass();
        expect([stat(g, target, 'strength'), keywords(g, mine)]).toEqual([4, ['evasive']]);
        expect(await canChallenge(g, target, mine)).toBe(false);
        expect(await canChallenge(g, g.board(EVASIVE, g.opp), mine)).toBe(true);
        await g.pass();
        expect([stat(g, target, 'strength'), keywords(g, mine)]).toEqual([6, []]);
    });

    it('Flit - Reflective Hummingbird: nothing to move', async () => {
        const [from, to] = [g.board(PLAIN), g.board(BIG, g.opp)];
        pick(g, from, to);
        await g.play('Flit - Reflective Hummingbird');
        expect([from.damage, to.damage]).toEqual([0, 0]);
    });

    it('Witches of Morva: alone they return nothing, not themselves, and gain no lore', async () => {
        pick(g);
        const witches = await g.play('Witches of Morva - Orddu, Orwen, and Orgoch');
        expect([witches.zone, g.me.lore, ...choosable(witches)]).toEqual([Play, 0, false]);
    });

    it("Goofy - Marley's Clumsy Spirit: the readied character cannot quest this turn", async () => {
        const [target, other] = [g.board(PLAIN, g.me, { exerted: true }), g.board(PLAIN)];
        pick(g, target);
        await g.play("Goofy - Marley's Clumsy Spirit");
        await expect(g.quest(target)).rejects.toThrow();
        await g.quest(other);
        await g.pass();
        await g.pass();
        await g.quest(target);
    });

    it('Gosalyn Mallard - Curious Child: the rest go on the bottom', async () => {
        const cards = deckTop(g, g.me, PLAIN, ITEM, WEAK, BIG, HUNNY);
        pick(g, cards[1]);
        await g.play('Gosalyn Mallard - Curious Child');
        expect(offered(g.asked.find(c => offered(c).includes(cards[1].instanceId)))).toEqual([cards[1].instanceId]);
        expect(t.top(g.me)).toBe(cards[4]);
        expect(new Set(g.me.deck.slice(0, 3))).toEqual(new Set([cards[0], cards[2], cards[3]]));
    });

    it.each(['me', 'opp'] as const)('Copper - Hound Pup: the hand of %s is revealed', async who => {
        const [mine, theirs] = [g.hand(PLAIN), g.hand(PLAIN, g.opp)];
        g.answer = choice => offered(choice).filter(id => id === g[who].id);
        await g.play('Copper - Hound Pup');
        expect([mine, theirs].map(c => !!(c as any).revealed)).toEqual([who === 'me', who === 'opp']);
    });

    it.each([DRAGON_FIRE, 'Befuddle'])('Mickey Mouse - Snowboard Ace: leaves play by %s', async name => {
        const ace = g.board('Mickey Mouse - Snowboard Ace');
        const [kept, thrown, mine] = [g.hand(PLAIN, g.opp), g.hand(ITEM, g.opp), g.hand(PLAIN)];
        ace.cost = 2; // for Befuddle
        pick(g, ace, thrown);
        await g.play(name);
        expect(zones(ace, kept, thrown, mine)).toEqual([name === DRAGON_FIRE ? Discard : Hand, Hand, Discard, Hand]);
    });

    it.each([[true, PLACE], [false, PLACE], [true, ITEM]])('Elsa - Ice Artisan: whenever you play a location: %s, %s', async (yes, name) => {
        const elsa = g.board('Elsa - Ice Artisan');
        const [weak, strong] = [g.board(PLAIN, g.opp), g.board(BIG, g.opp)];
        for (const player of ['me', 'opp']) {
            weak.ready = true;
            g.asked = [];
            if (yes) pick(g, weak); else decline(g);
            await g.play(name);
            const fires = player === 'me' && name === PLACE;
            expect([weak.ready, strong.ready, elsa.ready]).toEqual([!(yes && fires), true, true]);
            if (fires) expect(choosable(weak, strong)).toEqual([true, false]);
            await g.pass();
        }
    });

    it('Elsa - Ice Artisan: +3 ◊ at a location', async () => {
        const [elsa, place] = [g.board('Elsa - Ice Artisan'), g.board(PLACE)];
        expect(stat(g, elsa, 'lore')).toBe(1);
        await g.move(elsa, place);
        expect(stat(g, elsa, 'lore')).toBe(4);
    });

    it('Fa Zhou - Honorable Warrior enters with 2 damage, Hidden Trap exerted', async () => {
        const zhou = await g.play('Fa Zhou - Honorable Warrior');
        const trap = await g.play('Hidden Trap');
        expect([zhou.damage, trap.ready]).toEqual([2, false]);
    });
});

describe('when this character is banished', () => {
    it.each([[true, Play], [false, Hand]])('Duke Weaselton - Surly Crook: plays one for free: %s', async (yes, zone) => {
        const duke = g.board('Duke Weaselton - Surly Crook');
        const [cheap, dear, item] = [g.hand('Nani - No Worries'), g.hand(PLAIN), g.hand(ITEM)];
        g.answer = choice => offered(choice).includes(duke.instanceId) ? [duke.instanceId]
            : !yes ? (offered(choice).includes('no') ? ['no'] : []) : offered(choice).includes(cheap.instanceId) ? [cheap.instanceId] : ['yes'];
        await g.play(DRAGON_FIRE);
        expect([...zones(duke, cheap, dear, item), spent()]).toEqual([Discard, zone, Hand, Hand, 5]);
        if (yes) expect(choosable(dear, item)).toEqual([false, false]);
    });

    it.each([0, 1, 3])('Wreck-It Ralph - Raging Wrecker with %i cards under him banishes those with his ¤ or less', async under => {
        const ralph = g.board('Wreck-It Ralph - Raging Wrecker');
        const others = [g.board(HUNNY), g.board(PLAIN, g.opp), g.board('Elsa - Queen Regent', g.opp), g.board(BIG, g.opp)];
        for (let i = 0; i < under; i++) { await g.use(ralph); await g.pass(); await g.pass(); }
        expect(stat(g, ralph, 'strength')).toBe(3 + under);
        pick(g, ralph);
        await g.play(DRAGON_FIRE);
        expect(ralph.zone).toBe(Discard);
        expect(zones(...others)).toEqual([2, 3, 4, 6].map(strength => strength <= 3 + under ? Discard : Play));
    });

    it('Wreck-It Ralph - Raging Wrecker: in a challenge, with the ¤ of an effect this turn', async () => {
        const ralph = g.board('Wreck-It Ralph - Raging Wrecker');
        const [target, four, six] = [g.board(BIG, g.opp, { exerted: true }), g.board('Elsa - Queen Regent', g.opp), g.board(BIG, g.opp)];
        pick(g, ralph);
        await g.play('Force of a Great Typhoon');
        await g.challenge(ralph, target);
        expect(zones(ralph, target, four, six)).toEqual([Discard, Discard, Discard, Discard]);
    });
});
