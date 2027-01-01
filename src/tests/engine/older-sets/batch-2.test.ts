import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from '../conditions/turn-history-game';
import * as t from '../set-13/helpers';
import { FIRE, VILLAIN, canQuest, choosable, damage, ids, readyInk, strength, testMays, type May } from './helpers';

/** The rest of set 2, from Madam Mim - Fox: cards no other test plays (scripts/unplayed.py). */
const { BIG, FLOODBORN, HUNNY, ITEM, PLACE, PLAIN, WEAK, Deck, Discard, Hand, Inkwell, Play, canChallenge, decline, deckTop, keywords, offered, pick, resist, top, zones } = t;
const RUSH = 'Rafiki - Mysterious Sage'; // cost 3, 3 ¤, 3 ⛉
const LI_SHANG = 'Li Shang - Archery Instructor';

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });
/** An opposing character that a challenge banishes. */
const victim = () => g.board(WEAK, g.opp, { exerted: true, damage: 2 });

const floodborn: May[] = [
    ['Mrs. Judson - Housekeeper', () => {
        g.board('Mrs. Judson - Housekeeper');
        const [card] = deckTop(g, g.me, PLAIN);
        return {
            act: async () => { await g.play(HUNNY); expect(card.zone).toBe(Deck); await g.play(FLOODBORN); },
            value: () => card.zone === Inkwell ? ['ink', card.ready] : card.zone,
        };
    }, Deck, ['ink', false]],
];

describe('"may"', () => testMays(() => g, [
    ...floodborn,
    ['Merlin - Rabbit (played)', () => ({ act: () => g.play('Merlin - Rabbit'), value: () => g.me.hand.length }), 0, 1],
    ['Merlin - Rabbit (banished)', () => {
        const merlin = g.board('Merlin - Rabbit');
        return { act: async () => { await g.play('Dragon Fire', merlin); expect(merlin.zone).toBe(Discard); }, picks: [merlin], value: () => g.me.hand.length };
    }, 0, 1],
    ['Merlin - Rabbit (returned)', () => {
        const [merlin, signposts] = [g.board('Merlin - Rabbit'), g.board('Perplexing Signposts')];
        return { act: async () => { await g.use(signposts, merlin); expect(merlin.zone).toBe(Hand); }, picks: [merlin], value: () => g.me.hand.filter((c: any) => c !== merlin).length };
    }, 0, 1],
    ['Pinocchio - On the Run (a character)', () => {
        const [cheap, item] = [g.board(HUNNY, g.opp), g.board(ITEM, g.opp)];
        g.board(BIG, g.opp); g.board(PLACE, g.opp);
        return { act: () => g.play('Pinocchio - On the Run'), picks: [cheap], only: [cheap, item], value: () => [cheap.zone, item.zone, g.opp.hand.length] };
    }, [Play, Play, 0], [Hand, Play, 1]],
    ['Pinocchio - On the Run (an item)', () => {
        const [cheap, item] = [g.board(HUNNY, g.opp), g.board(ITEM)];
        return { act: () => g.play('Pinocchio - On the Run'), picks: [item], value: () => zones(cheap, item) };
    }, [Play, Play], [Play, Hand]],
    ['Beast - Relentless', () => {
        const [beast, mine, theirs] = [g.board('Beast - Relentless', g.me, { exerted: true }), g.board(BIG), g.board(BIG, g.opp)];
        return { act: async () => { const { answer } = g; pick(g, mine); await g.play(FIRE, mine); expect(beast.ready).toBe(false); g.answer = c => offered(c).includes(theirs.instanceId) ? [theirs.instanceId] : answer!(c); await g.play(FIRE, theirs); }, value: () => beast.ready };
    }, false, true],
    ['Prince John - Greediest of All: a card for each', () => {
        g.board('Prince John - Greediest of All');
        for (let i = 0; i < 3; i++) g.hand(PLAIN, g.opp);
        return {
            act: async () => {
                const { answer } = g;
                g.answer = c => c.playerId === g.opp.id ? undefined : answer!(c);
                await g.play('You Have Forgotten Me');
                expect(g.opp.hand).toHaveLength(1);
            },
            value: () => g.me.hand.length,
        };
    }, 0, 2],
    ['Queen of Hearts - Sensing Weakness', () => {
        g.board('Queen of Hearts - Sensing Weakness');
        const [a, b] = [g.board(PLAIN), g.board(PLAIN)];
        return { act: async () => { await g.challenge(a, g.board(PLACE, g.opp)); expect(g.me.hand).toHaveLength(0); await g.challenge(b, victim()); }, value: () => g.me.hand.length };
    }, 0, 1],
    ['Jafar - Dreadnought', () => {
        const jafar = g.board('Jafar - Dreadnought');
        g.board(PLAIN);
        return { act: () => g.challenge(jafar, victim()), value: () => g.me.hand.length };
    }, 0, 1],
    ['Kronk - Junior Chipmunk', () => {
        const [kronk, target] = [g.board('Kronk - Junior Chipmunk'), g.board(BIG, g.opp)];
        return { act: () => g.challenge(kronk, victim()), picks: [target], value: () => target.damage };
    }, 0, 2],
    ['Queen of Hearts - Capricious Monarch', () => {
        const queen = g.board('Queen of Hearts - Capricious Monarch', g.me, { exerted: true });
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        return {
            act: async () => {
                const { answer } = g;
                for (const [card, ready] of [[mine, false], [theirs, undefined]] as const) {
                    g.answer = c => offered(c).includes(card.instanceId) ? [card.instanceId] : answer!(c);
                    await g.play('Dragon Fire', card);
                    expect(card.zone).toBe(Discard);
                    if (ready !== undefined) expect(queen.ready).toBe(ready);
                }
            },
            value: () => queen.ready,
        };
    }, false, true],
    ['Nick Wilde - Wily Fox', () => {
        const [right, wrong] = [g.add(g.me, 'Pawpsicle', Discard), g.add(g.me, ITEM, Discard)];
        return { act: () => g.play('Nick Wilde - Wily Fox'), picks: [right], only: [right], value: () => zones(right, wrong) };
    }, [Discard, Discard], [Hand, Discard]],
    ['The Huntsman - Reluctant Enforcer', () => {
        const [huntsman, old] = [g.board('The Huntsman - Reluctant Enforcer'), g.hand(PLAIN)];
        const [drawn] = deckTop(g, g.me, BIG);
        return { act: () => g.quest(huntsman), picks: [old], value: () => zones(old, drawn) };
    }, [Hand, Deck], [Discard, Hand]],
    ...([['Gaston - Intellectual Powerhouse', 3], ['Sisu - Divine Water Dragon', 2]] as const).map(([name, count]): May => [name, () => {
        const sisu = count === 2 && g.board(name);
        const [a, b, c] = deckTop(g, g.me, PLAIN, BIG, HUNNY);
        return {
            act: async () => {
                await (sisu ? g.quest(sisu) : g.play(name));
                expect(top(g.me).instanceId === c.instanceId).toBe(count === 2); // the cards looked at are gone from the top
                expect(a.zone).toBe(Deck);
                expect(g.me.deck.slice(0, count).map((x: any) => x.instanceId)).toContain(a.instanceId);
            },
            picks: [b], value: () => b.zone,
        };
    }, Deck, Hand]),
]));

describe('Madam Mim: banish her, or return others of yours', () => {
    const mims = [['Madam Mim - Fox', 1], ['Madam Mim - Snake', 1], ['Madam Mim - Purple Dragon', 2]] as const;
    it.each(mims)('%s alone is banished', async name => {
        g.board(BIG, g.opp);
        expect((await g.play(name)).zone).toBe(Discard);
    });
    it.each(mims)('%s: returns %i', async (name, count) => {
        const [a, b, theirs] = [g.board(PLAIN), g.board(HUNNY), g.board(BIG, g.opp)];
        g.answer = choice => {
            const cards = offered(choice).filter(id => ids(a, b).includes(id));
            const back = (choice.options ?? []).filter((o: any) => /return/i.test(`${o.display ?? o.label}`)).map((o: any) => o.id);
            return cards.length ? cards.slice(0, count) : back.length ? back : undefined;
        };
        const mim = await g.play(name);
        expect([mim.zone, theirs.zone, g.me.hand.length]).toEqual([Play, Play, count]);
        expect(choosable(g)).not.toContain(mim.instanceId);
        expect(choosable(g)).not.toContain(theirs.instanceId);
    });
    it.each(mims)('%s: or is banished by choice', async name => {
        const others = [g.board(PLAIN), g.board(HUNNY)];
        g.answer = choice => {
            const banish = (choice.options ?? []).filter((o: any) => /banish/i.test(`${o.display ?? o.label}`)).map((o: any) => o.id);
            return banish.length ? banish.slice(0, 1) : undefined;
        };
        expect(zones(await g.play(name), ...others)).toEqual([Discard, Play, Play]);
    });
});

describe('cards in the deck and the hand', () => {
    it.each(['played', 'banished'])('Merlin - Squirrel, %s: the top card stays or goes to the bottom', async how => {
        for (const place of ['top', 'bottom']) {
            const merlin = how === 'banished' ? g.board('Merlin - Squirrel') : undefined;
            const [card] = deckTop(g, g.me, PLAIN);
            g.answer = choice => offered(choice).filter(id => id === merlin?.instanceId || id.toLowerCase().includes(place)).slice(0, 1);
            await (merlin ? g.play('Dragon Fire', merlin) : g.play('Merlin - Squirrel'));
            expect((place === 'top' ? top(g.me) : g.me.deck[0]).instanceId).toBe(card.instanceId);
        }
    });

    it('Daisy Duck - Secret Agent: the opponent chooses', async () => {
        const [daisy, mine, kept, thrown] = [g.board('Daisy Duck - Secret Agent'), g.hand(PLAIN), g.hand(PLAIN, g.opp), g.hand(ITEM, g.opp)];
        pick(g, thrown);
        await g.quest(daisy);
        expect(zones(mine, kept, thrown)).toEqual([Hand, Hand, Discard]);
        expect(g.asked.at(-1).playerId).toBe(g.opp.id);
    });

    it('Bucky - Squirrel Squeak Tutor: only a Floodborn that was shifted', async () => {
        g.board('Bucky - Squirrel Squeak Tutor');
        for (let i = 0; i < 2; i++) g.hand(PLAIN, g.opp);
        await g.play(FLOODBORN);
        expect(g.opp.hand).toHaveLength(2);
        await g.play(FLOODBORN, undefined, { shiftOnto: g.board(LI_SHANG) });
        expect(g.opp.hand).toHaveLength(1);
    });

    it('Nothing to Hide', async () => {
        g.hand(PLAIN, g.opp);
        await g.play('Nothing to Hide');
        expect([g.me.hand.length, g.opp.hand.length]).toEqual([1, 1]);
    });

    it('Perplexing Signposts: a character of yours, and the item is banished', async () => {
        const [signposts, mine, theirs] = [g.board('Perplexing Signposts'), g.board(PLAIN), g.board(BIG, g.opp)];
        pick(g, theirs, mine);
        await g.use(signposts);
        expect(zones(signposts, mine, theirs)).toEqual([Discard, Hand, Play]);
    });

    it('Gruesome and Grim: cost 4 or less, Rush, banished at the end of the turn', async () => {
        const [card, dear, target] = [g.hand(PLAIN), g.hand(BIG), g.board(WEAK, g.opp, { exerted: true })];
        pick(g, dear, card);
        await g.play('Gruesome and Grim');
        expect([...zones(card, dear), readyInk(g)]).toEqual([Play, Hand, 27]);
        expect(await canChallenge(g, card, target)).toBe(true);
        expect(card.zone).toBe(Play);
        await g.pass();
        expect(card.zone).toBe(Discard);
    });
});

describe('lore', () => {
    it("The Sorcerer's Spellbook: ⟳ and 1 ⬡", async () => {
        const book = g.board("The Sorcerer's Spellbook");
        await g.use(book);
        expect([g.me.lore, book.ready, readyInk(g)]).toEqual([1, false, 29]);
    });

    it('Honest John - Not That Honest: a Floodborn of yours', async () => {
        g.board('Honest John - Not That Honest');
        g.opp.lore = 5;
        await g.play(HUNNY);
        expect(g.opp.lore).toBe(5);
        await g.play(FLOODBORN);
        expect([g.me.lore, g.opp.lore]).toEqual([0, 4]);
    });

    it('Shere Khan - Menacing Predator: your characters, and only characters', async () => {
        const [khan, other] = [g.board('Shere Khan - Menacing Predator'), g.board(PLAIN)];
        await g.challenge(other, g.board(PLACE, g.opp));
        expect(g.me.lore).toBe(0);
        await g.challenge(khan, victim());
        expect(g.me.lore).toBe(1);
        const [attacker, mine] = [g.board(PLAIN, g.opp), g.board(BIG, g.me, { exerted: true })];
        await g.pass();
        await g.challenge(attacker, mine);
        expect(g.me.lore).toBe(1);
    });
});

describe('damage and banishing', () => {
    it('Cheshire Cat - From the Shadows: ⟳, a damaged character', async () => {
        const [cat, hurt, whole] = [g.board('Cheshire Cat - From the Shadows'), g.board(BIG, g.opp, { damage: 1 }), g.board(PLAIN, g.opp)];
        pick(g, whole, hurt);
        await g.use(cat);
        expect([...zones(hurt, whole), cat.ready]).toEqual([Discard, Play, false]);
    });

    it('Ring the Bell: a damaged character', async () => {
        const [hurt, whole] = [g.board(BIG, g.opp, { damage: 1 }), g.board(PLAIN, g.opp)];
        pick(g, whole, hurt);
        await g.play('Ring the Bell');
        expect(zones(hurt, whole)).toEqual([Discard, Play]);
    });

    it('Queen of Hearts - Quick-Tempered: a damaged opposing character', async () => {
        const [hurt, whole, mine] = [g.board(BIG, g.opp, { damage: 1 }), g.board(PLAIN, g.opp), g.board(BIG, g.me, { damage: 1 })];
        pick(g, mine, whole, hurt);
        await g.play('Queen of Hearts - Quick-Tempered');
        expect(damage(hurt, whole, mine)).toEqual([2, 0, 1]);
    });

    it('The Most Diabolical Scheme: a Villain of yours for any character', async () => {
        const [villain, other, target] = [g.board(VILLAIN), g.board(PLAIN), g.board(BIG, g.opp)];
        pick(g, other, villain, target);
        g.answer = (inner => choice => offered(choice).includes(villain.instanceId) && villain.zone === Play && !offered(choice).includes(target.instanceId)
            ? [villain.instanceId] : offered(choice).includes(target.instanceId) ? [target.instanceId] : inner!(choice))(g.answer);
        await g.play('The Most Diabolical Scheme');
        expect(zones(villain, other, target)).toEqual([Discard, Play, Discard]);
        const second = g.board(BIG, g.opp); // no Villain is left
        pick(g, second);
        await g.play('The Most Diabolical Scheme');
        expect(zones(other, second)).toEqual([Play, Play]);
    });

    it('Strength of a Raging Fire: the characters you have in play', async () => {
        const target = g.board(BIG, g.opp);
        g.board(PLACE); g.board(ITEM);
        for (let i = 0; i < 3; i++) g.board(WEAK);
        pick(g, target);
        await g.play('Strength of a Raging Fire');
        expect(target.damage).toBe(3);
    });

    it('Chief Bogo - Respected Officer: each opposing character', async () => {
        g.board('Chief Bogo - Respected Officer');
        const cards = [g.board(BIG, g.opp), g.board(PLAIN, g.opp), g.board(PLACE, g.opp), g.board(BIG)];
        await g.play(HUNNY);
        expect(damage(...cards)).toEqual([0, 0, 0, 0]);
        await g.play(FLOODBORN);
        expect(damage(...cards)).toEqual([1, 1, 0, 0]);
    });

    it('Robin Hood - Capable Fighter: ⟳, 1 damage', async () => {
        const [robin, target] = [g.board('Robin Hood - Capable Fighter'), g.board(BIG, g.opp)];
        pick(g, target);
        await g.use(robin);
        expect([target.damage, robin.ready]).toEqual([1, false]);
    });

    it('Jasmine - Heir of Agrabah: up to 1 from a character of yours', async () => {
        const [mine, theirs] = [g.board(BIG, g.me, { damage: 2 }), g.board(BIG, g.opp, { damage: 2 })];
        pick(g, theirs, mine);
        await g.play('Jasmine - Heir of Agrabah');
        expect(damage(mine, theirs)).toEqual([1, 2]);
    });

    it('Mother Gothel - Withered and Wicked enters with 3 damage', async () => {
        const gothel = await g.play('Mother Gothel - Withered and Wicked');
        expect([gothel.damage, gothel.zone]).toEqual([3, Play]);
    });

    it('Beast - Selfless Protector takes the damage of your others, from effects and challenges', async () => {
        const [beast, mine, theirs] = [g.board('Beast - Selfless Protector'), g.board(BIG, g.me, { exerted: true }), g.board(BIG, g.opp)];
        await g.play(FIRE, mine);
        expect(damage(beast, mine)).toEqual([2, 0]);
        await g.play(FIRE, theirs);
        expect(damage(beast, theirs)).toEqual([2, 2]);
        const attacker = g.board(PLAIN, g.opp); // 3 ¤
        await g.pass();
        await g.challenge(attacker, mine);
        expect([...damage(beast, mine), attacker.zone]).toEqual([5, 0, Discard]);
    });

    it('Beast - Selfless Protector: after Resist, and the price of Teeth and Ambitions is still paid (official ruling)', async () => {
        const [beast, prince, theirs] = [g.board('Beast - Selfless Protector'), g.board('The Prince - Never Gives Up'), g.board(BIG, g.opp)];
        pick(g, prince, theirs);
        await g.play('Teeth and Ambitions');
        expect(damage(beast, prince, theirs)).toEqual([1, 0, 2]);
    });

    it('Beast - Selfless Protector can be banished that way', async () => {
        const [beast, mine] = [g.board('Beast - Selfless Protector', g.me, { damage: 7 }), g.board(BIG)];
        await g.play(FIRE, mine);
        expect([beast.zone, mine.zone, mine.damage]).toEqual([Discard, Play, 0]);
    });

    it('Fang Crossbow: -2 ¤, or banish a Dragon', async () => {
        const [first, second] = [g.board('Fang Crossbow'), g.board('Fang Crossbow')];
        const [dragon, other] = [g.board('Mushu - Majestic Dragon', g.opp), g.board(BIG, g.opp)];
        pick(g, other);
        await g.use(first);
        expect([...strength(g, other, dragon), first.ready, readyInk(g)]).toEqual([4, 4, false, 28]);
        pick(g, other, dragon);
        await g.use(second, undefined, {}, 1);
        expect(zones(second, dragon, other)).toEqual([Discard, Discard, Play]);
    });
});

describe('¤ and keywords', () => {
    it.each(['Donald Duck - Sleepwalker', 'Tigger - One of a Kind'])('%s: +2 ¤ for each action this turn', async name => {
        const [card, target] = [g.board(name), g.board(BIG, g.opp)];
        const [base] = strength(g, card);
        await g.play(ITEM);
        expect(strength(g, card)).toEqual([base]);
        await g.play(FIRE, target);
        await g.play(FIRE, target);
        expect(strength(g, card)).toEqual([base + 4]);
        await g.pass();
        expect(strength(g, card)).toEqual([base]);
    });

    it('What Did You Call Me?: a damaged character', async () => {
        const [hurt, whole] = [g.board(PLAIN, g.me, { damage: 1 }), g.board(PLAIN)];
        pick(g, whole, hurt);
        await g.play('What Did You Call Me?');
        expect(strength(g, hurt, whole)).toEqual([6, 3]);
        await g.pass();
        expect(strength(g, hurt)).toEqual([3]);
    });

    it('Cruella De Vil - Perfectly Wretched: -2 ¤ for an opposing character', async () => {
        const [cruella, theirs] = [g.board('Cruella De Vil - Perfectly Wretched'), g.board(BIG, g.opp)];
        pick(g, cruella, theirs);
        await g.quest(cruella);
        expect(strength(g, cruella, theirs)).toEqual([4, 4]);
    });

    it('Lawrence - Jealous Manservant: +4 ¤ without damage', async () => {
        const lawrence = g.board('Lawrence - Jealous Manservant');
        expect(strength(g, lawrence)).toEqual([4]);
        await g.play(FIRE, lawrence);
        expect(strength(g, lawrence)).toEqual([0]);
        await g.play('Hold Still', lawrence);
        expect(strength(g, lawrence)).toEqual([4]);
    });

    it('Cogsworth - Grandfather Clock: your others have Resist +1', () => {
        const cards = [g.board('Cogsworth - Grandfather Clock'), g.board(PLAIN), g.board(PLAIN, g.opp)];
        expect(cards.map(card => resist(g, card))).toEqual([0, 1, 0]);
    });

    it.each(['Magic Broom - Industrial Model', 'Mouse Armor'])('%s: Resist +1 until the start of your next turn', async name => {
        const [mine, other] = [g.board(PLAIN), g.board(PLAIN)];
        pick(g, mine);
        if (name === 'Mouse Armor') await g.use(g.board(name)); else await g.play(name);
        expect([resist(g, mine), resist(g, other)]).toEqual([1, 0]);
        await g.pass();
        expect(resist(g, mine)).toBe(1);
        await g.pass();
        expect(resist(g, mine)).toBe(0);
    });

    it.each([['Legend of the Sword in the Stone', 3], ['Last Cannon', 3], ['Charge!', 2]])('%s: Challenger +%i this turn', async (name, bonus) => {
        const [mine, other, theirs] = [g.board(PLAIN), g.board(PLAIN), g.board(BIG, g.opp, { exerted: true })]; // 3 ¤ and 5 ⛉ against 6 ¤ and 7 ⛉
        pick(g, mine);
        const item = name === 'Last Cannon' && g.board(name);
        await (item ? g.use(item) : g.play(name));
        if (item) expect([item.zone, readyInk(g)]).toEqual([Discard, 29]);
        const shield = name === 'Charge!' ? 2 : 0;
        expect([resist(g, mine), resist(g, other), ...strength(g, mine)]).toEqual([shield, 0, 3]);
        await g.challenge(mine, theirs);
        expect([theirs.damage, mine.zone]).toEqual([3 + bonus, shield ? Play : Discard]);
        if (!shield) return;
        expect(mine.damage).toBe(4);
        await g.pass();
        expect(resist(g, mine)).toBe(0);
    });

    it("Peter Pan's Shadow - Not Sewn On: your others with Rush have Evasive", async () => {
        g.board("Peter Pan's Shadow - Not Sewn On");
        const cards = [g.board(RUSH), g.board(PLAIN), g.board(RUSH, g.opp)];
        const evasive = () => cards.map(card => keywords(g, card).includes('evasive'));
        expect(evasive()).toEqual([true, false, false]);
        await g.play('Cut to the Chase', cards[1]);
        expect(evasive()).toEqual([true, true, false]);
    });

    it('Li Shang - Archery Instructor: your characters have Evasive this turn', async () => {
        const [shang, mine, theirs] = [g.board(LI_SHANG), g.board(PLAIN), g.board(PLAIN, g.opp)];
        await g.quest(shang);
        const evasive = () => [shang, mine, theirs].map(card => keywords(g, card).includes('evasive'));
        expect(evasive()).toEqual([true, true, false]);
        await g.pass();
        expect(evasive()).toEqual([false, false, false]);
    });
});

describe('readying and challenging', () => {
    it('Scar - Vicious Cheater: may ready, and then can\'t quest', async () => {
        const scar = g.board('Scar - Vicious Cheater');
        await g.challenge(scar, g.board(PLACE, g.opp, { damage: 3 }));
        expect(scar.ready).toBe(false);
        scar.ready = true;
        decline(g);
        await g.challenge(scar, victim());
        expect(scar.ready).toBe(false);
        scar.ready = true;
        pick(g);
        await g.challenge(scar, victim());
        expect(scar.ready).toBe(true);
        expect(await canQuest(g, scar)).toBe(false);
        expect(await canChallenge(g, scar, victim())).toBe(true);
    });

    it('Go the Distance: a damaged character of yours, which can\'t quest, and a card', async () => {
        const [hurt, whole, theirs] = [g.board(PLAIN, g.me, { exerted: true, damage: 1 }), g.board(PLAIN, g.me, { exerted: true }), g.board(PLAIN, g.opp, { exerted: true, damage: 1 })];
        pick(g, whole, theirs, hurt);
        await g.play('Go the Distance');
        expect([hurt.ready, whole.ready, theirs.ready, g.me.hand.length]).toEqual([true, false, false, 1]);
        expect(await canQuest(g, hurt)).toBe(false);
    });

    it('Namaari - Morning Mist and Pick a Fight: ready characters', async () => {
        const [namaari, mine, other, target] = [g.board('Namaari - Morning Mist'), g.board(PLAIN), g.board(PLAIN), g.board(BIG, g.opp)];
        await g.play('Pick a Fight', mine);
        expect(await canChallenge(g, other, target)).toBe(false);
        expect(await canChallenge(g, mine, target)).toBe(true);
        expect(await canChallenge(g, namaari, g.board(BIG, g.opp))).toBe(true);
    });
});
