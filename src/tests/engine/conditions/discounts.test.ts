import { describe, it, expect } from 'vitest';
import { Game } from './turn-history-game';
import { abilityProblem } from '../../../engine/game-actions/use-ability';

/** Discounts and permissions given by cards in play, and by the card being played. */

const PLAIN = 'Triton - The Sea King'; // Character, cost 7, 9 ⛉
const ACTION = 'Fire the Cannons!'; // cost 1
const BIG_ACTION = 'Dragon Fire'; // cost 5
const LOCATION = 'Never Land - Mermaid Lagoon'; // Costs 1 ⬡ to move to

const readyInk = (g: Game) => g.me.inkwell.filter((c: any) => c.ready).length;

describe('Once-per-turn discounts', () => {
    it('Owl Island: 1 less for each character here, for the first action each turn', async () => {
        const g = await Game.start();
        const island = g.board('Owl Island - Secluded Entrance');
        const action = g.hand(BIG_ACTION);
        expect(g.cost(action)).toBe(5);
        for (let i = 0; i < 2; i++) g.board(PLAIN).locationId = island.instanceId;
        g.board(PLAIN);
        expect(g.cost(action)).toBe(3);
        expect(g.cost(g.hand(PLAIN))).toBe(7);

        const victim = g.board(PLAIN, g.opp);
        await g.play(ACTION, victim);
        expect(g.cost(action)).toBe(5);
        await g.pass();
        await g.pass();
        expect(g.cost(action)).toBe(3);
    });

    it('Raksha: 1 less for one move each turn', async () => {
        const g = await Game.start();
        const raksha = g.board('Raksha - Fearless Mother');
        const [first, second] = [g.board(LOCATION), g.board(LOCATION)];
        const cost = () => g.h.turnManager.abilitySystem.getModifiedMoveCost(raksha, second);
        expect(cost()).toBe(0);
        await g.move(raksha, first);
        expect(cost()).toBe(1);
        await g.pass();
        await g.pass();
        expect(cost()).toBe(0);
    });

    it('Grandmother Willow: 1 less for the next character after her, once each turn', async () => {
        const g = await Game.start();
        const character = g.hand(PLAIN);
        const willow = g.hand('Grandmother Willow - Ancient Advisor');
        expect(g.cost(willow)).toBe(2); // Not for herself
        await g.play('Grandmother Willow - Ancient Advisor');
        expect(g.cost(character)).toBe(6);
        await g.play(PLAIN);
        expect(g.cost(character)).toBe(7);
        await g.pass();
        await g.pass();
        expect(g.cost(character)).toBe(6);
    });
});

describe('Whom a discount is for', () => {
    it('one for moving does not make cards cheaper', async () => {
        const g = await Game.start();
        g.board('Map of Treasure Planet');
        expect(g.cost(g.hand(PLAIN))).toBe(7);
        g.board('Raksha - Fearless Mother');
        expect(g.cost(g.hand(PLAIN))).toBe(7);
        expect(g.cost(g.hand('Raksha - Fearless Mother'))).toBe(3);
    });

    it('one for the card itself does not make others cheaper from play', async () => {
        const g = await Game.start();
        g.board('Olaf - Happy Passenger');
        g.board(PLAIN, g.opp, { exerted: true });
        expect(g.cost(g.hand(PLAIN))).toBe(7);
    });

    it('one for others does not count for the card in hand', async () => {
        const g = await Game.start();
        const gadget = g.hand('Gadget Hackwrench - Brilliant Bosun'); // An Inventor herself
        const printed = g.cost(gadget);
        for (let i = 0; i < 3; i++) g.board("Maui's Fish Hook");
        expect(g.cost(gadget)).toBe(printed);
        g.board('Gadget Hackwrench - Brilliant Bosun');
        expect(g.cost(gadget)).toBe(printed - 1);
    });
});

describe('Discounts "for each"', () => {
    it.each<[string, number, (g: Game) => void]>([
        ['Olaf - Happy Passenger', 2, g => { g.board(PLAIN, g.opp, { exerted: true }); g.board(PLAIN, g.opp, { exerted: true }); g.board(PLAIN, g.me, { exerted: true }); }],
        ['Eeyore - In the Way', 3, g => { g.board(PLAIN, g.opp, { exerted: true }); g.board(PLAIN, g.opp, { exerted: true }); g.board(PLAIN, g.me, { exerted: true }); }],
        ['Robin Hood - Timely Contestant', 3, g => { g.board(PLAIN, g.opp, { damage: 1 }); g.board(PLAIN, g.opp, { damage: 2 }); g.board(PLAIN, g.me, { damage: 4 }); }],
        ['Gramma Tala - Connected to Nature', 5, g => { g.h.setInk(g.me.id, 5); }],
    ])('%s', async (name, less, setUp) => {
        const g = await Game.start();
        g.h.setInk(g.me.id, 0);
        const card = g.hand(name);
        expect(g.cost(card)).toBe(card.cost);
        setUp(g);
        expect(g.cost(card)).toBe(Math.max(0, card.cost - less));
    });

    it('Namaari: 2 less for each opposing character banished in a challenge this turn', async () => {
        const g = await Game.start();
        const card = g.hand('Namaari - Resolute Daughter');
        for (let i = 0; i < 2; i++) {
            await g.challenge(g.board(PLAIN), g.board('Tamatoa - Drab Little Crab', g.opp, { exerted: true }));
        }
        expect(g.cost(card)).toBe(card.cost - 4);
        await g.pass();
        await g.pass();
        expect(g.cost(card)).toBe(card.cost);
    });
});

describe('For free', () => {
    it('Lilo - Causing an Uproar after 3 actions, on your turn', async () => {
        const g = await Game.start();
        const lilo = g.hand('Lilo - Causing an Uproar');
        const victim = g.board(PLAIN, g.opp);
        for (let i = 0; i < 3; i++) {
            expect(g.cost(lilo)).toBe(5);
            await g.play(ACTION, victim);
        }
        expect(g.cost(lilo)).toBe(0);
        await g.pass();
        expect(g.cost(lilo)).toBe(5);
    });

    it('Yokai: Microbots, and nothing else', async () => {
        const g = await Game.start();
        const [bots, other] = [g.hand('Microbots'), g.hand('Record Player')];
        expect(g.cost(bots)).toBe(bots.cost);
        g.board('Yokai - Scientific Supervillain');
        expect(g.cost(bots)).toBe(0);
        expect(g.cost(other)).toBe(other.cost);
    });

    it("Maui's Fish Hook: its ability, while Maui is in play", async () => {
        const g = await Game.start();
        g.h.setInk(g.me.id, 2);
        const hook = g.board("Maui's Fish Hook");
        const target = g.board(PLAIN);
        const index = hook.parsedEffects!.findIndex((e: any) => e.type === 'activated');
        const problem = () => abilityProblem(g.h.turnManager, g.me, hook, index);

        await g.use(hook, target);
        expect(readyInk(g)).toBe(0);
        expect(hook.ready).toBe(false);
        expect(problem()).not.toBeNull();
        g.board('Maui - Demigod');
        expect(problem()).toBeNull();
        await g.use(hook, target);
    });
});

describe('Singing', () => {
    it('Atlantica - Concert Hall: +2 for the characters here', async () => {
        const g = await Game.start();
        const [here, elsewhere] = [g.board('Tamatoa - Drab Little Crab'), g.board('Tamatoa - Drab Little Crab')];
        here.locationId = g.board('Atlantica - Concert Hall').instanceId;
        const value = (card: any) => g.h.turnManager.getSingingValue(card);
        expect([value(here), value(elsewhere)]).toEqual([4, 2]);
    });

    it('Record Player: +1 for your characters named Stitch', async () => {
        const g = await Game.start();
        const [mine, theirs, other] = [g.board('Stitch - Abomination'), g.board('Stitch - Abomination', g.opp), g.board(PLAIN)];
        g.board('Record Player');
        expect([mine, theirs, other].map(c => g.h.turnManager.getSingingValue(c))).toEqual([7, 6, 7]);
    });
});
