import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';
import { moveCardToZone } from '../../engine/state';
import { Game, VANILLA } from './conditions/turn-history-game';

/**
 * Deck, hand, discard and inkwell cards whose text parsed to an effect no code handled, so playing
 * them did nothing (roadmap 2.23b). Each is played here, and does what is printed on it.
 */

const PUPPY = 'Dalmatian Puppy - Tail Wagger'; // Puppy, cost 2
const LANTERN = 'Lantern'; // item, cost 2
const FLOODBORN = 'Fred - Giant-Sized';
const BIG = 'Maui - Demigod'; // cost 8
const FIRE = 'Dragon Fire'; // action, cost 5

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });

const deck = (name: string, player = g.me) => g.add(player, name, ZoneType.Deck); // on top
const discard = (name: string, player = g.me) => g.add(player, name, ZoneType.Discard);
const prefer = (...cards: CardInstance[]) => cards.forEach(c => g.prefer.add(c.instanceId));
const zones = (...cards: CardInstance[]) => cards.map(c => c.zone);
/** Pick exactly these wherever they are offered, and decline whatever offers none of them. */
const pick = (...cards: (CardInstance | string)[]) => {
    const ids = cards.map(c => typeof c === 'string' ? c : c.instanceId);
    g.answer = choice => (choice.options ?? []).map((o: any) => o.id).filter((id: string) => ids.includes(id));
};
const top = (player = g.me) => player.deck[player.deck.length - 1];
const bottom = (player = g.me) => player.deck[0];
const inkCount = (player: any, count: number) => {
    player.inkwell.splice(0);
    for (let i = 0; i < count; i++) g.add(player, VANILLA, ZoneType.Inkwell).ready = true;
};

describe('Magic Broom - Bucket Brigade', () => {
    it("shuffles a card from an opponent's discard into that player's deck", async () => {
        const theirs = discard(BIG, g.opp);
        const mine = discard(BIG);
        const before = [g.me.deck.length, g.opp.deck.length];
        pick(theirs);
        await g.play('Magic Broom - Bucket Brigade');
        expect(zones(theirs, mine)).toEqual([ZoneType.Deck, ZoneType.Discard]);
        expect([g.me.deck.length, g.opp.deck.length]).toEqual([before[0], before[1] + 1]);
        expect(g.opp.deck).toContain(theirs);
    });

    it('may choose no card', async () => {
        const mine = discard(BIG);
        pick();
        await g.play('Magic Broom - Bucket Brigade');
        expect(mine.zone).toBe(ZoneType.Discard);
    });
});

describe('Falling Down the Rabbit Hole', () => {
    it('has each player choose one of their own characters, which enters the inkwell exerted', async () => {
        const [mine, kept] = [g.board(BIG), g.board(PUPPY)];
        const [theirs, theirsKept] = [g.board(BIG, g.opp), g.board(PUPPY, g.opp)];
        prefer(mine, theirs);
        await g.play('Falling Down the Rabbit Hole');
        expect(zones(mine, kept, theirs, theirsKept)).toEqual([ZoneType.Inkwell, ZoneType.Play, ZoneType.Inkwell, ZoneType.Play]);
        expect([mine.ready, theirs.ready]).toEqual([false, false]);
        expect(g.me.inkwell).toContain(mine);
        expect(g.opp.inkwell).toContain(theirs);
        expect(g.asked.map(c => c.playerId)).toEqual([g.me.id, g.opp.id]);
    });
});

describe('Lucky - The 15th Puppy', () => {
    it('puts each character with cost 2 or less into hand and the rest on the bottom', async () => {
        const [a, b, big] = [deck(PUPPY), deck(PUPPY), deck(BIG)];
        const lucky = g.board('Lucky - The 15th Puppy');
        pick(a, b, big);
        await g.use(lucky);
        expect(zones(a, b, big)).toEqual([ZoneType.Hand, ZoneType.Hand, ZoneType.Deck]);
        expect(bottom()).toBe(big);
        expect(lucky.ready).toBe(false);
    });

    it('may leave them all', async () => {
        const [a, b, big] = [deck(PUPPY), deck(PUPPY), deck(BIG)];
        pick();
        await g.use(g.board('Lucky - The 15th Puppy'));
        expect(new Set(g.me.deck.slice(0, 3))).toEqual(new Set([a, b, big]));
    });
});

describe('HeiHei - Bumbling Rooster', () => {
    it('puts the top card into the inkwell exerted when an opponent has more ink', async () => {
        inkCount(g.me, 4); inkCount(g.opp, 6);
        const card = deck(BIG);
        pick('yes');
        await g.play('HeiHei - Bumbling Rooster');
        expect(card.zone).toBe(ZoneType.Inkwell);
        expect(card.ready).toBe(false);
    });

    it('does nothing without that, or when declined', async () => {
        inkCount(g.me, 4); inkCount(g.opp, 4);
        const card = deck(BIG);
        pick('yes');
        await g.play('HeiHei - Bumbling Rooster');
        inkCount(g.me, 4); inkCount(g.opp, 6);
        pick();
        await g.play('HeiHei - Bumbling Rooster');
        expect(card.zone).toBe(ZoneType.Deck);
    });
});

describe('The Queen - Diviner', () => {
    it('plays an item with cost 3 or less for free, exerted', async () => {
        const item = deck(LANTERN);
        const ink = g.me.inkwell.filter((c: any) => c.ready).length;
        pick(item, 'yes');
        await g.use(g.board('The Queen - Diviner'));
        expect(item.zone).toBe(ZoneType.Play);
        expect(item.ready).toBe(false);
        expect(g.me.inkwell.filter((c: any) => c.ready).length).toBe(ink);
    });

    it('puts it into hand instead when you do not play it', async () => {
        const item = deck(LANTERN);
        pick(item);
        await g.use(g.board('The Queen - Diviner'));
        expect(item.zone).toBe(ZoneType.Hand);
    });

    it('only offers items, and only offers to play a cheap one', async () => {
        const costly = deck('Eye of the Fates'); // cost 4
        const character = deck(PUPPY);
        pick(costly, character, 'yes');
        await g.use(g.board('The Queen - Diviner'));
        expect(zones(costly, character)).toEqual([ZoneType.Hand, ZoneType.Deck]);
        expect(g.me.deck.indexOf(character)).toBeLessThan(3);
    });
});

describe('Mufasa - Ruler of Pride Rock', () => {
    it('exerts the whole inkwell and returns 2 cards from it', async () => {
        inkCount(g.me, 10);
        const ink = [...g.me.inkwell];
        await g.play('Mufasa - Ruler of Pride Rock');
        expect(g.me.inkwell).toHaveLength(8);
        expect(g.me.inkwell.every((c: any) => !c.ready)).toBe(true);
        expect(g.me.hand).toHaveLength(2);
        expect(g.me.hand.every((c: any) => ink.includes(c) && c.ready)).toBe(true);
    });
});

describe('searching the deck', () => {
    it('Merlin - Intellectual Visionary finds any card, but only when he was shifted', async () => {
        const wanted = deck(BIG);
        g.me.deck.unshift(g.me.deck.pop());
        prefer(wanted);
        await g.play('Merlin - Intellectual Visionary');
        expect(wanted.zone).toBe(ZoneType.Deck);
        const base = g.board('Merlin - Crab');
        await g.play('Merlin - Intellectual Visionary', undefined, { shiftOnto: base });
        expect(wanted.zone).toBe(ZoneType.Hand);
    });

    it('Yzma - On Edge finds a Wrong Lever!, but only with a Pull the Lever! in the discard', async () => {
        const [wanted, other] = [deck('Wrong Lever!'), deck(BIG)];
        pick(wanted, other, 'yes');
        await g.play('Yzma - On Edge');
        expect(wanted.zone).toBe(ZoneType.Deck);
        discard('Pull the Lever!');
        await g.play('Yzma - On Edge');
        expect(zones(wanted, other)).toEqual([ZoneType.Hand, ZoneType.Deck]);
    });

    it('Hiro Hamada - Robotics Prodigy puts an item or a Robot on top of the shuffled deck', async () => {
        const offered = [deck(LANTERN), deck('Baymax - Low Battery'), deck(PUPPY)];
        for (const wanted of offered.slice(0, 2)) {
            pick(wanted);
            await g.use(g.board('Hiro Hamada - Robotics Prodigy'));
            expect(top()).toBe(wanted);
        }
        const ids = g.asked[g.asked.length - 1].options.map((o: any) => o.id);
        expect(ids.sort()).toEqual(offered.slice(0, 2).map(c => c.instanceId).sort());
    });

    it('Alma Madrigal - Family Matriarch leaves the card on top of the shuffled deck', async () => {
        const wanted = deck('Agustin Madrigal - Clumsy Dad');
        g.me.deck.unshift(g.me.deck.pop());
        pick(wanted, 'yes');
        await g.play('Alma Madrigal - Family Matriarch');
        expect(top()).toBe(wanted);
        expect(g.me.deck.filter((c: any) => c === wanted)).toHaveLength(1);
    });
});

describe('Mad Hatter - Eccentric Host', () => {
    const quest = async (place: string, player: any) => {
        const card = deck(BIG, player);
        pick('yes', player.id, place);
        await g.quest(g.board('Mad Hatter - Eccentric Host'));
        return card;
    };

    it("puts the top card of the chosen player's deck into their discard", async () => {
        const card = await quest('discard', g.opp);
        expect(card.zone).toBe(ZoneType.Discard);
        expect(g.opp.discard).toContain(card);
    });

    it('or leaves it on top', async () => {
        const card = await quest('top', g.me);
        expect(top()).toBe(card);
    });
});

describe('Yokai - Scientific Supervillain', () => {
    it('draws for each opposing character with no strength', async () => {
        g.board('Thomas - Wide-Eyed Recruit', g.opp); g.board('Zipper - Tiny Helper', g.opp); // 0 ¤
        g.board(PUPPY, g.opp); g.board('Zipper - Tiny Helper');
        await g.quest(g.board('Yokai - Scientific Supervillain'));
        expect(g.me.hand).toHaveLength(2);
    });
});

describe('The Return of Hercules', () => {
    it('lets each player play a character from their hand for free', async () => {
        const [mine, theirs, action] = [g.hand(BIG), g.hand(BIG, g.opp), g.hand(FIRE, g.opp)];
        inkCount(g.opp, 0);
        pick(mine, theirs, action);
        await g.play('The Return of Hercules');
        expect(zones(mine, theirs, action)).toEqual([ZoneType.Play, ZoneType.Play, ZoneType.Hand]);
        expect(g.opp.play).toContain(theirs);
    });

    it('and each may decline', async () => {
        const [mine, theirs] = [g.hand(BIG), g.hand(BIG, g.opp)];
        pick(theirs);
        await g.play('The Return of Hercules');
        expect(zones(mine, theirs)).toEqual([ZoneType.Hand, ZoneType.Play]);
    });
});

describe('Ink Geyser', () => {
    it('exerts every inkwell and returns all but 3 cards of a larger one', async () => {
        inkCount(g.me, 8); inkCount(g.opp, 2);
        await g.play('Ink Geyser');
        expect([g.me.inkwell.length, g.opp.inkwell.length]).toEqual([3, 2]);
        expect([g.me.hand.length, g.opp.hand.length]).toEqual([5, 0]);
        expect([...g.me.inkwell, ...g.opp.inkwell].every((c: any) => !c.ready)).toBe(true);
    });
});

describe('Water Has Memory', () => {
    it("keeps one card on top of the chosen player's deck and puts the rest on the bottom", async () => {
        const looked = [deck(BIG, g.opp), deck(PUPPY, g.opp), deck(LANTERN, g.opp), deck(FIRE, g.opp)];
        const mine = [...g.me.deck];
        pick(g.opp.id, looked[1]);
        await g.play('Water Has Memory');
        expect(top(g.opp)).toBe(looked[1]);
        expect(new Set(g.opp.deck.slice(0, 3))).toEqual(new Set([looked[0], looked[2], looked[3]]));
        expect(g.me.deck).toEqual(mine);
    });
});

describe('Fred - Giant-Sized', () => {
    it('reveals until a Floodborn character, which goes to hand', async () => {
        const wanted = deck(FLOODBORN);
        const over = [deck(PUPPY), deck(LANTERN)];
        const size = g.me.deck.length;
        await g.quest(g.board('Fred - Giant-Sized'));
        expect(g.me.hand).toEqual([wanted]);
        expect(zones(...over)).toEqual([ZoneType.Deck, ZoneType.Deck]);
        expect(g.me.deck).toHaveLength(size - 1);
    });

    it('takes nothing when the deck has none', async () => {
        const size = g.me.deck.length;
        await g.quest(g.board('Fred - Giant-Sized'));
        expect([g.me.hand.length, g.me.deck.length]).toEqual([0, size]);
    });
});

describe('Television Set', () => {
    it.each([
        ['a Puppy you take', PUPPY, ['yes'], ZoneType.Hand],
        ['a Puppy you do not take', PUPPY, [], ZoneType.Deck],
        ['another card', BIG, ['yes'], ZoneType.Deck],
    ])('%s', async (_label, name, answers, zone) => {
        const card = deck(name);
        pick(...answers);
        await g.use(g.board('Television Set'));
        expect(card.zone).toBe(zone);
        if (zone === ZoneType.Deck) expect(bottom()).toBe(card);
    });
});

describe('Lady Tremaine - Sinister Socialite', () => {
    it('plays an action from the discard for free, then puts it on the bottom of the deck', async () => {
        const lady = g.board('Lady Tremaine - Sinister Socialite');
        const [action, target] = [discard(FIRE), g.board(BIG, g.opp)];
        await g.use(lady); // Boost
        g.me.inkwell.forEach((c: any) => { c.ready = false; });
        pick(action, target);
        await g.quest(lady);
        expect(target.zone).toBe(ZoneType.Discard);
        expect(bottom()).toBe(action);
        expect(g.me.discard).not.toContain(action);
    });

    it('needs a card put under her this turn', async () => {
        const action = discard(FIRE);
        g.board(BIG, g.opp);
        prefer(action);
        await g.quest(g.board('Lady Tremaine - Sinister Socialite'));
        expect(action.zone).toBe(ZoneType.Discard);
    });
});

describe('Sudden Scare', () => {
    it("puts the character and its player's top card into that player's inkwell, ready", async () => {
        const target = g.board(BIG, g.opp, { exerted: true });
        const card = deck(PUPPY, g.opp);
        const mine = top();
        await g.play('Sudden Scare', target);
        expect(zones(target, card, mine)).toEqual([ZoneType.Inkwell, ZoneType.Inkwell, ZoneType.Deck]);
        expect(g.opp.inkwell).toEqual(expect.arrayContaining([target, card]));
        expect([target.ready, card.ready]).toEqual([true, true]);
    });
});

describe('how a card enters the inkwell', () => {
    // It used to keep the state it had in play, whatever the text said.
    it.each([
        ['Let It Go', BIG], ['Hide Away', LANTERN], ['Wipe Out!', LANTERN], ['Wipe Out!', 'Simba - Protective Cub'], ['All Funned Out', BIG],
    ])('%s: exerted (%s)', async (action, name) => {
        const target = g.board(name, action === 'All Funned Out' ? g.me : g.opp);
        await g.play(action, target);
        expect([target.zone, target.ready]).toEqual([ZoneType.Inkwell, false]);
    });

    it('Wipe Out! does not offer a character without Bodyguard', async () => {
        const target = g.board(BIG, g.opp);
        await g.play('Wipe Out!', target);
        expect(target.zone).toBe(ZoneType.Play);
    });

    it.each([['Kuzco - Selfish Emperor', 'play'], ['Alice - Accidentally Adrift', 'play'], ['Roquefort - Lock Expert', 'quest']])(
        '%s: exerted', async (name, how) => {
            const target = g.board(LANTERN, g.opp);
            pick(target, 'yes');
            if (how === 'play') await g.play(name); else await g.quest(g.board(name));
            expect([target.zone, target.ready]).toEqual([ZoneType.Inkwell, false]);
        });

    it('Kashekim - Wise King: ready, and only if you want to', async () => {
        g.board('Kashekim - Wise King');
        await g.play('One Jump Ahead'); // two cards put into the discard
        await g.play('One Jump Ahead');
        const next = top();
        pick('yes');
        await g.pass();
        expect([next.zone, next.ready]).toEqual([ZoneType.Inkwell, true]);
    });
});

describe('Cinderella - Stouthearted', () => {
    it('may challenge ready characters in a turn in which you played a song', async () => {
        const [cinderella, ready] = [g.board('Cinderella - Stouthearted'), g.board(BIG, g.opp)];
        await expect(g.challenge(cinderella, ready)).rejects.toThrow();
        await g.play('One Jump Ahead');
        await g.challenge(cinderella, ready);
        expect(ready.damage).toBe(5);
    });
});

describe('a damaged card that comes back', () => {
    it('enters play without the damage it left with', async () => {
        const card = g.board(PUPPY, g.me, { damage: 2 });
        prefer(card);
        await g.play('Falling Down the Rabbit Hole');
        moveCardToZone(g.me, card, ZoneType.Hand);
        inkCount(g.me, 4);
        await g.h.turnManager.resolveAction({ playerId: g.me.id, type: ActionType.PlayCard, cardId: card.instanceId } as any);
        expect([card.zone, card.damage]).toEqual([ZoneType.Play, 0]);
    });
});
