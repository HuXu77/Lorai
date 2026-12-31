import { describe, it, expect, beforeEach } from 'vitest';
import { Game } from './conditions/turn-history-game';
import { CardInstance, ZoneType } from '../../engine/models';

/** Cards that hit, find or return only the cards they describe, played. */

// Vanilla characters, by cost and strength/willpower
const SMALL = 'Lilo - Making a Wish'; // 1, 1/1
const TWO = 'Pinocchio - Star Attraction'; // 2, 1/1
const BIG = 'Maui - Demigod'; // 8, 8/8
const HUGE = 'Goofy - Knight for a Day'; // 9, 10/10
const MIDDLE = 'Mufasa - Respected King'; // 4, 4/4

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const inPlay = (card: CardInstance) => card.zone === ZoneType.Play;
const inHand = (card: CardInstance) => card.zone === ZoneType.Hand;
const discard = (name: string, player = g.me) => g.add(player, name, ZoneType.Discard);
/** On top of my deck, the first name highest. */
const onTop = (...names: string[]) => {
    g.me.deck.length = 0;
    const cards = [...names].reverse().map(name => g.add(g.me, name, ZoneType.Deck));
    return cards.reverse();
};
/** The cards that could be picked in any choice so far. */
const offered = () => new Set(g.asked.flatMap(choice => choice.options ?? []).filter((o: any) => o.valid !== false).map((o: any) => o.id));
const expectOffered = (yes: CardInstance[], no: CardInstance[]) => {
    const ids = offered();
    expect(yes.map(card => [card.fullName, ids.has(card.instanceId)])).toEqual(yes.map(card => [card.fullName, true]));
    expect(no.map(card => [card.fullName, ids.has(card.instanceId)])).toEqual(no.map(card => [card.fullName, false]));
};

describe('every character with a limit', () => {
    it('Sisu - Empowered Sibling banishes only opposing characters with 2 ¤ or less', async () => {
        const [weak, strong, mine] = [g.board(SMALL, g.opp), g.board(BIG, g.opp), g.board(SMALL)];
        await g.play('Sisu - Empowered Sibling');
        expect([weak, strong, mine].map(inPlay)).toEqual([false, true, true]);
    });

    it('Ghostly Tale exerts only those, and they ready as usual', async () => {
        const [weak, strong] = [g.board(SMALL, g.opp), g.board(BIG, g.opp)];
        await g.play('Ghostly Tale');
        expect([weak.ready, strong.ready]).toEqual([false, true]);
        await g.pass();
        expect(weak.ready).toBe(true);
    });

    it('Scar - Shameless Firebrand readies characters with cost 3 or less, and only they cannot quest', async () => {
        const [cheap, dear, ready] = [g.board(SMALL, g.me, { exerted: true }), g.board(BIG, g.me, { exerted: true }), g.board(MIDDLE)];
        await g.play('Scar - Shameless Firebrand');
        expect([cheap.ready, dear.ready]).toEqual([true, false]);
        await expect(g.quest(cheap)).rejects.toThrow();
        await g.quest(ready);
    });

    it("Baloo - Ol' Iron Paws protects characters with 7 ¤ or more", async () => {
        g.board("Baloo - Ol' Iron Paws");
        const [strong, weak] = [g.board(BIG), g.board(MIDDLE)];
        const [first, second] = [g.board(MIDDLE, g.opp, { exerted: true }), g.board(TWO, g.opp, { exerted: true })];
        await g.challenge(strong, first);
        await g.challenge(weak, second);
        expect([strong.damage, weak.damage]).toEqual([0, 1]);
    });

    it('Donald Duck - Ruby Champion gives lore to other Ruby characters with 7 ¤ or more', async () => {
        // 6 ¤, or 7 with the Champion's other ability
        const [seven, small, steel] = [g.board('Billy Bones - Keeper of the Map'), g.board('Pete - Freebooter'), g.board(BIG)];
        const before = [seven.lore!, small.lore, steel.lore];
        g.board('Donald Duck - Ruby Champion');
        expect([seven.lore, small.lore, steel.lore]).toEqual([before[0] + 1, before[1], before[2]]);
    });
});

describe('a chosen character with a limit', () => {
    it('Gosalyn Mallard - The Quiverwing Quack readies one with cost 2 or less, which cannot quest or challenge', async () => {
        const [cheap, dear] = [g.board(TWO, g.me, { exerted: true }), g.board(BIG, g.me, { exerted: true })];
        const target = g.board(SMALL, g.opp, { exerted: true });
        await g.play('Gosalyn Mallard - The Quiverwing Quack');
        expectOffered([cheap], [dear]);
        expect(cheap.ready).toBe(true);
        await expect(g.quest(cheap)).rejects.toThrow();
        await expect(g.challenge(cheap, target)).rejects.toThrow();
    });

    it('Ranger Plane gives +3 ◊ to one with 10 ¤ or more', async () => {
        const [huge, big] = [g.board(HUGE), g.board(BIG)];
        const plane = g.board('Ranger Plane');
        await g.use(plane, huge);
        expect([huge.lore, big.lore, plane.ready]).toEqual([7, 3, false]);
    });

    it('Firefly Swarm banishes one with 2 ¤ or less', async () => {
        const [weak, strong] = [g.board(SMALL, g.opp), g.board(BIG, g.opp)];
        await g.play('Firefly Swarm');
        expectOffered([weak], [strong]);
        expect([weak, strong].map(inPlay)).toEqual([false, true]);
    });

    it('Family Fishing Pole returns an exerted character of yours, and only then gains 2 lore', async () => {
        const [exerted, ready] = [g.board(MIDDLE, g.me, { exerted: true }), g.board(BIG)];
        await g.use(g.board('Family Fishing Pole'), exerted);
        expect([inHand(exerted), inPlay(ready), g.me.lore]).toEqual([true, true, 2]);
        await g.use(g.board('Family Fishing Pole'));
        expect([inPlay(ready), g.me.lore]).toEqual([true, 2]);
    });

    it('Snow White - Merry as the Morning draws only if a Seven Dwarfs character was returned', async () => {
        const snow = g.board('Snow White - Merry as the Morning');
        const [dwarf, other] = [g.board('Happy - Joyful Adventurer'), g.board(MIDDLE)];
        await g.quest(snow);
        expectOffered([dwarf], [other]);
        expect([inHand(dwarf), g.me.hand.length]).toEqual([true, 2]);
    });
});

describe('looking at the top cards', () => {
    it('Nani - Stage Manager finds a character with cost 2 or less', async () => {
        const [big, two, small, rest] = onTop(BIG, TWO, SMALL, MIDDLE);
        await g.play('Nani - Stage Manager', two);
        expectOffered([two, small], []);
        expect([inHand(two), inHand(big), inHand(rest)]).toEqual([true, false, false]);
        const first = g.asked.find(choice => choice.options?.some((o: any) => o.id === two.instanceId));
        expect(first.options.filter((o: any) => o.valid !== false).map((o: any) => o.id)).not.toContain(big.instanceId);
    });

    it('Robin Hood - Sharpshooter plays an action with cost 6 or less, and discards the rest', async () => {
        const robin = g.board('Robin Hood - Sharpshooter');
        const cards = onTop(BIG, 'Dragon Fire', TWO, SMALL, MIDDLE);
        const target = g.board(MIDDLE, g.opp);
        g.prefer = new Set([cards[1].instanceId, target.instanceId]);
        await g.quest(robin);
        expect(inPlay(target)).toBe(false);
        expect(cards.map(card => card.zone)).toEqual([...Array(4).fill(ZoneType.Discard), ZoneType.Deck]);
    });

    it('Meilin Lee - Losing Control reads both words of "Red Panda"', async () => {
        const [panda, other] = onTop('Meilin Lee - Losing Control', BIG, SMALL, MIDDLE);
        await g.play('Meilin Lee - Losing Control', panda);
        expect([inHand(panda), inHand(other)]).toEqual([true, false]);
    });
});

describe('from the discard', () => {
    it('Chip - Retrieval Expert returns a character with 4 ⛉ or more, from your own discard', async () => {
        const [tough, weak, theirs] = [discard(BIG), discard(SMALL), discard(BIG, g.opp)];
        await g.play('Chip - Retrieval Expert');
        expectOffered([tough], [weak, theirs]);
        expect(inHand(tough)).toBe(true);
    });

    it('Buzz Lightyear - Jungle Ranger returns an action, and may decline', async () => {
        const [action, character] = [discard('Dragon Fire'), discard(SMALL)];
        g.answer = choice => choice.options?.some((o: any) => o.id === action.instanceId) ? [] : undefined;
        await g.play('Buzz Lightyear - Jungle Ranger');
        expectOffered([action], [character]);
        expect(inHand(action)).toBe(false);
    });

    it('Lilo - Rock Star plays a character with cost 2 or less', async () => {
        const [cheap, dear] = [discard(TWO), discard(BIG)];
        await g.quest(g.board('Lilo - Rock Star'));
        expectOffered([cheap], [dear]);
        expect(inPlay(cheap)).toBe(true);
    });

    it('Darkwing Duck - Dashing Gadgeteer swaps an item for one with cost 5 or less', async () => {
        const [moved, played, character] = [discard('Dragon Gem'), discard("Merlin's Carpetbag"), discard(SMALL)];
        g.answer = choice => {
            const ids = (choice.options ?? []).map((o: any) => o.id);
            return ids.includes(moved.instanceId) ? [moved.instanceId] : ids.includes(played.instanceId) ? [played.instanceId] : undefined;
        };
        await g.quest(g.board('Darkwing Duck - Dashing Gadgeteer'));
        expect([moved.zone, played.zone, character.zone]).toEqual([ZoneType.Deck, ZoneType.Play, ZoneType.Discard]);
    });

    it('Syndrome - Out for Revenge returns a Robot, then plays one for free', async () => {
        const [robot, other] = [discard('Omnidroid - V.8'), discard(SMALL)];
        await g.quest(g.board('Syndrome - Out for Revenge'));
        expectOffered([robot], [other]);
        expect(inPlay(robot)).toBe(true);
    });
});

describe('what a card costs', () => {
    it('Olaf - Happy Passenger counts exerted opposing characters, Eeyore - In the Way all exerted ones', () => {
        const [olaf, eeyore] = [g.hand('Olaf - Happy Passenger'), g.hand('Eeyore - In the Way')];
        const full = [g.cost(olaf), g.cost(eeyore)];
        g.board(SMALL, g.opp, { exerted: true });
        g.board(SMALL, g.opp);
        g.board(SMALL, g.me, { exerted: true });
        expect([g.cost(olaf), g.cost(eeyore)]).toEqual([full[0] - 1, full[1] - 2]);
    });

    it('Woody & Buzz Lightyear - Best Buddies plays any card with cost 2 or less for free', async () => {
        const [cheap, dear] = [g.hand(TWO), g.hand(BIG)];
        await g.quest(g.board('Woody & Buzz Lightyear - Best Buddies'));
        expectOffered([cheap], [dear]);
        expect(inPlay(cheap)).toBe(true);
    });

    it('Ursula - Voice Stealer plays a song that costs no more than the exerted character', async () => {
        const [target, song, dear] = [g.board(MIDDLE, g.opp), g.hand("You're Welcome"), g.hand('Trust In Me')];
        await g.play('Ursula - Voice Stealer', target);
        expect(target.ready).toBe(false);
        expectOffered([song], [dear]);
    });

    it('Ring of Stones and Pizza Planet let the characters they name move there for free', async () => {
        const ring = g.board('Ring of Stones - Place of Legends');
        const [exerted, ready] = [g.board(SMALL, g.me, { exerted: true }), g.board(SMALL)];
        g.h.setInk(g.me.id, 0);
        await g.move(exerted, ring);
        await expect(g.move(ready, ring)).rejects.toThrow();
        const planet = g.board('Pizza Planet - Spaceport');
        await g.move(g.board('Woody - Waiting for a Friend'), planet);
        await expect(g.move(g.board(SMALL), planet)).rejects.toThrow();
    });
});

describe('challenges and damage', () => {
    it('Scar - Vengeful Lion draws when a damaged character is challenged', async () => {
        g.board('Scar - Vengeful Lion');
        const [a, b] = [g.board(BIG), g.board(BIG)];
        const [whole, damaged] = [g.board(BIG, g.opp, { exerted: true }), g.board(HUGE, g.opp, { exerted: true, damage: 1 })];
        await g.challenge(a, whole);
        expect(g.me.hand).toHaveLength(0);
        await g.challenge(b, damaged);
        expect(g.me.hand).toHaveLength(1);
    });

    it('Boo - Energetic Child banishes a challenged character with 3 ¤ or less, and no damage is dealt', async () => {
        const [boo, other] = [g.board('Boo - Energetic Child'), g.board('Boo - Energetic Child')];
        const [weak, strong] = [g.board('Mufasa - Champion of the Pride Lands', g.opp, { exerted: true }), g.board(MIDDLE, g.opp, { exerted: true })];
        await g.challenge(boo, weak);
        expect([inPlay(boo), boo.damage, inPlay(weak)]).toEqual([true, 0, false]);
        await g.challenge(other, strong);
        expect([inPlay(other), inPlay(strong)]).toEqual([false, true]);
    });

    it("Everybody's Got a Weakness moves 1 damage from each damaged character of yours", async () => {
        const mine = [g.board(BIG, g.me, { damage: 2 }), g.board(MIDDLE, g.me, { damage: 1 }), g.board(TWO)];
        const target = g.board(HUGE, g.opp, { damage: 1 });
        await g.play("Everybody's Got a Weakness", target);
        expect([...mine, target].map(card => card.damage)).toEqual([1, 0, 0, 3]);
        expect(g.me.hand).toHaveLength(2);
    });

    it('Morgana Macawber - Reformed Spellcaster moves 1 damage from each other character', async () => {
        const [mine, theirs] = [g.board(BIG, g.me, { damage: 2 }), g.board(BIG, g.opp, { damage: 2 })];
        const target = g.board(HUGE, g.opp, { damage: 1 });
        await g.play('Morgana Macawber - Reformed Spellcaster', target);
        expect([mine, theirs, target].map(card => card.damage)).toEqual([1, 1, 3]);
    });
});
