import { beforeEach, describe, expect, it } from 'vitest';
import type { CardInstance } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';
import * as t from '../set-13/helpers';
import { FIRE, VILLAIN, choosable, damage, ids, readyInk, strength, testMays } from './helpers';

/** Set 3: cards no other test plays (scripts/unplayed.py). */
const { BIG, EVASIVE, FLOODBORN, HUNNY, ITEM, PLACE, PLAIN, WEAK, Deck, Discard, Hand, Inkwell, Play, canChallenge, decline, deckTop, keywords, offered, pick, resist, stat, top, zones } = t;
const SONG = 'Grab Your Sword'; // cost 5, 2 damage to each opposing character
const BODYGUARD = 'Simba - Protective Cub'; // cost 2, 2 ¤, 3 ⛉, 1 ◊
const RECKLESS = 'Gaston - Arrogant Hunter'; // cost 2, 4 ¤, 2 ⛉
const HYENA = 'Banzai - Gluttonous Predator'; // cost 2, 3 ¤, 2 ⛉
const TITAN = 'Hydros - Ice Titan';

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });
const discard = (name: string, player = g.me) => g.add(player, name, Discard);
const lore = (...cards: CardInstance[]) => cards.map(card => stat(g, card, 'lore'));
/** An opposing character that a challenge banishes. */
const victim = (name = WEAK) => g.board(name, g.opp, { exerted: true, damage: name === WEAK ? 2 : 0 });
const moved = async (card: CardInstance, place = g.board(PLACE)) => { await g.move(card, place); return card; };

describe('"may"', () => testMays(() => g, [
    ['Minnie Mouse - Musical Artist', () => {
        g.board('Minnie Mouse - Musical Artist');
        const a = g.board(BIG, g.me, { damage: 5 });
        return { act: async () => { await g.play(HUNNY); expect(a.damage).toBe(5); await g.play(BODYGUARD); }, picks: [a], value: () => a.damage };
    }, 5, 3],
    ['Tinker Bell - Generous Fairy', () => {
        const [a, item, b, c] = deckTop(g, g.me, PLAIN, ITEM, BIG, WEAK);
        return {
            act: async () => { await g.play('Tinker Bell - Generous Fairy'); expect(offered(g.asked.find(c => offered(c).includes(b.instanceId)))).not.toContain(item.instanceId); expect(g.me.deck.slice(0, 3)).toContain(item); expect(zones(a, c)).toEqual([Deck, Deck]); },
            picks: [b], value: () => b.zone,
        };
    }, Deck, Hand],
    ["Chernabog's Followers - Creatures of Evil", () => {
        const card = g.board("Chernabog's Followers - Creatures of Evil");
        return { act: () => g.quest(card), value: () => [card.zone, g.me.hand.length] };
    }, [Play, 0], [Discard, 1]],
    ['Maleficent - Mistress of All Evil', () => {
        const maleficent = g.board('Maleficent - Mistress of All Evil');
        const [mine, theirs] = [g.board(PLAIN, g.me, { damage: 2 }), g.board(BIG, g.opp)];
        return { act: () => g.quest(maleficent), picks: [mine, theirs], value: () => [g.me.hand.length, ...damage(mine, theirs)] };
    }, [0, 2, 0], [1, 1, 1]],
    ['Mama Odie - Voice of Wisdom', () => {
        const odie = g.board('Mama Odie - Voice of Wisdom');
        const [mine, theirs] = [g.board(PLAIN, g.me, { damage: 3 }), g.board(BIG, g.opp)];
        return { act: () => g.quest(odie), picks: [mine, theirs], only: [theirs], value: () => damage(mine, theirs) };
    }, [3, 0], [1, 2]],
    ["The Queen's Castle - Mirror Chamber", () => {
        const castle = g.board("The Queen's Castle - Mirror Chamber");
        const cards = [g.board(PLAIN), g.board(WEAK)];
        g.board(BIG);
        const before = g.me.deck.length;
        return {
            act: async () => { for (const card of cards) await g.move(card, castle); await g.pass(); await g.pass(); },
            value: () => before - g.me.deck.length - (g.active === g.me && g.asked.length ? 1 : 0), // the draw for the turn
        };
    }, 0, 2],
    ['Helga Sinclair - Femme Fatale', () => {
        const [helga, hurt] = [g.board('Helga Sinclair - Femme Fatale'), g.board(BIG, g.opp, { damage: 1 })];
        g.board(PLAIN, g.opp);
        return { act: () => g.quest(helga), picks: [hurt], only: [hurt], value: () => hurt.damage };
    }, 1, 4],
    ['Kit Cloudkicker - Tough Guy', () => {
        const [weak, strong] = [g.board(HUNNY, g.opp), g.board(PLAIN, g.opp)];
        g.board(WEAK);
        return { act: () => g.play('Kit Cloudkicker - Tough Guy'), picks: [weak], only: [weak], value: () => zones(weak, strong) };
    }, [Play, Play], [Hand, Play]],
    ['Prince Eric - Expert Helmsman', () => {
        const [eric, theirs, strong] = [g.board('Prince Eric - Expert Helmsman'), g.board(BIG, g.opp, { exerted: true }), g.board(PLAIN, g.opp)];
        return { act: async () => { await g.challenge(eric, theirs); expect(eric.zone).toBe(Discard); }, picks: [strong], value: () => zones(theirs, strong) };
    }, [Play, Play], [Play, Discard]],
    ['Sumerian Talisman', () => {
        g.board('Sumerian Talisman');
        const [a, theirs] = [g.board(WEAK), g.board(BIG, g.opp, { exerted: true })];
        return { act: async () => { await g.challenge(a, theirs); expect(a.zone).toBe(Discard); }, value: () => g.me.hand.length };
    }, 0, 1],
    ['Gramma Tala - Keeper of Ancient Stories', () => {
        const [a, b] = deckTop(g, g.me, PLAIN, BIG);
        return { act: async () => { await g.play('Gramma Tala - Keeper of Ancient Stories'); expect(g.me.deck.slice(0, 2)).toContain(a); }, picks: [b], value: () => b.zone };
    }, Deck, Hand],
    ['Scrooge McDuck - Richest Duck in the World', () => {
        const scrooge = g.board('Scrooge McDuck - Richest Duck in the World');
        const [item, character] = [g.hand('Sword of Truth'), g.hand(PLAIN)];
        return { act: () => g.challenge(scrooge, victim()), picks: [item], only: [item], value: () => [...zones(item, character), readyInk(g)] };
    }, [Hand, Hand, 30], [Play, Hand, 30]],
    ['Tinker Bell - Very Clever Fairy', () => {
        g.board('Tinker Bell - Very Clever Fairy');
        const flower = g.board('Magic Golden Flower');
        const hurt = g.board(BIG, g.me, { damage: 3 });
        return { act: async () => { await g.use(flower, hurt); expect(hurt.damage).toBeLessThanOrEqual(3); }, picks: [hurt], value: () => flower.zone === Inkwell ? ['ink', flower.ready] : 'not ink' };
    }, 'not ink', ['ink', false]],
    ['Bernard - Brand-New Agent', () => {
        const [bernard, other] = [g.board('Bernard - Brand-New Agent', g.me, { exerted: true }), g.board(PLAIN, g.me, { exerted: true })];
        g.board(BIG, g.opp, { exerted: true });
        return { act: () => g.pass(), picks: [other], only: [other], value: () => [other.ready, bernard.ready] };
    }, [false, false], [true, false]],
    ['Pyros - Lava Titan', () => {
        const [pyros, other] = [g.board('Pyros - Lava Titan'), g.board(PLAIN, g.me, { exerted: true })];
        return { act: () => g.challenge(pyros, victim()), picks: [other], value: () => other.ready };
    }, false, true],
    ['Robin Hood - Champion of Sherwood (banished)', () => {
        const [robin, theirs] = [g.board('Robin Hood - Champion of Sherwood', g.me, { damage: 5 }), g.board(BIG, g.opp, { exerted: true })];
        return { act: () => g.challenge(robin, theirs), value: () => g.me.hand.length };
    }, 0, 1],
]));

describe('at a location', () => {
    it.each([['Magic Broom - The Big Sweeper', 'strength', 2], ['Milo Thatch - Spirited Scholar', 'strength', 2], ['Minnie Mouse - Funky Spelunker', 'strength', 2], ['Zazu - Steward of the Pride Lands', 'lore', 1]] as const)(
        '%s: %s +%i', async (name, which, bonus) => {
            const card = g.board(name);
            const before = stat(g, card, which);
            await moved(card);
            expect(stat(g, card, which)).toBe(before + bonus);
        });

    it('Stitch - Covert Agent: Ward', async () => {
        const stitch = g.board('Stitch - Covert Agent');
        expect(keywords(g, stitch)).not.toContain('ward');
        await moved(stitch);
        expect(keywords(g, stitch)).toContain('ward');
    });

    it("Kuzco's Palace - Home of the Emperor: the challenger is banished too, but only if the character is", async () => {
        const palace = g.board("Kuzco's Palace - Home of the Emperor");
        const [weak, strong] = [g.board(WEAK), g.board(BIG)];
        await g.move(weak, palace); await g.move(strong, palace);
        const [a, b] = [g.board('Li Shang - Valiant Leader', g.opp, { damage: 0 }), g.board(PLAIN, g.opp)];
        strong.ready = weak.ready = false;
        await g.pass();
        weak.ready = strong.ready = false;
        await g.challenge(a, weak);
        expect(zones(weak, a)).toEqual([Discard, Discard]);
        b.damage = 0;
        const c = g.board(WEAK, g.opp);
        c.willpower = 20;
        await g.challenge(c, strong);
        expect(strong.zone).toBe(Play);
    });

    it("Belle's House - Maurice's Workshop: items cost 1 less with a character here", async () => {
        const house = g.board("Belle's House - Maurice's Workshop");
        const [item, other, mine] = [g.hand('Sword of Truth'), g.hand(PLAIN), g.board(WEAK)];
        expect(g.cost(item)).toBe(4);
        await g.move(mine, house);
        expect([g.cost(item), g.cost(other)]).toEqual([3, 4]);
    });
});

describe('costs', () => {
    it('Heart of Atlantis: the next character, 2 less', async () => {
        const [heart, character, item] = [g.board('Heart of Atlantis'), g.hand(BIG), g.hand('Sword of Truth')];
        await g.use(heart);
        expect([g.cost(character), g.cost(item)]).toEqual([4, 4]);
        await g.play(PLAIN);
        expect([g.cost(character), readyInk(g)]).toEqual([6, 28]);
    });
    it("Scrooge's Top Hat: the next item, 1 less", async () => {
        const [hat, character, item] = [g.board("Scrooge's Top Hat"), g.hand(BIG), g.hand('Sword of Truth')];
        await g.use(hat);
        expect([g.cost(character), g.cost(item)]).toEqual([6, 3]);
        await g.play(ITEM);
        expect([g.cost(item), readyInk(g)]).toEqual([4, 30]);
    });
    it('Slightly - Lost Boy: 1 less with a Peter Pan of yours', () => {
        const slightly = g.hand('Slightly - Lost Boy');
        g.board('Peter Pan - Never Landing', g.opp);
        expect(g.cost(slightly)).toBe(4);
        g.board('Peter Pan - Never Landing');
        expect(g.cost(slightly)).toBe(3);
    });
    it('Mickey Mouse - Trumpeter: ⟳ and 2 ⬡, a character for free', async () => {
        const [mickey, big, item] = [g.board('Mickey Mouse - Trumpeter'), g.hand(FLOODBORN), g.hand(ITEM)];
        pick(g, item, big);
        await g.use(mickey);
        expect([...zones(big, item), mickey.ready, readyInk(g)]).toEqual([Play, Hand, false, 28]);
    });
});

describe('¤, ◊ and keywords', () => {
    it('Kida - Protector of Atlantis: all characters -3 ¤ until the start of your next turn', async () => {
        const cards = [g.board(BIG), g.board(BIG, g.opp), g.board(WEAK, g.opp)];
        const kida = await g.play('Kida - Protector of Atlantis');
        expect(strength(g, ...cards, kida)).toEqual([3, 3, -2, 0].map(n => Math.max(n, strength(g, cards[2])[0] < 0 ? -2 : 0)));
        await g.pass();
        expect(strength(g, cards[0], cards[1])).toEqual([3, 3]);
        await g.pass();
        expect(strength(g, cards[0], cards[1])).toEqual([6, 6]);
    });
    it('Queen of Hearts - Wonderland Empress: your other Villains +1 ◊ this turn', async () => {
        const [queen, villain, other, theirs] = [g.board('Queen of Hearts - Wonderland Empress'), g.board(VILLAIN), g.board(WEAK), g.board(VILLAIN, g.opp)];
        await g.quest(queen);
        expect(lore(queen, villain, other, theirs)).toEqual([1, 2, 1, 1]);
        await g.pass();
        expect(lore(villain)).toEqual([1]);
    });
    it('Trigger - Not-So-Sharp Shooter: your Nutsy +1 ◊', () => {
        g.board('Trigger - Not-So-Sharp Shooter');
        expect(lore(g.board('Nutsy - Vulture Henchman'), g.board(WEAK), g.board('Nutsy - Vulture Henchman', g.opp))).toEqual([2, 1, 1]);
    });
    it('Razoul - Palace Guard: +2 ¤ without damage', async () => {
        const razoul = g.board('Razoul - Palace Guard');
        expect(strength(g, razoul)).toEqual([3]);
        await g.play(FIRE, razoul);
        expect(strength(g, razoul)).toEqual([1]);
    });
    it('Little John - Resourceful Outlaw, exerted: your Bodyguards Resist +1 and +1 ◊', () => {
        const john = g.board('Little John - Resourceful Outlaw');
        const cards = [g.board(BODYGUARD), g.board(PLAIN), g.board(BODYGUARD, g.opp)];
        const now = () => cards.map(card => [resist(g, card), stat(g, card, 'lore')]);
        expect(now()).toEqual([[0, 1], [0, 2], [0, 1]]);
        john.ready = false;
        expect(now()).toEqual([[1, 2], [0, 2], [0, 1]]);
    });
    it('Lythos - Rock Titan: Resist +2 this turn', async () => {
        const [lythos, mine] = [g.board('Lythos - Rock Titan'), g.board(PLAIN)];
        pick(g, mine);
        await g.use(lythos);
        expect([resist(g, mine), resist(g, lythos), lythos.ready]).toEqual([2, 2, false]);
        await g.pass();
        expect(resist(g, mine)).toBe(0);
    });
    it('Ariel - Adventurous Collector: a song gives a character of yours Evasive until your next turn', async () => {
        g.board('Ariel - Adventurous Collector');
        const [mine, theirs] = [g.board(PLAIN), g.board(BIG, g.opp)];
        pick(g, theirs, mine);
        await g.play(FIRE, theirs);
        expect(keywords(g, mine)).not.toContain('evasive');
        pick(g, theirs, mine);
        await g.play(SONG);
        expect(keywords(g, mine)).toContain('evasive');
        expect(keywords(g, theirs)).not.toContain('evasive');
        await g.pass();
        expect(keywords(g, mine)).toContain('evasive');
        await g.pass();
        expect(keywords(g, mine)).not.toContain('evasive');
    });
    it('Scrooge McDuck - Richest Duck in the World: Evasive in your turn', async () => {
        const scrooge = g.board('Scrooge McDuck - Richest Duck in the World');
        expect(await canChallenge(g, scrooge, g.board(EVASIVE, g.opp, { exerted: true }))).toBe(true);
        decline(g);
        await g.pass();
        expect(keywords(g, scrooge)).not.toContain('evasive');
    });
});

describe('damage and healing', () => {
    it('Pluto - Determined Defender: at the start of your turn only', async () => {
        const pluto = g.board('Pluto - Determined Defender', g.me, { damage: 5 });
        await g.pass();
        expect(pluto.damage).toBe(5);
        await g.pass();
        expect(pluto.damage).toBe(2);
    });
    it("Quick Patch and Wildcat's Wrench: a location", async () => {
        const [place, mine, wrench] = [g.board(PLACE, g.me, { damage: 3 }), g.board(BIG, g.me, { damage: 3 }), g.board("Wildcat's Wrench")];
        pick(g, mine, place);
        await g.use(wrench);
        expect([...damage(place, mine), wrench.ready]).toEqual([1, 3, false]);
        place.damage = 3;
        pick(g, mine, place);
        await g.play('Quick Patch');
        expect(damage(place, mine)).toEqual([0, 3]);
    });
    it('Repair: a location or a character of yours', async () => {
        const [place, mine, theirs] = [g.board(PLACE, g.me, { damage: 3 }), g.board(BIG, g.me, { damage: 4 }), g.board(BIG, g.opp, { damage: 4 })];
        pick(g, theirs, mine);
        await g.play('Repair');
        expect(damage(place, mine, theirs)).toEqual([3, 1, 4]);
        pick(g, place);
        await g.play('Repair');
        expect(damage(place, mine)).toEqual([0, 1]);
    });
    it('Rafiki - Mystical Fighter: no damage from challenging a Hyena', async () => {
        const [rafiki, other] = [g.board('Rafiki - Mystical Fighter'), g.board('Rafiki - Mystical Fighter')];
        await g.challenge(rafiki, victim(HYENA));
        expect([rafiki.zone, rafiki.damage]).toEqual([Play, 0]);
        await g.challenge(other, victim(HUNNY));
        expect(other.zone).toBe(Discard);
    });
    it('Hydra - Deadly Serpent: as much to an opposing character', async () => {
        const [hydra, theirs, mine] = [g.board('Hydra - Deadly Serpent'), g.board(BIG, g.opp), g.board(BIG)];
        g.answer = choice => [hydra, theirs].map(c => c.instanceId).filter(id => offered(choice).includes(id) && (id !== hydra.instanceId || !hydra.damage)).slice(0, 1);
        await g.play(FIRE, hydra);
        expect(damage(hydra, theirs, mine)).toEqual([2, 2, 0]);
        expect(choosable(g)).toEqual(ids(theirs));
    });
    it.each([['And Then Along Came Zeus', 5], ['Ba-Boom!', 2]])('%s: %i to a character or location', async (name, amount) => {
        const [big, place] = [g.board(BIG, g.opp), g.board("Kuzco's Palace - Home of the Emperor", g.opp)];
        pick(g, big);
        await g.play(name);
        pick(g, place);
        await g.play(name);
        expect(damage(big, place)).toEqual([amount, amount]);
    });
});

describe('banishing and returning', () => {
    it.each(['Wildcat - Mechanic', 'Has Set My Heaaaaaaart...'])('%s: an item', async name => {
        const [item, character] = [g.board(ITEM, g.opp), g.board(WEAK, g.opp)];
        pick(g, character, item);
        if (name === 'Wildcat - Mechanic') await g.use(g.board(name)); else await g.play(name);
        expect(zones(item, character)).toEqual([Discard, Play]);
    });
    it('Madame Medusa - The Boss: an opposing character with 3 ¤ or less', async () => {
        const [strong, weak, mine] = [g.board(BIG, g.opp), g.board(PLAIN, g.opp), g.board(WEAK)];
        pick(g, mine, strong, weak);
        await g.play('Madame Medusa - The Boss');
        expect(zones(strong, weak, mine)).toEqual([Play, Discard, Play]);
    });
    it('Divebomb: a Reckless one of yours for one with less ¤', async () => {
        const [reckless, other, weaker, stronger] = [g.board(RECKLESS), g.board(PLAIN), g.board(PLAIN, g.opp), g.board(BIG, g.opp)];
        pick(g, reckless, stronger, weaker);
        await g.play('Divebomb');
        expect(zones(reckless, other, weaker, stronger)).toEqual([Discard, Play, Discard, Play]);
    });
    it('Milo Thatch - King of Atlantis, banished: all opposing characters go to the hand', async () => {
        const milo = g.board('Milo Thatch - King of Atlantis');
        const cards = [g.board(BIG, g.opp), g.board(WEAK, g.opp), g.board(WEAK), g.board(ITEM, g.opp), g.board(PLACE, g.opp)];
        await g.play('Dragon Fire', milo);
        expect(zones(milo, ...cards)).toEqual([Discard, Hand, Hand, Play, Play, Play]);
    });
    it("Magica De Spell - Thieving Sorceress: an item that costs no more than her ¤", async () => {
        const [magica, dear, cheap] = [g.board('Magica De Spell - Thieving Sorceress'), g.board('Sword of Truth', g.opp), g.board('Plasma Blaster', g.opp)]; // 4 and 3
        pick(g, dear, cheap);
        await g.use(magica);
        expect([...zones(dear, cheap), g.opp.hand.length, magica.ready]).toEqual([Play, Hand, 1, false]);
        await g.play("He's Got a Sword!", magica);
        magica.ready = true;
        pick(g, dear);
        await g.use(magica);
        expect(dear.zone).toBe(Hand);
    });
    it('Robin Hood - Champion of Sherwood: 2 lore for a character banished in a challenge', async () => {
        await g.challenge(g.board('Robin Hood - Champion of Sherwood'), victim());
        expect(g.me.lore).toBe(2);
    });
});

describe('exerting and readying', () => {
    it('Hydros - Ice Titan', async () => {
        const [hydros, theirs] = [g.board(TITAN), g.board(BIG, g.opp)];
        pick(g, theirs);
        await g.use(hydros);
        expect([theirs.ready, hydros.ready]).toEqual([false, false]);
    });
    it('Alice - Tea Alchemist: and all with the same name', async () => {
        const alice = g.board('Alice - Tea Alchemist');
        const cards = [g.board(PLAIN, g.opp), g.board('Mickey Mouse - Trumpeter', g.opp), g.board(BIG, g.opp), g.board(PLAIN)];
        pick(g, cards[0]);
        await g.use(alice);
        expect(cards.map(card => card.ready)).toEqual([false, false, true, true]);
    });
    it('Hades - Hotheaded Ruler: your Titans', async () => {
        const hades = g.board('Hades - Hotheaded Ruler');
        const cards = [g.board(TITAN, g.me, { exerted: true }), g.board('Pyros - Lava Titan', g.me, { exerted: true }), g.board(PLAIN, g.me, { exerted: true }), g.board(TITAN, g.opp, { exerted: true })];
        await g.use(hades);
        expect([hades, ...cards].map(card => card.ready)).toEqual([false, true, true, false, false]);
    });
    it('Audrey Ramirez - The Engineer: one of your items', async () => {
        const [audrey, mine, theirs, character] = [g.board('Audrey Ramirez - The Engineer'), g.board(ITEM, g.me, { exerted: true }), g.board(ITEM, g.opp, { exerted: true }), g.board(PLAIN, g.me, { exerted: true })];
        pick(g, theirs, character, mine);
        await g.quest(audrey);
        expect([mine, theirs, character].map(card => card.ready)).toEqual([true, false, false]);
    });
});

describe('the deck, the discard and lore', () => {
    it('Jafar - Lamp Thief: one on top, the other on the bottom', async () => {
        const [a, b] = deckTop(g, g.me, PLAIN, BIG);
        pick(g, b);
        await g.play('Jafar - Lamp Thief');
        expect([top(g.me).instanceId, g.me.deck[0].instanceId]).toEqual([b.instanceId, a.instanceId]);
    });
    it('Gyro Gearloose - Gadget Whiz: an item from your discard on top', async () => {
        const [gyro, item, other] = [g.board('Gyro Gearloose - Gadget Whiz'), discard(ITEM), discard(PLAIN)];
        pick(g, other, item);
        await g.use(gyro);
        expect([top(g.me).instanceId, other.zone, gyro.ready]).toEqual([item.instanceId, Discard, false]);
    });
    it('Magica De Spell - The Midas Touch: the cost of one of your items', async () => {
        const [magica, cheap, dear] = [g.board('Magica De Spell - The Midas Touch'), g.board(ITEM), g.board('Sword of Truth')];
        g.board('Sword of Truth', g.opp);
        pick(g, dear);
        await g.quest(magica);
        expect([g.me.lore, ...zones(cheap, dear)]).toEqual([4, Play, Play]);
    });
    it("Cursed Merfolk - Ursula's Handiwork, challenged: each opponent discards", async () => {
        const [merfolk, attacker] = [g.board("Cursed Merfolk - Ursula's Handiwork", g.me, { exerted: true }), g.board(WEAK, g.opp)];
        const [mine, kept, thrown] = [g.hand(PLAIN), g.hand(PLAIN, g.opp), g.hand(ITEM, g.opp)];
        await g.pass();
        pick(g, thrown);
        await g.challenge(attacker, merfolk);
        expect(zones(mine, kept, thrown)).toEqual([Hand, Hand, Discard]);
    });
});
