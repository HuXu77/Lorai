import { beforeEach, describe, expect, it } from 'vitest';
import type { CardInstance } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';
import * as t from '../set-13/helpers';

/** Set 1, and set 2 up to Jiminy Cricket - Pinocchio's Conscience: cards no other test plays (scripts/unplayed.py). */
const { BIG, FLOODBORN, HUNNY, ITEM, PLACE, PLAIN, WEAK, Deck, Discard, Hand, Play, canChallenge, decline, deckTop, keywords, offered, pick, stat, top, zones } = t;
const FIRE = 'Fire the Cannons!'; // action, cost 1, 2 damage to chosen character
const VILLAIN = 'Captain Hook - Forceful Duelist'; // cost 1, 1 ¤, 2 ⛉, Challenger +2
const DEAR = 'Be Prepared'; // action, cost 7, banish all characters

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });
const discard = (name: string, player = g.me) => g.add(player, name, Discard);
/** The cards offered by the last question that had cards. */
const choosable = () => offered([...g.asked].reverse().find(c => offered(c).some(id => !['yes', 'no'].includes(id))));
const ids = (...cards: CardInstance[]) => cards.map(card => card.instanceId).sort();
const strength = (...cards: CardInstance[]) => cards.map(card => stat(g, card, 'strength'));
const damage = (...cards: CardInstance[]) => cards.map(card => card.damage);
const canQuest = (card: CardInstance) => g.quest(card).then(() => true, () => false);

/** Everything that says "may": what happens, what is measured, and the measure before, after yes and after no. */
type Scene = { act: () => Promise<unknown>; picks?: CardInstance[]; only?: CardInstance[]; value: () => unknown };
const may: [name: string, scene: () => Scene, before: unknown, yes: unknown][] = [
    ['Timon - Grub Rustler', () => {
        const [a, b] = [g.board(PLAIN, g.me, { damage: 3 }), g.board(BIG, g.opp, { damage: 2 })];
        return { act: () => g.play('Timon - Grub Rustler'), picks: [b], value: () => damage(a, b) };
    }, [3, 2], [3, 1]],
    ['Snow White - Lost in the Forest', () => {
        const [a, b] = [g.board(PLAIN, g.me, { damage: 3 }), g.board(BIG, g.opp, { damage: 3 })];
        return { act: () => g.play('Snow White - Lost in the Forest'), picks: [a], value: () => damage(a, b) };
    }, [3, 3], [1, 3]],
    ['Genie - Powers Unleashed', () => {
        const genie = g.board('Genie - Powers Unleashed');
        const [cheap, dear, character] = [g.hand('Dragon Fire'), g.hand(DEAR), g.hand(PLAIN)];
        const victim = g.board(BIG, g.opp);
        return { act: () => g.quest(genie), picks: [cheap, victim], value: () => [...zones(cheap, dear, character, victim), g.me.inkwell.filter((c: any) => c.ready).length] };
    }, [Hand, Hand, Hand, Play, 30], [Discard, Hand, Hand, Discard, 30]],
    ['Lady Tremaine - Wicked Stepmother', () => {
        const [action, character] = [discard(FIRE), discard(PLAIN)];
        return { act: () => g.play('Lady Tremaine - Wicked Stepmother'), picks: [action], only: [action], value: () => zones(action, character) };
    }, [Discard, Discard], [Hand, Discard]],
    ['Captain Hook - Captain of the Jolly Roger', () => {
        const [cannons, other] = [discard(FIRE), discard('Dragon Fire')];
        return { act: () => g.play('Captain Hook - Captain of the Jolly Roger'), picks: [cannons], only: [cannons], value: () => zones(cannons, other) };
    }, [Discard, Discard], [Hand, Discard]],
    ['Ariel - Whoseit Collector', () => {
        const ariel = g.board('Ariel - Whoseit Collector', g.me, { exerted: true });
        return { act: async () => { await g.play(HUNNY); expect(ariel.ready).toBe(false); await g.play(ITEM); }, value: () => ariel.ready };
    }, false, true],
    ['Jasmine - Queen of Agrabah (played)', () => {
        const [a, b, c] = [g.board(PLAIN, g.me, { damage: 3 }), g.board(BIG, g.me, { damage: 1 }), g.board(BIG, g.opp, { damage: 3 })];
        return { act: () => g.play('Jasmine - Queen of Agrabah'), picks: [a, b], value: () => damage(a, b, c) };
    }, [3, 1, 3], [1, 0, 3]],
    ['Jasmine - Queen of Agrabah (quests)', () => {
        const jasmine = g.board('Jasmine - Queen of Agrabah', g.me, { damage: 2 });
        const [a, c] = [g.board(PLAIN, g.me, { damage: 3 }), g.board(BIG, g.opp, { damage: 3 })];
        return { act: () => g.quest(jasmine), picks: [jasmine, a], value: () => damage(jasmine, a, c) };
    }, [2, 3, 3], [0, 1, 3]],
    ['Maurice - World-Famous Inventor (an item)', () => {
        g.board('Maurice - World-Famous Inventor');
        return { act: async () => { await g.play(HUNNY); expect(g.me.hand).toHaveLength(0); await g.play(ITEM); }, value: () => g.me.hand.length };
    }, 0, 1],
    ['Coconut Basket', () => {
        g.board('Coconut Basket');
        const a = g.board(PLAIN, g.me, { damage: 3 });
        return { act: async () => { await g.play(ITEM); expect(a.damage).toBe(3); await g.play(HUNNY); }, picks: [a], value: () => a.damage };
    }, 3, 1],
    ['Hans - Thirteenth in Line', () => {
        const [hans, a] = [g.board('Hans - Thirteenth in Line'), g.board(BIG, g.opp)];
        return { act: () => g.quest(hans), picks: [a], value: () => a.damage };
    }, 0, 1],
    ['Nana - Darling Family Pet', () => {
        g.board('Nana - Darling Family Pet');
        const a = g.board(BIG, g.me, { damage: 5 });
        return { act: async () => { await g.play(HUNNY); expect(a.damage).toBe(5); await g.play(FLOODBORN); }, picks: [a], value: () => a.damage };
    }, 5, 0],
    ['Rapunzel - Gifted Artist', () => {
        g.board('Rapunzel - Gifted Artist');
        const [a, theirs] = [g.board(BIG, g.me, { damage: 5 }), g.board(BIG, g.opp, { damage: 5 })];
        return {
            act: async () => { await g.play('Hold Still', theirs); expect(g.me.hand).toHaveLength(0); await g.play('Hold Still', a); },
            value: () => g.me.hand.length,
        };
    }, 0, 1],
    ['Snow White - Well Wisher', () => {
        const snow = g.board('Snow White - Well Wisher');
        const [a, b] = [discard(PLAIN), discard(FIRE)];
        return { act: () => g.quest(snow), picks: [a], only: [a], value: () => zones(a, b) };
    }, [Discard, Discard], [Hand, Discard]],
    ["Arthur - Wizard's Apprentice", () => {
        const arthur = g.board("Arthur - Wizard's Apprentice"); // 1 ◊
        const [a] = [g.board(PLAIN), g.board(BIG, g.opp)];
        return { act: () => g.quest(arthur), picks: [a], only: [a], value: () => [a.zone, arthur.zone, Math.max(g.me.lore, 1)] };
    }, [Play, Play, 1], [Hand, Play, 3]],
    ['Blue Fairy - Rewarding Good Deeds', () => {
        g.board('Blue Fairy - Rewarding Good Deeds');
        return { act: async () => { await g.play(HUNNY); expect(g.me.hand).toHaveLength(0); await g.play(FLOODBORN); }, value: () => g.me.hand.length };
    }, 0, 1],
    ['Fairy Godmother - Pure Heart', () => {
        g.board('Fairy Godmother - Pure Heart');
        const a = g.board(BIG, g.opp);
        return { act: async () => { await g.play(HUNNY); expect(a.ready).toBe(true); await g.play('Cinderella - Gentle and Kind'); }, picks: [a], value: () => a.ready };
    }, true, false],
    ["Jiminy Cricket - Pinocchio's Conscience", () => {
        g.board('Pinocchio - Star Attraction');
        return { act: () => g.play("Jiminy Cricket - Pinocchio's Conscience"), value: () => g.me.hand.length };
    }, 0, 1],
    ['Kuzco - Temperamental Emperor', () => {
        const [kuzco, a, other] = [g.board('Kuzco - Temperamental Emperor', g.me, { exerted: true }), g.board(BIG, g.opp), g.board(PLAIN, g.opp)];
        return { act: async () => { await g.pass(); await g.challenge(a, kuzco); expect(kuzco.zone).toBe(Discard); }, value: () => zones(a, other) };
    }, [Play, Play], [Discard, Play]],
    ['Mad Hatter - Gracious Host', () => {
        const [hatter, a] = [g.board('Mad Hatter - Gracious Host', g.me, { exerted: true }), g.board(WEAK, g.opp)];
        return { act: async () => { await g.pass(); await g.challenge(a, hatter); }, value: () => g.me.hand.length };
    }, 0, 1],
];

describe('"may"', () => {
    it.each(may.flatMap(row => (['yes', 'no'] as const).map(say => [row[0], say, row] as const)))('%s: %s', async (_name, say, [, scene, before, yes]) => {
        const { act, picks = [], only, value } = scene();
        if (say === 'no') decline(g); else pick(g, ...picks);
        expect(value()).toEqual(before);
        await act();
        expect(value()).toEqual(say === 'yes' ? yes : before);
        if (only && say === 'yes') expect(choosable().filter(id => !['yes', 'no'].includes(id)).sort()).toEqual(ids(...only));
    });
});

describe('¤ until the end of the turn', () => {
    it.each([
        ['Maximus - Relentless Pursuer', -2], ['Control Your Temper!', -2], ['Megara - Pulling the Strings', 2], ["He's Got a Sword!", 2],
        ['Aurora - Briar Rose', -2], ['Scar - Mastermind', -5],
    ])('%s: %i', async (name, change) => {
        const [target, mine] = [g.board(BIG, g.opp), g.board(PLAIN)];
        pick(g, target);
        await g.play(name);
        expect(strength(target, mine)).toEqual([6 + change, 3]);
        expect(choosable().includes(mine.instanceId)).toBe(name !== 'Scar - Mastermind');
        await g.pass();
        expect(strength(target)).toEqual([6]);
    });

    it('The Queen - Commanding Presence: two choices, the first an opposing character', async () => {
        const [queen, theirs, mine] = [g.board('The Queen - Commanding Presence'), g.board(BIG, g.opp), g.board(PLAIN)];
        pick(g, theirs, mine);
        await g.quest(queen);
        expect(strength(theirs, mine)).toEqual([2, 7]);
        expect(choosable().sort()).toEqual(ids(queen, theirs, mine));
        await g.pass();
        expect(strength(theirs, mine)).toEqual([6, 3]);
    });

    it('Mickey Mouse - Musketeer: your other Musketeers', async () => {
        const [first, , theirs] = [g.board('Mickey Mouse - Musketeer'), g.board(PLAIN), g.board('Mickey Mouse - Musketeer', g.opp)];
        expect(strength(first, theirs)).toEqual([2, 2]);
        const second = g.board('Mickey Mouse - Musketeer');
        expect(strength(first, second, theirs)).toEqual([3, 3, 2]);
    });
});

describe('damage and banishing', () => {
    it('Rapunzel - Gifted with Healing draws for each damage she removes', async () => {
        const [a, theirs] = [g.board(PLAIN, g.me, { damage: 2 }), g.board(BIG, g.opp, { damage: 3 })];
        pick(g, a);
        await g.play('Rapunzel - Gifted with Healing');
        expect([...damage(a, theirs), g.me.hand.length]).toEqual([0, 3, 2]);
        expect(choosable()).not.toContain(theirs.instanceId);
        const b = g.board(BIG, g.me, { damage: 5 });
        pick(g, b);
        await g.play('Rapunzel - Gifted with Healing');
        expect([b.damage, g.me.hand.length]).toEqual([2, 5]);
    });

    it('Stampede: only a damaged character', async () => {
        const [hurt, whole] = [g.board(BIG, g.opp, { damage: 1 }), g.board(BIG, g.opp)];
        pick(g, whole, hurt);
        await g.play('Stampede');
        expect(damage(hurt, whole)).toEqual([3, 0]);
    });

    it('Grab Your Sword: each opposing character', async () => {
        const [a, b, mine, place] = [g.board(BIG, g.opp), g.board(HUNNY, g.opp), g.board(BIG), g.board(PLACE, g.opp)];
        await g.play('Grab Your Sword');
        expect([...damage(a, mine, place), b.zone]).toEqual([2, 0, 0, Discard]);
    });

    it("World's Greatest Criminal Mind: 5 ¤ or more", async () => {
        const [strong, weak] = [g.board(BIG, g.opp), g.board(PLAIN, g.opp)];
        pick(g, weak, strong);
        await g.play("World's Greatest Criminal Mind");
        expect(zones(strong, weak)).toEqual([Discard, Play]);
    });

    it('Hold Still: up to 4', async () => {
        const a = g.board(BIG, g.me, { damage: 5 });
        await g.play('Hold Still', a);
        expect(a.damage).toBe(1);
    });

    it('Sword of Truth: a Villain, and the item is banished', async () => {
        const [sword, villain, other] = [g.board('Sword of Truth'), g.board(VILLAIN, g.opp), g.board(PLAIN, g.opp)];
        pick(g, other, villain);
        await g.use(sword);
        expect(zones(sword, villain, other)).toEqual([Discard, Discard, Play]);
    });

    it('Magic Golden Flower: up to 3, and the item is banished', async () => {
        const [flower, a] = [g.board('Magic Golden Flower'), g.board(BIG, g.me, { damage: 5 })];
        pick(g, a);
        await g.use(flower);
        expect([flower.zone, a.damage]).toEqual([Discard, 2]);
    });

    it('Plasma Blaster: ⟳ and 2 ⬡', async () => {
        const [blaster, a] = [g.board('Plasma Blaster'), g.board(BIG, g.opp)];
        pick(g, a);
        await g.use(blaster);
        expect([a.damage, blaster.ready, readyInk()]).toEqual([1, false, 28]);
        await expect(g.use(blaster)).rejects.toThrow();
    });

    it('Rapunzel - Sunshine: ⟳, up to 2', async () => {
        const [rapunzel, a] = [g.board('Rapunzel - Sunshine'), g.board(BIG, g.me, { damage: 5 })];
        pick(g, a);
        await g.use(rapunzel);
        expect([a.damage, rapunzel.ready]).toEqual([3, false]);
    });

    it.each([['Aladdin - Heroic Outlaw', 3], ['Te Kā - Heartless', 5]])('%s: lore for a character banished in a challenge in your turn', async (name, theirLore) => {
        const hero = g.board(name);
        g.opp.lore = 5;
        await g.challenge(hero, g.board(PLACE, g.opp, { damage: 3 }));
        expect([g.me.lore, g.opp.lore]).toEqual([0, 5]);
        hero.ready = true;
        await g.challenge(hero, g.board(WEAK, g.opp, { exerted: true }));
        expect([g.me.lore, g.opp.lore]).toEqual([2, theirLore]);
        hero.ready = false;
        const attacker = g.board(WEAK, g.opp);
        await g.pass();
        await g.challenge(attacker, hero);
        expect([attacker.zone, g.me.lore, g.opp.lore]).toEqual([Discard, 2, theirLore]);
    });

    it('HeiHei - Persistent Presence returns only when banished in a challenge', async () => {
        const [first, second] = [g.board('HeiHei - Persistent Presence'), g.board('HeiHei - Persistent Presence')];
        await g.challenge(first, g.board(BIG, g.opp, { exerted: true }));
        await g.play('Dragon Fire', second);
        expect(zones(first, second)).toEqual([Hand, Discard]);
    });
});

const readyInk = () => g.me.inkwell.filter((card: any) => card.ready).length;

describe('cards in the deck, the hand and the discard', () => {
    it.each(['Yzma - Alchemist'])('%s: the top card stays or goes to the bottom', async name => {
        for (const place of ['top', 'bottom']) {
            const yzma = g.board(name);
            const [card] = deckTop(g, g.me, PLAIN);
            g.answer = choice => offered(choice).filter(id => id.toLowerCase().includes(place)).slice(0, 1);
            await g.quest(yzma);
            expect((place === 'top' ? top(g.me) : g.me.deck[0]).instanceId).toBe(card.instanceId);
        }
    });

    it('Dr. Facilier - Remarkable Gentleman: of two cards, one on top and one on the bottom', async () => {
        g.board('Dr. Facilier - Remarkable Gentleman');
        const [a, b] = deckTop(g, g.me, PLAIN, BIG);
        await g.play(FIRE, g.board(BIG, g.opp));
        expect(top(g.me)).toBe(a); // not a song
        pick(g, b);
        g.asked = [];
        await g.play('Grab Your Sword');
        expect([top(g.me).instanceId, g.me.deck[0].instanceId]).toEqual([b.instanceId, a.instanceId]);
        decline(g);
        await g.play('Grab Your Sword');
        expect([top(g.me).instanceId, g.me.deck[0].instanceId]).toEqual([b.instanceId, a.instanceId]);
    });

    it('Develop Your Brain: one in the hand, the other on the bottom', async () => {
        const [a, b] = deckTop(g, g.me, PLAIN, BIG);
        pick(g, b);
        await g.play('Develop Your Brain');
        expect([b.zone, a.zone, g.me.deck[0].instanceId]).toEqual([Hand, Deck, a.instanceId]);
    });

    it.each([['Do It Again!', FIRE, ITEM], ["If It's Not Baroque", ITEM, FIRE]])('%s: returns a %s', async (name, right, wrong) => {
        const [yes, no] = [discard(right), discard(wrong)];
        pick(g, no, yes);
        await g.play(name);
        expect(zones(yes, no)).toEqual([Hand, Discard]);
    });

    it('Magic Mirror: ⟳ and 4 ⬡', async () => {
        const mirror = g.board('Magic Mirror');
        await g.use(mirror);
        expect([g.me.hand.length, mirror.ready, readyInk()]).toEqual([1, false, 26]);
    });

    it('Flynn Rider - Charming Rogue: the challenging player chooses a card of their own', async () => {
        const [flynn, attacker] = [g.board('Flynn Rider - Charming Rogue', g.me, { exerted: true }), g.board(WEAK, g.opp)];
        const mine = g.hand(PLAIN);
        const [kept, thrown] = [g.hand(PLAIN, g.opp), g.hand(ITEM, g.opp)];
        await g.pass();
        pick(g, thrown);
        await g.challenge(attacker, flynn);
        expect(zones(mine, kept, thrown)).toEqual([Hand, Hand, Discard]);
        expect(g.asked.at(-1).playerId).toBe(g.opp.id);
    });
});

describe('costs', () => {
    it("Dr. Facilier's Cards: the next action, once", async () => {
        const [cards, action, character] = [g.board("Dr. Facilier's Cards"), g.hand('Dragon Fire'), g.hand(PLAIN)];
        await g.use(cards);
        expect([g.cost(action), g.cost(character)]).toEqual([4, 4]);
        await g.play(HUNNY);
        expect(g.cost(action)).toBe(4);
        await g.play('Stampede', g.board(BIG, g.opp, { damage: 1 }));
        expect([g.cost(action), readyInk()]).toEqual([5, 29]);
    });

    it.each([
        ['Maurice - World-Famous Inventor', 'Magic Mirror', 0, 2, HUNNY], ['Mickey Mouse - Friendly Face', BIG, 3, 6, ITEM],
    ])('%s: the next %s, this turn', async (name, next, reduced, full, other) => {
        const quester = g.board(name);
        const [card, unaffected] = [g.hand(next), g.hand(other)];
        await g.quest(quester);
        expect([g.cost(card), g.cost(unaffected)]).toEqual([reduced, 1]);
        await g.play(other);
        expect(g.cost(card)).toBe(reduced);
        await g.play(next);
        expect(g.cost(card)).toBe(full);
        quester.ready = true;
        await g.quest(quester);
        expect(g.cost(card)).toBe(reduced);
        await g.pass();
        await g.pass();
        expect(g.cost(card)).toBe(full);
    });

    it('Snow White - Unexpected Houseguest: Seven Dwarfs', () => {
        g.board('Snow White - Unexpected Houseguest');
        const [dwarf, other, theirs] = [g.hand('Doc - Leader of the Seven Dwarfs'), g.hand(PLAIN), g.hand('Doc - Leader of the Seven Dwarfs', g.opp)];
        expect([g.cost(dwarf), g.cost(other), g.cost(theirs, g.opp)]).toEqual([dwarf.cost - 1, 4, dwarf.cost]);
    });
});

describe('keywords and readying', () => {
    it("Flotsam - Ursula's Spy: your Jetsam gains Rush", async () => {
        g.board("Flotsam - Ursula's Spy");
        const victim = g.board(WEAK, g.opp, { exerted: true });
        const [jetsam, other] = [await g.play("Jetsam - Ursula's Spy"), await g.play(PLAIN)];
        expect(await canChallenge(g, other, victim)).toBe(false);
        expect(await canChallenge(g, jetsam, victim)).toBe(true);
    });

    it("White Rabbit's Pocket Watch: Rush this turn, for ⟳ and 1 ⬡", async () => {
        const [watch, victim] = [g.board("White Rabbit's Pocket Watch"), g.board(WEAK, g.opp, { exerted: true })];
        const fresh = await g.play(HUNNY);
        expect(await canChallenge(g, fresh, victim)).toBe(false);
        pick(g, fresh);
        await g.use(watch);
        expect([watch.ready, readyInk()]).toEqual([false, 28]);
        expect(await canChallenge(g, fresh, victim)).toBe(true);
    });

    it('Cut to the Chase: Rush this turn', async () => {
        const victim = g.board(WEAK, g.opp, { exerted: true });
        const fresh = await g.play(PLAIN);
        await g.play('Cut to the Chase', fresh);
        expect(keywords(g, fresh)).toContain('rush');
        expect(await canChallenge(g, fresh, victim)).toBe(true);
        await g.pass();
        expect(keywords(g, fresh)).not.toContain('rush');
    });

    it('LeFou - Instigator: readies a character that then can\'t quest this turn', async () => {
        const [a, victim] = [g.board(PLAIN, g.me, { exerted: true }), g.board(WEAK, g.opp, { exerted: true })];
        pick(g, a);
        await g.play('LeFou - Instigator');
        expect(a.ready).toBe(true);
        expect(await canQuest(a)).toBe(false);
        expect(await canChallenge(g, a, victim)).toBe(true);
        await g.pass();
        await g.pass();
        expect(await canQuest(a)).toBe(true);
    });

    it('Simba - Returned King: Evasive in your turn', async () => {
        const simba = g.board('Simba - Returned King');
        expect(keywords(g, simba)).toContain('evasive');
        await g.pass();
        expect(keywords(g, simba)).not.toContain('evasive');
    });

    it.each([[2, 2], [1, 0]])('Christopher Robin - Adventurer: readied with %i others, %i lore', async (others, lore) => {
        g.board('Christopher Robin - Adventurer', g.me, { exerted: true });
        for (let i = 0; i < others; i++) g.board(WEAK);
        g.board(WEAK, g.opp);
        await g.pass();
        expect(g.me.lore).toBe(0);
        await g.pass();
        expect(g.me.lore).toBe(lore);
    });

    it("Jiminy Cricket - Pinocchio's Conscience: nothing without a Pinocchio of yours", async () => {
        g.board('Pinocchio - Star Attraction', g.opp);
        await g.play("Jiminy Cricket - Pinocchio's Conscience");
        expect([g.me.hand.length, g.asked.length]).toEqual([0, 0]);
    });
});
