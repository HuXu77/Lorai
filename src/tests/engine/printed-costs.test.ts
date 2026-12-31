import { describe, it, expect, beforeEach } from 'vitest';
import { Game } from './conditions/turn-history-game';
import { CardInstance, ZoneType } from '../../engine/models';
import { abilityProblem, activationCost } from '../../engine/game-actions/use-ability';
import { describeCost } from '../../utils/ability-helpers';

/** What an activated ability costs, paid. */

const SMALL = 'Lilo - Making a Wish'; // cost 1, 1/1
const TWO = 'Pinocchio - Star Attraction'; // cost 2
const FOUR = 'Mufasa - Respected King'; // cost 4, 4/4
const BIG = 'Maui - Demigod'; // cost 8, 8/8
const ITEM = 'Dragon Gem'; // cost 3 or so
const CHEAP_ITEM = 'Lantern';
const LAGOON = 'Never Land - Mermaid Lagoon';

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const zones = (...cards: CardInstance[]) => cards.map(card => card.zone);
const problem = (card: CardInstance) => abilityProblem(g.h.turnManager, g.me, card, card.parsedEffects!.findIndex((e: any) => e.type === 'activated'));
const button = (card: CardInstance) =>
    describeCost(activationCost(card.parsedEffects!.find((e: any) => e.type === 'activated')), card.type.toLowerCase());
const spent = () => g.me.inkwell.filter((c: any) => !c.ready).length;
/** Pick these wherever they are offered. */
const pick = (...cards: CardInstance[]) => cards.forEach(card => g.prefer.add(card.instanceId));
const at = (name: string, location: CardInstance, state = {}) => {
    const card = g.board(name, g.me, state);
    (card as any).locationId = location.instanceId;
    return card;
};
const { Play, Hand, Discard, Deck } = ZoneType;

describe('banishing one of your cards', () => {
    it('Beast - Frustrated Designer banishes 2 items of your choice', async () => {
        const beast = g.board('Beast - Frustrated Designer');
        const [a, b] = [g.board(ITEM), g.board(CHEAP_ITEM)];
        const target = g.board(BIG, g.opp);
        g.me.play.splice(g.me.play.indexOf(b), 1);
        expect(problem(beast)).toMatch(/banish/);
        g.me.play.push(b);
        const c = g.board("Merlin's Carpetbag");
        pick(a, c, target);
        await g.use(beast);
        expect(zones(a, b, c)).toEqual([Discard, Play, Discard]);
        expect([target.damage, beast.ready, spent()]).toEqual([5, false, 2]);
        expect(button(beast)).toBe('⟳, 2◆, banish 2 of your items');
    });

    it('The Claw banishes the character you choose, not itself', async () => {
        const claw = g.board('The Claw');
        expect(problem(claw)).toBe('no card to banish');
        const [small, big, theirs] = [g.board(SMALL), g.board(BIG), g.board(FOUR, g.opp)];
        pick(big, theirs);
        await g.use(claw);
        expect(zones(claw, small, big, theirs)).toEqual([Play, Play, Discard, Hand]);
    });

    it('Lonely Grave banishes a character', async () => {
        const grave = g.board('Lonely Grave');
        expect(problem(grave)).toBe('no card to banish');
        const [mine, host] = [g.board(SMALL), g.board('Beast - Aggressive Lord')];
        pick(mine, host);
        await g.use(grave);
        expect(zones(grave, mine, host)).toEqual([Play, Discard, Play]);
        expect((host as any).meta?.cardsUnder).toHaveLength(1);
    });

    it('Hades - Strong Arm can banish himself', async () => {
        const hades = g.board('Hades - Strong Arm');
        const target = g.board(BIG, g.opp);
        pick(target);
        await g.use(hades);
        expect(zones(hades, target)).toEqual([Discard, Discard]);
    });

    it('Hades - Double Dealer asks which other character, and plays its namesake', async () => {
        const hades = g.board('Hades - Double Dealer');
        expect(problem(hades)).toBe('no card to banish');
        const [small, paid, namesake] = [g.board(SMALL), g.board(FOUR), g.hand('Mufasa - King of the Pride Lands')];
        pick(paid, namesake);
        await g.use(hades);
        expect(g.asked[0].options.map((o: any) => o.id).sort()).toEqual([small, paid].map(c => c.instanceId).sort());
        expect(zones(hades, small, paid, namesake)).toEqual([Play, Play, Discard, Play]);
    });

    it('Retro Evolution Device plays a character that costs up to 2 more than the banished one', async () => {
        const [device, paid] = [g.board('Retro Evolution Device'), g.board(TWO)];
        const [four, big] = [g.hand(FOUR), g.hand(BIG)];
        await g.use(device);
        const offered = g.asked.flatMap(choice => choice.options.map((o: any) => o.id));
        expect(offered).toContain(four.instanceId);
        expect(offered).not.toContain(big.instanceId);
        expect(zones(paid, four, big)).toEqual([Discard, Play, Hand]);
    });
});

describe('exerting', () => {
    it('Prince John - Gold Lover exerts to play an item from the hand or the discard, exerted', async () => {
        const john = g.board('Prince John - Gold Lover');
        const [inHand, inDiscard, theirs] = [g.hand(CHEAP_ITEM), g.add(g.me, ITEM, Discard), g.add(g.opp, ITEM, Discard)];
        pick(inDiscard);
        await g.use(john);
        const offered = g.asked.flatMap(choice => choice.options.map((o: any) => o.id));
        expect(offered.sort()).toEqual([inHand, inDiscard].map(c => c.instanceId).sort());
        expect([john.ready, inDiscard.zone, inDiscard.ready, inHand.zone, theirs.zone]).toEqual([false, Play, false, Hand, Discard]);
        expect(problem(john)).toBe('it is exerted');
    });

    it('Tinker Bell - Insistent Fairy exerts the character that was played, or gives nothing', async () => {
        g.board('Tinker Bell - Insistent Fairy');
        const big = await g.play(BIG);
        expect([big.ready, g.me.lore]).toEqual([false, 2]);
        g.answer = choice => choice.options?.some((o: any) => o.id === 'no') ? ['no'] : undefined;
        const other = await g.play(BIG);
        expect([other.ready, g.me.lore]).toEqual([true, 2]);
    });

    it('Map of Treasure Planet makes the next location cheaper once it is exerted', async () => {
        const map = g.board('Map of Treasure Planet');
        const location = g.hand('Pride Lands - Pride Rock');
        const full = g.cost(location);
        await g.use(map);
        expect([map.ready, g.cost(location)]).toEqual([false, full - 1]);
    });

    it("Detective's Badge gives Resist +1 and the Detective classification", async () => {
        const [badge, mine] = [g.board("Detective's Badge"), g.board(FOUR)];
        await g.use(badge, mine);
        expect([badge.ready, spent()]).toEqual([false, 1]);
        expect(mine.subtypes).toContain('Detective');
        await g.play('Fire the Cannons!', mine); // 2 damage
        expect(mine.damage).toBe(1);
    });

    it('Dumbo - Ninth Wonder of the Universe draws and gains 1 lore', async () => {
        await g.use(g.board('Dumbo - Ninth Wonder of the Universe'));
        expect([g.me.hand.length, g.me.lore]).toEqual([1, 1]);
    });
});

describe('locations and items that lost their ability', () => {
    it('Sugar Rush Speedway - Starting Line needs a ready character here, and damages the one it moves', async () => {
        const [start, lagoon] = [g.board('Sugar Rush Speedway - Starting Line'), g.board(LAGOON)];
        g.board(FOUR); // not here
        expect(problem(start)).toBe('no character here to exert');
        const racer = at(FOUR, start);
        await g.use(start);
        expect([racer.ready, racer.damage, (racer as any).locationId]).toEqual([false, 1, lagoon.instanceId]);
        const next = at(FOUR, start);
        expect(problem(start)).toBe('already used this turn');
        expect(next.ready).toBe(true);
        expect(button(start)).toBe('⟳ a character here, deal them 1 damage');
    });

    it('Sugar Rush Speedway - Starting Line can banish the one that pays', async () => {
        const start = g.board('Sugar Rush Speedway - Starting Line');
        g.board(LAGOON);
        const racer = at(SMALL, start);
        await g.use(start);
        expect(racer.zone).toBe(Discard);
    });

    it("Carl's House - Flying High moves a character from here once per turn, for 1 lore if it moved", async () => {
        const [house, lagoon] = [g.board("Carl's House - Flying High"), g.board(LAGOON)];
        const [here, elsewhere] = [at(FOUR, house), g.board(FOUR)];
        await g.use(house);
        expect([(here as any).locationId, (elsewhere as any).locationId, g.me.lore]).toEqual([lagoon.instanceId, undefined, 1]);
        await expect(g.use(house)).rejects.toThrow();
        await g.pass();
        await g.pass();
        const before = g.me.lore;
        await g.use(house); // nobody here
        expect(g.me.lore).toBe(before);
    });

    it('Magic Carpet - Flying Rug moves a character to a location you choose', async () => {
        const [carpet, lagoon, mine] = [g.board('Magic Carpet - Flying Rug'), g.board(LAGOON), g.board(FOUR)];
        pick(mine);
        await g.use(carpet);
        expect([carpet.ready, (mine as any).locationId]).toEqual([false, lagoon.instanceId]);
    });

    it('Obscurosphere gives your characters Ward until your next turn', async () => {
        const [sphere, mine, theirs] = [g.board('Obscurosphere'), g.board(FOUR), g.board(FOUR, g.opp)];
        const ward = (card: CardInstance) => g.h.turnManager.abilitySystem.hasKeyword(card, 'Ward');
        expect(ward(mine)).toBe(false);
        await g.use(sphere);
        expect([sphere.zone, spent(), ward(mine), ward(theirs)]).toEqual([Discard, 2, true, false]);
        await g.pass();
        expect(ward(mine)).toBe(true);
        await g.pass();
        expect(ward(mine)).toBe(false);
    });

    it("DunBroch Family Tapestry shuffles every character card back into its player's deck", async () => {
        const tapestry = g.board('DunBroch Family Tapestry');
        const cards = [g.add(g.me, BIG, Discard), g.add(g.opp, SMALL, Discard), g.add(g.me, ITEM, Discard)];
        const decks = [g.me.deck.length, g.opp.deck.length];
        await g.use(tapestry);
        expect(zones(tapestry, ...cards)).toEqual([Discard, Deck, Deck, Discard]);
        expect([g.me.deck.length, g.opp.deck.length]).toEqual([decks[0] + 1, decks[1] + 1]);
    });
});

describe('other cards the same fixes reach', () => {
    it('Voyage moves up to 2 characters to one location', async () => {
        const [lagoon, a, b] = [g.board(LAGOON), g.board(FOUR), g.board(BIG)];
        g.answer = choice => {
            const ids = (choice.options ?? []).map((o: any) => o.id);
            return ids.includes(a.instanceId) ? [a, b].map(card => card.instanceId) : undefined;
        };
        await g.play('Voyage');
        expect([a, b].map((card: any) => card.locationId)).toEqual([lagoon.instanceId, lagoon.instanceId]);
    });

    it('Chernabog - Evildoer shuffles all your character cards back', async () => {
        const [mine, item, theirs] = [g.add(g.me, SMALL, Discard), g.add(g.me, ITEM, Discard), g.add(g.opp, SMALL, Discard)];
        await g.play('Chernabog - Evildoer');
        expect(zones(mine, item, theirs)).toEqual([Deck, Discard, Discard]);
    });

    it('Fergus - Outpost Builder plays a location with cost 4 or less from the discard', async () => {
        const [cheap, dear] = [g.add(g.me, LAGOON, Discard), g.add(g.me, BIG, Discard)];
        await g.quest(g.board('Fergus - Outpost Builder'));
        expect(zones(cheap, dear)).toEqual([Play, Discard]);
    });
});

describe('a price in a triggered ability', () => {
    it('Madame Medusa - Deceiving Partner damages a character of yours to return one with cost 2 or less', async () => {
        const [mine, cheap, dear] = [g.board(BIG), g.board(TWO, g.opp), g.board(FOUR, g.opp)];
        pick(mine, cheap);
        await g.play('Madame Medusa - Deceiving Partner');
        expect([mine.damage, cheap.zone, dear.zone]).toEqual([2, Hand, Play]);
    });

    it('… and does nothing if you decline', async () => {
        const [mine, cheap] = [g.board(BIG), g.board(TWO, g.opp)];
        g.answer = () => [];
        await g.play('Madame Medusa - Deceiving Partner');
        expect([mine.damage, cheap.zone]).toEqual([0, Play]);
    });
});
