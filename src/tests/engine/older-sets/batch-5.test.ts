import { beforeEach, describe, expect, it } from 'vitest';
import type { CardInstance } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';
import * as t from '../set-13/helpers';
import { FIRE, canQuest, choosable, damage, ids, mode, readyInk, strength, testMays } from './helpers';

/** Set 5: cards no other test plays (scripts/unplayed.py). */
const { BIG, EVASIVE, HUNNY, ITEM, PLACE, PLAIN, SONG, WEAK, Deck, Discard, Hand, Play, canChallenge, decline, deckTop, keywords, offered, pick, resist, stat, top, zones } = t;
const HYENA = 'Banzai - Gluttonous Predator'; // cost 2, 3 ¤, 2 ⛉
const PETE = 'Pete - Rotten Guy'; // cost 4, 1 ¤, 5 ⛉
const QUEEN = 'The Queen - Regal Monarch'; // cost 1, 2 ¤, 2 ⛉
const KNIGHT = 'Happy - Lively Knight'; // cost 1, 2 ¤, 1 ⛉
const ARTHUR = 'Arthur - Wart'; // cost 2, 2 ¤, 2 ⛉
const SNOW_WHITE = 'Snow White - Unexpected Houseguest';
const MINNIE = 'Minnie Mouse - Beloved Princess'; // cost 2, 2 ¤, 3 ⛉
const GROTTO = "Ariel's Grotto - A Secret Place"; // 7 ⛉, 0 ◊

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });
const discard = (name: string, player = g.me) => g.add(player, name, Discard);
const lore = (...cards: CardInstance[]) => cards.map(card => stat(g, card, 'lore'));
const has = (keyword: string, ...cards: CardInstance[]) => cards.map(card => keywords(g, card).includes(keyword));
const victim = (name = WEAK) => g.board(name, g.opp, { exerted: true, damage: name === WEAK ? 2 : 0 });
const nextTurn = async () => { await g.pass(); await g.pass(); };

describe('"may"', () => testMays(() => g, [
    ['Prince Naveen - Ukulele Player', () => {
        const [dear, song, action] = [g.hand('Look at This Family'), g.hand(SONG), g.hand(FIRE)]; // costs 7, 2 and 1
        return { act: async () => { await g.play('Prince Naveen - Ukulele Player'); expect(readyInk(g)).toBe(26); }, picks: [dear, action, song], value: () => zones(song, dear, action) };
    }, [Hand, Hand, Hand], [Discard, Hand, Hand]],
    ['Minnie Mouse - Drum Major, shifted', () => {
        const base = g.board(MINNIE);
        const [wanted] = [g.add(g.me, BIG, Deck), ...Array.from({ length: 3 }, () => g.add(g.me, ITEM, Deck))];
        for (const card of g.me.deck) if (card !== wanted) card.type = 'Item';
        return { act: () => g.play('Minnie Mouse - Drum Major', undefined, { shiftOnto: base }), picks: [wanted], value: () => wanted.zone === Deck && top(g.me) === wanted };
    }, false, true],
    ['Sven - Reindeer Steed', () => {
        const mine = g.board(PLAIN, g.me, { exerted: true });
        return {
            act: async () => {
                await g.play('Sven - Reindeer Steed');
                if (mine.ready) expect([await canQuest(g, mine), await canChallenge(g, mine, victim())]).toEqual([false, false]);
            },
            picks: [mine], value: () => mine.ready,
        };
    }, false, true],
    ['Minnie Mouse - Compassionate Friend', () => {
        const [minnie, hurt] = [g.board('Minnie Mouse - Compassionate Friend'), g.board(BIG, g.me, { damage: 5 })];
        return { act: () => g.quest(minnie), picks: [hurt], value: () => hurt.damage };
    }, 5, 3],
    ['Madam Mim - Elephant, moving damage', () => {
        const [mim, theirs] = [g.board('Madam Mim - Elephant', g.me, { damage: 3 }), g.board(BIG, g.opp)];
        return { act: async () => { await g.pass(); expect(mim.damage).toBe(3); await g.pass(); }, picks: [theirs], value: () => damage(mim, theirs) };
    }, [3, 0], [1, 2]],
    ['Ed - Laughing Hyena', () => {
        const [hurt, fresh] = [g.board(BIG, g.opp, { damage: 1 }), g.board(BIG, g.opp)];
        return { act: () => g.play('Ed - Laughing Hyena'), picks: [fresh, hurt], only: [hurt], value: () => damage(hurt, fresh) };
    }, [1, 0], [3, 0]],
    ['Clarabelle - Clumsy Guest', () => {
        const item = g.board(ITEM, g.opp);
        return { act: async () => { await g.play('Clarabelle - Clumsy Guest'); expect(readyInk(g)).toBe(item.zone === Discard ? 27 : 29); }, picks: [item], value: () => item.zone };
    }, Play, Discard],
    ['Pete - Steamboat Rival', () => {
        g.board(PETE);
        const [mine, theirs] = [g.board(WEAK), g.board(BIG, g.opp)];
        return { act: () => g.play('Pete - Steamboat Rival'), picks: [mine, theirs], only: [theirs], value: () => zones(mine, theirs) };
    }, [Play, Play], [Play, Discard]],
    ['Tanana - Wise Woman, a character', () => {
        const hurt = g.board(BIG, g.me, { damage: 3 });
        return { act: () => g.play('Tanana - Wise Woman'), picks: [hurt], value: () => hurt.damage };
    }, 3, 2],
    ['Tanana - Wise Woman, a location', () => {
        const hurt = g.board(PLACE, g.me, { damage: 3 });
        return { act: () => g.play('Tanana - Wise Woman'), picks: [hurt], value: () => hurt.damage };
    }, 3, 2],
    ["Basil's Magnifying Glass", () => {
        const glass = g.board("Basil's Magnifying Glass");
        const [character, item] = deckTop(g, g.me, PLAIN, ITEM, BIG);
        return { act: async () => { await g.use(glass); expect([glass.ready, readyInk(g), character.zone]).toEqual([false, 28, Deck]); }, picks: [character, item], value: () => item.zone };
    }, Deck, Hand],
    ['Stitch - Team Underdog', () => {
        const theirs = g.board(BIG, g.opp);
        return { act: () => g.play('Stitch - Team Underdog'), picks: [theirs], value: () => theirs.damage };
    }, 0, 2],
    ['Yzma - Unjustly Treated', () => {
        g.board('Yzma - Unjustly Treated');
        const [mine, theirs] = [g.board(BIG), g.board(BIG, g.opp)];
        return { act: () => g.challenge(mine, victim()), picks: [theirs], value: () => theirs.damage };
    }, 0, 1],
    ['Kronk - Head of Security', () => {
        const [kronk, cheap, dear] = [g.board('Kronk - Head of Security'), g.hand(PLAIN), g.hand(BIG)];
        return { act: () => g.challenge(kronk, victim()), picks: [dear, cheap], only: [cheap], value: () => [...zones(cheap, dear), readyInk(g)] };
    }, [Hand, Hand, 30], [Play, Hand, 30]],
    ['Simba - Son of Mufasa, an item', () => {
        const [character, item] = [g.board(WEAK, g.opp), g.board(ITEM, g.opp)];
        return { act: () => g.play('Simba - Son of Mufasa'), picks: [character, item], only: [item], value: () => zones(character, item) };
    }, [Play, Play], [Play, Discard]],
    ['Simba - Son of Mufasa, a location', () => {
        const place = g.board(PLACE, g.opp);
        return { act: () => g.play('Simba - Son of Mufasa'), picks: [place], value: () => place.zone };
    }, Play, Discard],
]));

describe('only if', () => {
    it('Minnie Mouse - Drum Major: nothing without Shift', async () => {
        const before = top(g.me);
        await g.play('Minnie Mouse - Drum Major');
        expect([g.asked.length, top(g.me) === before]).toEqual([0, true]);
    });
    it('Fix-It Felix, Jr. - Delighted Sightseer: a location of yours', async () => {
        g.board(PLACE, g.opp);
        await g.play('Fix-It Felix, Jr. - Delighted Sightseer');
        expect(g.me.hand).toHaveLength(0);
        g.board(PLACE);
        await g.play('Fix-It Felix, Jr. - Delighted Sightseer');
        expect(g.me.hand).toHaveLength(1);
    });
    it('Pete - Steamboat Rival: another Pete of yours', async () => {
        const theirs = g.board(PETE, g.opp);
        await g.play('Pete - Steamboat Rival');
        expect(theirs.zone).toBe(Play);
    });
    it('Yzma - Unjustly Treated and Kronk - Head of Security: not in the opponent\'s turn', async () => {
        g.board('Yzma - Unjustly Treated');
        const [kronk, held, attacker, watcher] = [g.board('Kronk - Head of Security', g.me, { exerted: true }), g.hand(PLAIN), g.board(HUNNY, g.opp), g.board(BIG, g.opp)];
        await g.pass();
        await g.challenge(attacker, kronk);
        expect([...zones(attacker, held), watcher.damage]).toEqual([Discard, Hand, 0]);
    });
    it('Mickey Mouse - Enthusiastic Dancer: +2 ¤ with Minnie Mouse', () => {
        const mickey = g.board('Mickey Mouse - Enthusiastic Dancer');
        g.board(MINNIE, g.opp);
        expect(strength(g, mickey)).toEqual([2]);
        g.board(MINNIE);
        expect(strength(g, mickey)).toEqual([4]);
    });
    it('Bashful - Adoring Knight: Bodyguard with Snow White', () => {
        const bashful = g.board('Bashful - Adoring Knight');
        g.board(SNOW_WHITE, g.opp);
        expect(has('bodyguard', bashful)).toEqual([false]);
        g.board(SNOW_WHITE);
        expect(has('bodyguard', bashful)).toEqual([true]);
    });
    it('Ratigan - Raging Rat: +2 ¤ with damage', async () => {
        const ratigan = g.board('Ratigan - Raging Rat');
        expect(strength(g, ratigan)).toEqual([1]);
        await g.play(FIRE, ratigan);
        expect(strength(g, ratigan)).toEqual([3]);
    });
    it('Ratigan - Party Crasher: your damaged characters +2 ¤', () => {
        const ratigan = g.board('Ratigan - Party Crasher', g.me, { damage: 1 });
        expect(strength(g, ratigan, g.board(PLAIN, g.me, { damage: 1 }), g.board(PLAIN), g.board(PLAIN, g.opp, { damage: 1 }))).toEqual([7, 5, 3, 3]);
    });
    it("Ratigan's Party - Seedy Back Room: +2 ◊ with a damaged character here", async () => {
        const [party, mine] = [g.board("Ratigan's Party - Seedy Back Room"), g.board(BIG)];
        g.board(BIG, g.me, { damage: 1 });
        await g.move(mine, party);
        expect(lore(party)).toEqual([0]);
        await g.play(FIRE, mine);
        expect(lore(party)).toEqual([2]);
    });
    it("Pacha - Emperor's Guide: 1 lore for an item, 1 for a location, in your turn", async () => {
        g.board("Pacha - Emperor's Guide");
        g.board(ITEM, g.opp);
        await nextTurn();
        expect(g.me.lore).toBe(0);
        g.board(ITEM);
        await g.pass();
        expect(g.me.lore).toBe(0);
        await g.pass();
        expect(g.me.lore).toBe(1);
        g.board(GROTTO);
        await nextTurn();
        expect(g.me.lore).toBe(3);
    });
});

describe('counting', () => {
    it('Kristoff - Reindeer Keeper: 1 less for each song in your discard', () => {
        const kristoff = g.hand('Kristoff - Reindeer Keeper');
        discard(SONG); discard(SONG); discard(FIRE); discard(SONG, g.opp);
        expect(g.cost(kristoff)).toBe(7);
    });
    it('Sheriff of Nottingham - Bushel Britches: 1 less for each item', () => {
        const sheriff = g.hand('Sheriff of Nottingham - Bushel Britches');
        g.board(ITEM); g.board(ITEM); g.board(PLACE); g.board(ITEM, g.opp);
        expect(g.cost(sheriff)).toBe(7);
    });
    it('The Queen - Fairest of All: +1 ◊ for each other Queen', () => {
        const queen = g.board('The Queen - Fairest of All');
        g.board(QUEEN, g.opp);
        expect(lore(queen)).toEqual([1]);
        g.board(QUEEN); g.board(QUEEN);
        expect(lore(queen)).toEqual([3]);
    });
    it('Shenzi - Head Hyena: +1 ¤ for each other Hyena, 2 lore when a Hyena challenges a damaged character', async () => {
        const [shenzi, hyena, other] = [g.board('Shenzi - Head Hyena'), g.board(HYENA), g.board(PLAIN)];
        g.board(HYENA, g.opp);
        expect(strength(g, shenzi)).toEqual([4]);
        await g.challenge(other, victim());
        expect(g.me.lore).toBe(0);
        await g.challenge(shenzi, victim(PLAIN));
        expect(g.me.lore).toBe(0);
        await g.challenge(hyena, victim());
        expect(g.me.lore).toBe(2);
    });
    it('Wreck-It Ralph - Demolition Dude: readied, 1 lore for each damage', async () => {
        const ralph = g.board('Wreck-It Ralph - Demolition Dude', g.me, { damage: 2 });
        await nextTurn();
        expect(g.me.lore).toBe(0); // he was ready already
        ralph.ready = false;
        await nextTurn();
        expect([ralph.ready, g.me.lore]).toEqual([true, 2]);
        ralph.ready = false;
        pick(g, ralph);
        await g.play('Sven - Reindeer Steed');
        expect([ralph.ready, g.me.lore]).toEqual([true, 4]);
    });
});

describe('¤, ◊ and keywords for a while', () => {
    it('Vanellope von Schweetz - Candy Mechanic: -1 ¤ until your next turn', async () => {
        const [vanellope, mine, theirs] = [g.board('Vanellope von Schweetz - Candy Mechanic'), g.board(PLAIN), g.board(BIG, g.opp)];
        pick(g, mine, theirs);
        await g.quest(vanellope);
        await g.pass();
        expect(strength(g, mine, theirs)).toEqual([3, 5]);
        await g.pass();
        expect(strength(g, theirs)).toEqual([6]);
    });
    it('Maid Marian - Lady of the Lists: -5 ¤ until your next turn', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(BIG, g.opp)];
        pick(g, mine, theirs);
        await g.play('Maid Marian - Lady of the Lists');
        await g.pass();
        expect(strength(g, mine, theirs)).toEqual([3, 1]);
        await g.pass();
        expect(strength(g, theirs)).toEqual([6]);
    });
    it('Ruby Chromicon: +1 ¤ this turn', async () => {
        const [ruby, mine] = [g.board('Ruby Chromicon'), g.board(PLAIN)];
        pick(g, mine);
        await g.use(ruby);
        expect([...strength(g, mine), ruby.ready]).toEqual([4, false]);
        await g.pass();
        expect(strength(g, mine)).toEqual([3]);
    });
    it('Prince John - Opportunistic Briber: +2 ¤ this turn for each item played', async () => {
        const john = g.board('Prince John - Opportunistic Briber');
        await g.play(HUNNY);
        expect(strength(g, john)).toEqual([1]);
        await g.play(ITEM); await g.play(ITEM);
        expect(strength(g, john)).toEqual([5]);
        await g.pass();
        expect(strength(g, john)).toEqual([1]);
    });
    it('Medal of Heroes: one of yours +2 ◊ this turn', async () => {
        const [medal, mine, theirs] = [g.board('Medal of Heroes'), g.board(PLAIN), g.board(PLAIN, g.opp)];
        pick(g, theirs, mine);
        await g.use(medal);
        expect([...lore(mine, theirs), medal.zone, readyInk(g)]).toEqual([4, 2, Discard, 28]);
        await g.pass();
        expect(lore(mine)).toEqual([2]);
    });
    it('Duck for Cover!: Resist +1 and Evasive this turn', async () => {
        const mine = g.board(PLAIN);
        await g.play('Duck for Cover!', mine);
        expect([resist(g, mine), ...has('evasive', mine)]).toEqual([1, true]);
        await g.pass();
        expect([resist(g, mine), ...has('evasive', mine)]).toEqual([0, false]);
    });
    it('Vanellope von Schweetz - Random Roster Racer: Evasive until your next turn', async () => {
        const [vanellope, other] = [await g.play('Vanellope von Schweetz - Random Roster Racer'), g.board(PLAIN)];
        expect(has('evasive', vanellope, other)).toEqual([true, false]);
        await g.pass();
        expect(has('evasive', vanellope)).toEqual([true]);
        await g.pass();
        expect(has('evasive', vanellope)).toEqual([false]);
    });
    it('Merlin - Back from Bermuda: your Arthurs Resist +1', () => {
        const merlin = g.board('Merlin - Back from Bermuda');
        expect([g.board(ARTHUR), g.board(HUNNY), g.board(ARTHUR, g.opp), merlin].map(card => resist(g, card))).toEqual([1, 0, 0, 0]);
    });
    it.each([['Rafiki - Shaman Duelist', 5], ['Hypnotic Strength', 5], ['Sneezy - Noisy Knight', 4]])('%s: Challenger this turn', async (name, dealt) => {
        const [theirs, second] = [g.board(BIG, g.opp, { exerted: true }), g.board(BIG, g.opp, { exerted: true })];
        const attacker = name === 'Rafiki - Shaman Duelist' ? await g.play(name) : g.board(name === 'Hypnotic Strength' ? PLAIN : KNIGHT);
        if (attacker.fullName !== name) { pick(g, attacker); await g.play(name); }
        await g.challenge(attacker, theirs);
        expect([theirs.damage, g.me.hand.length]).toEqual([dealt, name === 'Hypnotic Strength' ? 1 : 0]);
        expect(second.damage).toBe(0);
        await g.pass();
        expect(has('challenger', attacker)).toEqual([false]);
    });
    it('Sneezy - Noisy Knight: a Knight, himself included', async () => {
        const [knight, other] = [g.board(KNIGHT), g.board(PLAIN)];
        pick(g, other, knight);
        const sneezy = await g.play('Sneezy - Noisy Knight');
        expect(choosable(g)).toEqual(ids(knight, sneezy));
    });
    it('Magical Aid: Challenger +3, and back to the hand when banished in a challenge this turn', async () => {
        const [mine, other, theirs] = [g.board(WEAK), g.board(WEAK), g.board(BIG, g.opp, { exerted: true })];
        await g.play('Magical Aid', mine);
        await g.challenge(mine, theirs);
        expect([theirs.damage, mine.zone]).toEqual([4, Hand]);
        await g.challenge(other, theirs);
        expect(other.zone).toBe(Discard);
    });
});

describe('challenging, playing and lore', () => {
    it('Alan-a-Dale - Rockin\' Rooster: 1 lore for a song', async () => {
        g.board("Alan-a-Dale - Rockin' Rooster");
        await g.play(FIRE, g.board(BIG));
        expect(g.me.lore).toBe(0);
        await g.play(SONG);
        expect(g.me.lore).toBe(1);
    });
    it("Donald Duck - Daisy's Date: each opponent loses 1 lore", async () => {
        g.me.lore = g.opp.lore = 3;
        await g.challenge(g.board("Donald Duck - Daisy's Date"), victim());
        expect([g.me.lore, g.opp.lore]).toEqual([3, 2]);
    });
    it('Minnie Mouse - Dazzling Dancer: 1 lore when she or a Mickey Mouse challenges', async () => {
        const [minnie, mickey, other] = [g.board('Minnie Mouse - Dazzling Dancer'), g.board(PLAIN), g.board(BIG)];
        await g.challenge(other, victim());
        expect(g.me.lore).toBe(0);
        await g.challenge(mickey, victim());
        expect(g.me.lore).toBe(1);
        await g.challenge(minnie, victim());
        expect(g.me.lore).toBe(2);
    });
    it('Iago - Fake Flamingo: the next action, 2 less', async () => {
        const [iago, action, character] = [g.board('Iago - Fake Flamingo'), g.hand('Finders Keepers'), g.hand(BIG)];
        await g.quest(iago);
        expect([g.cost(action), g.cost(character)]).toEqual([3, 6]);
        await g.play(SONG);
        expect([g.cost(action), readyInk(g)]).toEqual([5, 30]);
    });
});

describe('exerting, banishing, damage and healing', () => {
    it('Anna - Mystical Majesty: all opposing characters', async () => {
        const cards = [g.board(BIG, g.opp), g.board(WEAK, g.opp), g.board(WEAK)];
        await g.play('Anna - Mystical Majesty');
        expect(cards.map(card => card.ready)).toEqual([false, false, true]);
    });
    it('Anna - Eager Acolyte: the opponent chooses a ready character', async () => {
        const [exerted, a, b, mine] = [g.board(PLAIN, g.opp, { exerted: true }), g.board(BIG, g.opp), g.board(WEAK, g.opp), g.board(WEAK)];
        pick(g, mine, exerted, b);
        await g.play('Anna - Eager Acolyte');
        expect([a, b, mine].map(card => card.ready)).toEqual([true, false, true]);
        expect([g.asked.at(-1).playerId, choosable(g)]).toEqual([g.opp.id, ids(a, b)]);
    });
    it('Madam Mim - Elephant: banished, or another of yours returns', async () => {
        mode(g, /return/i);
        expect((await g.play('Madam Mim - Elephant')).zone).toBe(Discard); // nobody to return
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        mode(g, /return/i, theirs, mine);
        expect(zones(await g.play('Madam Mim - Elephant'), mine, theirs)).toEqual([Play, Hand, Play]);
        const other = g.board(PLAIN);
        mode(g, /banish/i);
        expect(zones(await g.play('Madam Mim - Elephant'), other)).toEqual([Discard, Play]);
    });
    it('Retrosphere: a character, item or location with cost 3 or less', async () => {
        const [big, ...small] = [g.board(PLAIN, g.opp), g.board(WEAK, g.opp), g.board(ITEM, g.opp), g.board(PLACE, g.opp)];
        for (const card of small) {
            const sphere = g.board('Retrosphere');
            pick(g, big, card);
            await g.use(sphere);
            expect(zones(sphere, big, card)).toEqual([Discard, Play, Hand]);
        }
        expect(readyInk(g)).toBe(24);
    });
    it('Healing Decanter: up to 2 damage', async () => {
        const [decanter, mine] = [g.board('Healing Decanter'), g.board(BIG, g.me, { damage: 3 })];
        pick(g, mine);
        await g.use(decanter);
        expect([mine.damage, decanter.ready]).toEqual([1, false]);
    });
    it('Tug-of-War: 1 to each without Evasive, or 3 to each with', async () => {
        const [plain, evasive, mine] = [g.board(BIG, g.opp), g.board(EVASIVE, g.opp), g.board(BIG)];
        mode(g, /without/i);
        await g.play('Tug-of-War');
        expect(damage(plain, evasive, mine)).toEqual([1, 0, 0]);
        mode(g, /3 damage/i);
        await g.play('Tug-of-War');
        expect([...damage(plain, mine), evasive.zone]).toEqual([1, 0, Discard]);
    });
});

describe('cards', () => {
    it.each([["a character to the hand", BIG, 'yes'], ['anything else under the deck', ITEM, 'yes'], ['a character not taken under the deck', BIG, 'no']])(
        "Daisy Duck - Donald's Date: %s", async (_what, name, say) => {
            const [daisy, [card]] = [g.board("Daisy Duck - Donald's Date"), deckTop(g, g.opp, name)];
            const mine = top(g.me);
            if (say === 'no') mode(g, /bottom/i);
            await g.quest(daisy);
            expect([card.zone, top(g.me) === mine]).toEqual([name === BIG && say === 'yes' ? Hand : Deck, true]);
            if (card.zone === Deck) expect(g.opp.deck[0].instanceId).toBe(card.instanceId);
            expect(g.asked.filter(choice => choice.options.length > 1).every(choice => choice.playerId === g.opp.id)).toBe(true);
        });
    it('Invited to the Ball: characters to the hand, the rest under the deck', async () => {
        const [a, item] = deckTop(g, g.me, PLAIN, ITEM);
        await g.play('Invited to the Ball');
        expect([...zones(a, item), g.me.deck[0].instanceId]).toEqual([Hand, Deck, item.instanceId]);
        const [b, c] = deckTop(g, g.me, PLAIN, BIG);
        await g.play('Invited to the Ball');
        expect(zones(b, c)).toEqual([Hand, Hand]);
    });
    it('Merlin - Turtle: one on top, one under, when played and when he leaves', async () => {
        const [a, b] = deckTop(g, g.me, PLAIN, BIG);
        pick(g, b);
        const merlin = await g.play('Merlin - Turtle');
        expect([top(g.me).instanceId, g.me.deck[0].instanceId]).toEqual([b.instanceId, a.instanceId]);
        const [c, d] = deckTop(g, g.me, ITEM, WEAK);
        pick(g, merlin, d);
        await g.play('Dragon Fire', merlin);
        expect([merlin.zone, top(g.me).instanceId, g.me.deck[0].instanceId]).toEqual([Discard, d.instanceId, c.instanceId]);
    });
    it('Earth Giant - Living Mountain: each opponent draws', async () => {
        await g.play('Earth Giant - Living Mountain');
        expect([g.me.hand.length, g.opp.hand.length]).toEqual([0, 1]);
    });
    it('Finders Keepers: 3 cards', async () => {
        await g.play('Finders Keepers');
        expect(g.me.hand).toHaveLength(3);
    });
    it('Hypnotic Deduction: 3 cards, then 2 from the hand on top', async () => {
        const [a, b] = [g.hand(WEAK), g.hand(ITEM)];
        const drawn = deckTop(g, g.me, PLAIN, BIG, HUNNY);
        g.answer = choice => { const wanted = ids(a, b).filter(id => offered(choice).includes(id)); return wanted.length ? wanted.slice(0, choice.max ?? 1) : undefined; };
        await g.play('Hypnotic Deduction');
        expect(ids(...g.me.hand)).toEqual(ids(...drawn));
        expect(ids(...g.me.deck.slice(-2))).toEqual(ids(a, b));
    });
    it('Vision of the Future: one of 5 to the hand, the rest under the deck', async () => {
        const cards = deckTop(g, g.me, PLAIN, ITEM, BIG, WEAK, HUNNY, SONG);
        pick(g, cards[1]);
        await g.play('Vision of the Future');
        expect(ids(...g.me.hand)).toEqual(ids(cards[1]));
        expect(ids(...g.me.deck.slice(0, 4))).toEqual(ids(cards[0], cards[2], cards[3], cards[4]));
        expect(top(g.me).instanceId).toBe(cards[5].instanceId);
    });
});
