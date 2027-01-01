import { beforeEach, describe, expect, it } from 'vitest';
import type { CardInstance } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';
import * as t from '../set-13/helpers';
import { FIRE, VILLAIN, canQuest, damage, ids, strength, testMays } from './helpers';

/** Set 4: cards no other test plays (scripts/unplayed.py). */
const { BIG, EVASIVE, HUNNY, ITEM, PLACE, PLAIN, SONG, WEAK, Deck, Discard, Hand, Play, canChallenge, deckTop, keywords, offered, pick, stat, top, zones } = t;
const BODYGUARD = 'Simba - Protective Cub'; // cost 2, 2 ¤, 3 ⛉, 1 ◊
const HERO = 'Stitch - New Dog'; // cost 1, 2 ¤, 2 ⛉, 1 ◊
const PRINCESS = 'Minnie Mouse - Beloved Princess'; // cost 2, 2 ¤, 3 ⛉, 1 ◊
const MADRIGAL = 'Agustin Madrigal - Clumsy Dad'; // cost 1, 2 ¤, 2 ⛉, 1 ◊
const BROOM = 'Magic Broom - Lively Sweeper'; // cost 3, 2 ¤, 4 ⛉, 1 ◊
const MULAN = 'Mulan - Armored Fighter'; // cost 4, 3 ¤, 6 ⛉, 1 ◊, Hero and Princess
const HERCULES = 'Hercules - Hero in Training'; // cost 2, 2 ¤, 3 ⛉, 1 ◊, Hero
const ERIC = 'Prince Eric - Noble Swordsman';
const URSULA = 'Ursula - Sea Witch';
const ZEUS = 'Zeus - Mr. Lightning Bolts';
const PASCAL = 'Pascal - Inquisitive Pet';

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });
const discard = (name: string, player = g.me) => g.add(player, name, Discard);
const lore = (...cards: CardInstance[]) => cards.map(card => stat(g, card, 'lore'));
const has = (keyword: string, ...cards: CardInstance[]) => cards.map(card => keywords(g, card).includes(keyword));
const victim = () => g.board(WEAK, g.opp, { exerted: true, damage: 2 });
/** Choose as many of these as are offered and allowed. */
const pickAll = (...cards: CardInstance[]) => {
    g.answer = choice => {
        const wanted = ids(...cards).filter(id => offered(choice).includes(id));
        return wanted.length ? wanted.slice(0, choice.max ?? 1) : undefined;
    };
};
/** Choose the mode with these words, then the first of these cards on offer. */
const mode = (words: RegExp, ...cards: CardInstance[]) => {
    g.answer = choice => {
        const option = choice.options?.find((o: any) => words.test(`${o.display ?? ''} ${o.label ?? ''} ${o.text ?? ''}`) && !o.card);
        if (option) return [option.id];
        const card = cards.find(c => offered(choice).includes(c.instanceId));
        return card && [card.instanceId];
    };
};

describe('"may"', () => testMays(() => g, [
    ['Mickey Mouse - Musketeer Captain, shifted', () => {
        const base = g.board(PLAIN);
        g.board(BODYGUARD); g.board(WEAK); g.board(BODYGUARD, g.opp);
        return { act: () => g.play('Mickey Mouse - Musketeer Captain', undefined, { shiftOnto: base }), value: () => g.me.hand.length };
    }, 0, 2],
    ['Pluto - Rescue Dog', () => {
        const [mine, theirs] = [g.board(BIG, g.me, { damage: 5 }), g.board(BIG, g.opp, { damage: 5 })];
        return { act: () => g.play('Pluto - Rescue Dog'), picks: [theirs, mine], value: () => damage(mine, theirs) };
    }, [5, 5], [2, 5]],
    ['Dolores Madrigal - Easy Listener', () => {
        g.board(WEAK, g.opp, { exerted: true });
        return { act: () => g.play('Dolores Madrigal - Easy Listener'), value: () => g.me.hand.length };
    }, 0, 1],
    ['Magic Broom - Illuminary Keeper', () => {
        const broom = g.board('Magic Broom - Illuminary Keeper');
        return { act: async () => { await g.play(ITEM); expect(broom.zone).toBe(Play); await g.play(HUNNY); }, value: () => [broom.zone, g.me.hand.length] };
    }, [Play, 0], [Discard, 1]],
    ['Yen Sid - Powerful Sorcerer', () => {
        g.board(BROOM);
        return { act: () => g.play('Yen Sid - Powerful Sorcerer'), value: () => g.me.hand.length };
    }, 0, 1],
    ['Megara - Liberated One', () => {
        const megara = g.board('Megara - Liberated One', g.me, { exerted: true });
        return { act: async () => { await g.play(HERO); expect(megara.ready).toBe(false); await g.play(HERCULES); }, value: () => megara.ready };
    }, false, true],
    ['Signed Contract', () => {
        g.board('Signed Contract');
        return {
            act: async () => { await g.play(SONG); await g.pass(); await g.play(FIRE, g.board(BIG)); expect(g.me.hand).toHaveLength(0); await g.play(SONG); },
            value: () => g.me.hand.length,
        };
    }, 0, 1],
    ['Ariel - Determined Mermaid', () => {
        g.board('Ariel - Determined Mermaid');
        const [drawn] = deckTop(g, g.me, BIG);
        const kept = g.hand(PLAIN);
        return { act: async () => { await g.play(FIRE, g.board(BIG)); expect(drawn.zone).toBe(Deck); await g.play(SONG); }, picks: [kept], value: () => zones(drawn, kept) };
    }, [Deck, Hand], [Hand, Discard]],
]));

describe('only if', () => {
    it('Mickey Mouse - Musketeer Captain: nothing without Shift', async () => {
        g.board(BODYGUARD);
        await g.play('Mickey Mouse - Musketeer Captain');
        expect(g.me.hand).toHaveLength(0);
    });
    it('Dolores Madrigal - Easy Listener: an exerted character of the opponent', async () => {
        g.board(WEAK, g.opp); g.board(WEAK, g.me, { exerted: true });
        await g.play('Dolores Madrigal - Easy Listener');
        expect(g.me.hand).toHaveLength(0);
    });
    it('Yen Sid - Powerful Sorcerer: a Magic Broom of yours, and two Brooms for +2 ◊', async () => {
        g.board(BROOM, g.opp);
        const sid = await g.play('Yen Sid - Powerful Sorcerer');
        expect(g.me.hand).toHaveLength(0);
        g.board(BROOM);
        expect(lore(sid)).toEqual([1]);
        g.board(BROOM);
        expect(lore(sid)).toEqual([3]);
    });
    it('Pegasus - Cloud Racer: all yours gain Evasive until your next turn, if shifted', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        const base = await g.play('Pegasus - Cloud Racer');
        expect(has('evasive', mine)).toEqual([false]);
        await g.play('Pegasus - Cloud Racer', undefined, { shiftOnto: base });
        expect(has('evasive', mine, theirs)).toEqual([true, false]);
        await g.pass();
        expect(has('evasive', mine)).toEqual([true]);
        await g.pass();
        expect(has('evasive', mine)).toEqual([false]);
    });
    it.each([['Max - Loyal Sheepdog', ERIC], ['Flounder - Collector\'s Companion', 'Ariel - Determined Mermaid']])('%s: 1 less with %s', (name, friend) => {
        const card = g.hand(name);
        g.board(friend, g.opp);
        expect(g.cost(card)).toBe(3);
        g.board(friend);
        expect(g.cost(card)).toBe(2);
    });
    it("Prince Eric - Ursula's Groom: Bodyguard and +2 ⛉ with Ursula", () => {
        const eric = g.board("Prince Eric - Ursula's Groom");
        const now = () => [...has('bodyguard', eric), stat(g, eric, 'willpower')];
        g.board(URSULA, g.opp);
        expect(now()).toEqual([false, 5]);
        g.board(URSULA);
        expect(now()).toEqual([true, 7]);
    });
    it('Rapunzel - Appreciative Artist: Ward with Pascal', () => {
        const rapunzel = g.board('Rapunzel - Appreciative Artist');
        expect(has('ward', rapunzel)).toEqual([false]);
        g.board(PASCAL);
        expect(has('ward', rapunzel)).toEqual([true]);
    });
    it("Ariel's Grotto - A Secret Place: +2 ◊ with 3 items", () => {
        const grotto = g.board("Ariel's Grotto - A Secret Place");
        g.board(ITEM); g.board(ITEM); g.board(ITEM, g.opp);
        expect(lore(grotto)).toEqual([0]);
        g.board(ITEM);
        expect(lore(grotto)).toEqual([2]);
    });
    it('Chi-Fu - Imperial Advisor: +2 ◊ without damage', async () => {
        const chifu = g.board('Chi-Fu - Imperial Advisor');
        expect(lore(chifu)).toEqual([3]);
        await g.play(FIRE, chifu);
        expect(lore(chifu)).toEqual([1]);
    });
});

describe('your other characters', () => {
    it('Cinderella - Melody Weaver: sings, other Princesses +1 ◊ this turn', async () => {
        const [cinderella, princess, other, theirs] = [g.board('Cinderella - Melody Weaver'), g.board(PRINCESS), g.board(HERO), g.board(PRINCESS, g.opp)];
        await g.play(SONG);
        expect(lore(princess)).toEqual([1]);
        await g.play(SONG, undefined, { singer: cinderella });
        expect(lore(cinderella, princess, other, theirs)).toEqual([2, 2, 1, 1]);
        await g.pass();
        expect(lore(princess)).toEqual([1]);
    });
    it.each([['Mirabel Madrigal - Gift of the Family', MADRIGAL, HERO], ['Anna - True-Hearted', HERO, MADRIGAL]])('%s: quests, +1 ◊ this turn', async (name, friend, stranger) => {
        const [card, mine, other, theirs] = [g.board(name), g.board(friend), g.board(stranger), g.board(friend, g.opp)];
        await g.quest(card);
        expect(lore(card, mine, other, theirs)).toEqual([2, 2, 1, 1]);
        await g.pass();
        expect(lore(mine)).toEqual([1]);
    });
    it('Cri-Kee - Lucky Cricket: +3 ¤ this turn', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        const crikee = await g.play('Cri-Kee - Lucky Cricket');
        expect(strength(g, mine, theirs, crikee)).toEqual([6, 3, 3]);
        await g.pass();
        expect(strength(g, mine)).toEqual([3]);
    });
    it('Lumiere - Fiery Friend: +1 ¤', () => {
        const lumiere = g.board('Lumiere - Fiery Friend');
        expect(strength(g, lumiere, g.board(PLAIN), g.board(PLAIN, g.opp))).toEqual([2, 4, 3]);
    });
    it('Ling - Imperial Soldier: Heroes +1 ¤', () => {
        g.board('Ling - Imperial Soldier');
        expect(strength(g, g.board(HERO), g.board(MADRIGAL), g.board(HERO, g.opp))).toEqual([3, 2, 2]);
    });
    it.each([
        ['Peter Pan - Shadow Finder', 'rush', EVASIVE, PLAIN],
        ['Hera - Queen of the Gods', 'ward', ZEUS, HERCULES],
        ['Hera - Queen of the Gods', 'evasive', HERCULES, ZEUS],
        ['Prince Phillip - Warden of the Woods', 'ward', HERO, MADRIGAL],
        ['Dang Hu - Talon Chief', 'support', VILLAIN, HERO],
        ['Jetsam - Ursula\'s "Baby"', 'challenger', 'Flotsam - Ursula\'s "Baby"', HERO],
        ['Philoctetes - No-Nonsense Instructor', 'challenger', HERO, MADRIGAL],
    ])('%s gives %s to %s, not to %s', (name, keyword, friend, stranger) => {
        g.board(name);
        expect(has(keyword, g.board(friend), g.board(stranger), g.board(friend, g.opp))).toEqual([true, false, false]);
    });
    it.each([['Prince Phillip - Warden of the Woods', 'ward'], ['Dang Hu - Talon Chief', 'support']])('%s: not to itself', (name, keyword) => {
        expect(has(keyword, g.board(name))).toEqual([false]);
    });
    it.each([['Jetsam - Ursula\'s "Baby"', 'Flotsam - Ursula\'s "Baby"', 6], ['Philoctetes - No-Nonsense Instructor', HERO, 3]])('%s: the Challenger bonus counts', async (name, friend, dealt) => {
        g.board(name);
        const theirs = g.board(BIG, g.opp, { exerted: true });
        await g.challenge(g.board(friend), theirs);
        expect(theirs.damage).toBe(dealt);
    });
});

describe('costs, readying and lore', () => {
    it('Gaston - Despicable Dealer: the next character, 2 less', async () => {
        const [gaston, character, item] = [g.board('Gaston - Despicable Dealer'), g.hand(BIG), g.hand('Sword of Truth')];
        await g.use(gaston);
        expect([g.cost(character), g.cost(item), gaston.ready]).toEqual([4, 4, false]);
        await g.play(PLAIN);
        expect(g.cost(character)).toBe(6);
    });
    it('Imperial Proclamation: each challenge, the next character 1 less', async () => {
        g.board('Imperial Proclamation');
        const [character, item] = [g.hand(BIG), g.hand('Sword of Truth')];
        await g.challenge(g.board(PLAIN), victim());
        expect([g.cost(character), g.cost(item)]).toEqual([5, 4]);
        await g.challenge(g.board(PLAIN), victim());
        expect(g.cost(character)).toBe(4);
        await g.play(HUNNY);
        expect(g.cost(character)).toBe(6);
    });
    it('Goofy - Musketeer Swordsman: a Bodyguard readies him, but he may not quest', async () => {
        const goofy = g.board('Goofy - Musketeer Swordsman', g.me, { exerted: true });
        await g.play(HUNNY);
        expect(goofy.ready).toBe(false);
        await g.play(BODYGUARD);
        expect(goofy.ready).toBe(true);
        expect(await canQuest(g, goofy)).toBe(false);
    });
    it("Fa Zhou - Mulan's Father: can't challenge, readies Mulan, who may not quest", async () => {
        const [fazhou, other, mulan] = [g.board("Fa Zhou - Mulan's Father"), g.board(PLAIN, g.me, { exerted: true }), g.board(MULAN, g.me, { exerted: true })];
        expect(await canChallenge(g, fazhou, victim())).toBe(false);
        pick(g, other, mulan);
        await g.use(fazhou);
        expect([fazhou, other, mulan].map(card => card.ready)).toEqual([false, false, true]);
        expect(await canQuest(g, mulan)).toBe(false);
    });
    it('Goofy - Super Goof: 2 lore for a challenge, not for being challenged', async () => {
        const goofy = g.board('Goofy - Super Goof');
        await g.challenge(goofy, victim());
        expect(g.me.lore).toBe(2);
        const attacker = g.board(WEAK, g.opp);
        await g.pass();
        await g.challenge(attacker, goofy);
        expect(g.me.lore).toBe(2);
    });
    it('Philoctetes - No-Nonsense Instructor: 1 lore for playing a Hero', async () => {
        g.board('Philoctetes - No-Nonsense Instructor');
        await g.play(MADRIGAL);
        expect(g.me.lore).toBe(0);
        await g.play(HERO);
        expect(g.me.lore).toBe(1);
    });
    it('Thebes - The Big Olive: 2 lore for a banishing in a challenge from here, in your turn', async () => {
        const [thebes, here, away] = [g.board('Thebes - The Big Olive'), g.board(BIG), g.board(BIG)];
        await g.move(here, thebes);
        await g.challenge(away, victim());
        expect(g.me.lore).toBe(0);
        await g.challenge(here, victim());
        expect(g.me.lore).toBe(2);
        const attacker = g.board(HUNNY, g.opp);
        await g.pass();
        await g.challenge(attacker, here);
        expect([attacker.zone, g.me.lore]).toEqual([Discard, 2]);
    });
});

describe('¤ and keywords for a while', () => {
    it('Lost in the Woods: opposing characters -2 ¤ until your next turn', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        await g.play('Lost in the Woods');
        expect(strength(g, mine, theirs)).toEqual([3, 1]);
        await g.pass();
        expect(strength(g, theirs)).toEqual([1]);
        await g.pass();
        expect(strength(g, theirs)).toEqual([3]);
    });
    it.each([['Seldom All They Seem', 3], ['Ice Block', 1]])('%s: -%i ¤ this turn', async (name, less) => {
        const theirs = g.board(BIG, g.opp);
        pick(g, theirs);
        if (name === 'Ice Block') await g.use(g.board(name)); else await g.play(name);
        expect(strength(g, theirs)).toEqual([6 - less]);
        await g.pass();
        expect(strength(g, theirs)).toEqual([6]);
    });
    it('Elsa - Storm Chaser: Challenger +2 and Rush this turn', async () => {
        const [elsa, theirs] = [g.board('Elsa - Storm Chaser'), g.board(BIG, g.opp, { exerted: true })];
        const mine = await g.play(PLAIN);
        pick(g, mine);
        await g.use(elsa);
        expect(has('rush', mine, elsa)).toEqual([true, false]);
        await g.challenge(mine, theirs);
        expect(theirs.damage).toBe(5);
        await g.pass();
        expect([...has('rush', mine), ...has('challenger', mine)]).toEqual([false, false]);
    });
    it('Vitalisphere: Rush and +2 ¤ this turn', async () => {
        const [sphere, mine] = [g.board('Vitalisphere'), await g.play(PLAIN)];
        pick(g, mine);
        await g.use(sphere);
        expect([sphere.zone, ...has('rush', mine), ...strength(g, mine)]).toEqual([Discard, true, 5]);
        await g.pass();
        expect([...has('rush', mine), ...strength(g, mine)]).toEqual([false, 3]);
    });
});

describe('damage, banishing and returning', () => {
    it.each([['Minnie Mouse - Musketeer Champion', BIG, PLAIN], ['Sisu - Daring Visitor', WEAK, PLAIN]])('%s: banishes %s, not %s', async (name, hit, spared) => {
        const [mine, other, target] = [g.board(hit), g.board(spared, g.opp), g.board(hit, g.opp)];
        pick(g, mine, other, target);
        await g.play(name);
        expect(zones(mine, other, target)).toEqual([Play, Play, Discard]);
    });
    it('Prince Phillip - Vanquisher of Foes: all damaged opposing characters', async () => {
        const cards = [g.board(BIG, g.opp, { damage: 1 }), g.board(WEAK, g.opp, { damage: 1 }), g.board(WEAK, g.opp), g.board(WEAK, g.me, { damage: 1 })];
        await g.play('Prince Phillip - Vanquisher of Foes');
        expect(zones(...cards)).toEqual([Discard, Discard, Play, Play]);
    });
    it('Poor Unfortunate Souls: a character, item or location with cost 2 or less', async () => {
        const [big, ...small] = [g.board(PLAIN, g.opp), g.board(WEAK, g.opp), g.board(ITEM, g.opp), g.board(PLACE, g.opp)];
        for (const card of small) {
            pick(g, big, card);
            await g.play('Poor Unfortunate Souls');
            expect(zones(big, card)).toEqual([Play, Hand]);
        }
    });
    it('Under the Sea: opposing characters with 2 ¤ or less go under the deck', async () => {
        const cards = [g.board(WEAK, g.opp), g.board(HUNNY, g.opp), g.board(PLAIN, g.opp), g.board(WEAK)];
        await g.play('Under the Sea');
        expect(zones(...cards)).toEqual([Deck, Deck, Play, Play]);
        expect(ids(...g.opp.deck.slice(0, 2))).toEqual(ids(cards[0], cards[1]));
    });
    it('Make the Potion: an item, or 2 damage to a damaged character', async () => {
        const [item, hurt, fresh] = [g.board(ITEM, g.opp), g.board(BIG, g.opp, { damage: 1 }), g.board(BIG, g.opp)];
        mode(/banish/i, item);
        await g.play('Make the Potion');
        expect([item.zone, ...damage(hurt, fresh)]).toEqual([Discard, 1, 0]);
        mode(/damage/i, fresh, hurt);
        await g.play('Make the Potion');
        expect(damage(hurt, fresh)).toEqual([3, 0]);
    });
    it('The Plank: banishes a Hero, or readies a Villain who may not quest', async () => {
        const [a, b] = [g.board('The Plank'), g.board('The Plank')];
        const [hero, other, villain] = [g.board(HERO, g.opp), g.board(WEAK, g.opp), g.board(VILLAIN, g.me, { exerted: true })];
        mode(/hero/i, other, hero);
        await g.use(a);
        expect(zones(a, hero, other)).toEqual([Discard, Discard, Play]);
        mode(/villain/i, villain);
        await g.use(b);
        expect([b.zone, villain.ready]).toEqual([Discard, true]);
        expect(await canQuest(g, villain)).toBe(false);
    });
    it('Mickey Mouse - Playful Sorcerer: as much damage as you have Brooms', async () => {
        const theirs = g.board(BIG, g.opp);
        g.board(BROOM); g.board(BROOM); g.board(BROOM, g.opp);
        pick(g, theirs);
        await g.play('Mickey Mouse - Playful Sorcerer');
        expect(theirs.damage).toBe(2);
    });
    it("Mr. Smee - Captain of the Jolly Roger: as much as your other Pirates", async () => {
        const theirs = g.board(BIG, g.opp);
        g.board(VILLAIN); g.board(VILLAIN); g.board(WEAK); g.board(VILLAIN, g.opp);
        pick(g, theirs);
        await g.play('Mr. Smee - Captain of the Jolly Roger');
        expect(theirs.damage).toBe(2);
    });
    it('The Mob Song and Robin Hood - Ephemeral Archer: fewer than the most is fine', async () => {
        const [theirs, mine, robin] = [g.board(BIG, g.opp), g.board(BIG), g.board('Robin Hood - Ephemeral Archer')];
        pickAll(theirs);
        await g.play('The Mob Song');
        await g.use(robin); // Boost 1
        await g.quest(robin);
        expect(damage(theirs, mine, robin)).toEqual([4, 0, 0]);
    });
    it('The Mob Song: 3 damage to up to 3 characters and locations', async () => {
        const cards = [g.board(BIG, g.opp), g.board(PLAIN, g.opp), g.board("Ariel's Grotto - A Secret Place", g.opp)];
        const spared = g.board(BIG, g.opp);
        pickAll(...cards);
        await g.play('The Mob Song');
        expect(damage(...cards, spared)).toEqual([3, 3, 3, 0]);
    });
    it('First Aid: 1 from each of yours', async () => {
        const cards = [g.board(BIG, g.me, { damage: 3 }), g.board(PLAIN, g.me, { damage: 1 }), g.board(WEAK), g.board(BIG, g.opp, { damage: 3 })];
        await g.play('First Aid');
        expect(damage(...cards)).toEqual([2, 0, 0, 3]);
    });
    it("Bruno's Return: a character to the hand, then 2 damage removed", async () => {
        const [item, character, hurt] = [discard(ITEM), discard(PLAIN), g.board(BIG, g.me, { damage: 3 })];
        pick(g, item, character, hurt);
        await g.play("Bruno's Return");
        expect([...zones(item, character), hurt.damage]).toEqual([Discard, Hand, 1]);
    });
});

describe('looking at cards', () => {
    it.each([['Look at This Family', 5, 2], ['Dig a Little Deeper', 7, 2]])('%s: %i cards, %i to the hand, the rest under the deck', async (name, looked, taken) => {
        const cards = deckTop(g, g.me, PLAIN, ITEM, BIG, WEAK, HUNNY, HERO, BROOM, MULAN);
        const wanted = [cards[0], cards[2]];
        pickAll(...wanted);
        await g.play(name);
        expect(ids(...g.me.hand)).toEqual(ids(...wanted));
        expect(g.me.hand).toHaveLength(taken);
        const rest = cards.slice(0, looked).filter(card => !wanted.includes(card));
        expect(ids(...g.me.deck.slice(0, rest.length))).toEqual(ids(...rest));
        expect(top(g.me).instanceId).toBe(cards[looked].instanceId);
    });
    it('Look at This Family: characters only', async () => {
        const [item, a] = deckTop(g, g.me, ITEM, PLAIN);
        pickAll(item, a);
        await g.play('Look at This Family');
        expect(zones(item, a)).toEqual([Deck, Hand]);
    });
    it('Pascal - Inquisitive Pet: the top 3 in any order', async () => {
        const [a, b, c] = deckTop(g, g.me, PLAIN, BIG, WEAK);
        g.answer = choice => offered(choice).includes(a.instanceId) ? [c, a, b].map(card => card.instanceId).filter(id => offered(choice).includes(id)).slice(0, choice.max ?? 3) : undefined;
        await g.play(PASCAL);
        const now = g.me.deck.slice(-3).map((card: CardInstance) => card.instanceId).reverse();
        expect([...now].sort()).toEqual(ids(a, b, c));
        expect(now).toEqual([c, a, b].map(card => card.instanceId));
    });
    it("Dolores Madrigal - Hears Everything sees the opponent's hand", async () => {
        g.hand(BIG, g.opp);
        await g.play('Dolores Madrigal - Hears Everything');
        expect([g.opp.handRevealed, g.me.handRevealed]).toEqual([true, false]);
    });
    it("Diablo - Maleficent's Spy sees the opponent's hand, The Fates - Only One Eye the top of their deck", async () => {
        const held = g.hand(BIG, g.opp);
        const [next] = deckTop(g, g.opp, PLAIN);
        const seen = (card: CardInstance) => g.asked.some(c => c.playerId === g.me.id && c.prompt.includes(card.fullName));
        await g.play("Diablo - Maleficent's Spy");
        expect([g.opp.handRevealed, g.me.handRevealed, seen(next)]).toEqual([true, false, false]);
        await g.pass();
        expect(g.opp.handRevealed).toBe(false);
        await g.pass();
        const [mine, drawn] = [top(g.me), top(g.opp)];
        await g.play('The Fates - Only One Eye');
        expect([seen(drawn), top(g.opp) === drawn, top(g.me) === mine, held.zone]).toEqual([true, true, true, Hand]);
    });
});
