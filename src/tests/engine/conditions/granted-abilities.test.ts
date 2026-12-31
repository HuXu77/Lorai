import { describe, it, expect } from 'vitest';
import { Game, VANILLA } from './turn-history-game';
import { ActionType, CardInstance, ZoneType } from '../../../engine/models';

/** "Your characters gain “⟳ — Draw a card”": abilities a card has only because another one says so. */

const PLAIN = 'Triton - The Sea King';
const RECKLESS = 'Gaston - Baritone Bully';

const granted = (card: CardInstance): any[] => (card.parsedEffects ?? []).filter((a: any) => a.grantedBy);
const readyInk = (g: Game) => g.me.inkwell.filter((c: any) => c.ready).length;
async function use(g: Game, card: CardInstance, target?: CardInstance): Promise<boolean> {
    if (target) g.prefer.add(target.instanceId);
    const abilityIndex = (card.parsedEffects ?? []).findIndex((a: any) => a.grantedBy);
    return await g.h.turnManager.resolveAction({
        type: ActionType.UseAbility, playerId: g.active.id, cardId: card.instanceId, abilityIndex, targetId: target?.instanceId,
    } as any) as boolean;
}

describe('Abilities granted for as long as a card is in play', () => {
    it('Cogsworth - Talking Clock: characters with Reckless, and only while he is there', async () => {
        const g = await Game.start();
        const reckless = g.board('Gaston - Arrogant Hunter');
        const other = g.board(PLAIN);
        const cogsworth = g.board('Cogsworth - Talking Clock');
        expect(granted(other)).toEqual([]);
        expect(granted(cogsworth)).toEqual([]);
        expect(await use(g, reckless)).toBe(true);
        expect(g.me.lore).toBe(1);
        expect(reckless.ready).toBe(false);
        expect(cogsworth.ready).toBe(true);

        g.me.moveCard(cogsworth, ZoneType.Discard);
        g.h.turnManager.recalculateEffects();
        expect(granted(reckless)).toEqual([]);
    });

    it('Aladdin - Barreling Through: only while there is a card under him', async () => {
        const g = await Game.start();
        const aladdin = g.board('Aladdin - Barreling Through');
        const reckless = g.board('Gaston - Arrogant Hunter');
        expect(granted(reckless)).toEqual([]);
        await g.use(aladdin); // Boost
        expect(granted(aladdin)).toHaveLength(1); // he has Reckless himself
        expect(await use(g, reckless)).toBe(true);
        expect(g.me.lore).toBe(1);
    });

    it('Dumbo - Ninth Wonder of the Universe: draw and gain lore, for him and for others with Evasive', async () => {
        const g = await Game.start();
        const dumbo = g.board('Dumbo - Ninth Wonder of the Universe');
        const evasive = g.board(VANILLA);
        expect(granted(g.board(PLAIN))).toEqual([]);
        await g.use(dumbo);
        expect([g.me.hand.length, g.me.lore]).toEqual([1, 1]);
        expect(await use(g, evasive)).toBe(true);
        expect([g.me.hand.length, g.me.lore, readyInk(g)]).toEqual([2, 2, 28]);
    });

    it('The Great Illuminary - Abandoned Laboratory: the character here draws, not the location', async () => {
        const g = await Game.start();
        const lab = g.board('The Great Illuminary - Abandoned Laboratory');
        const [here, elsewhere] = [g.board(PLAIN), g.board(PLAIN)];
        await g.move(here, lab);
        expect(lab.parsedEffects!.some((a: any) => a.type === 'activated')).toBe(false);
        expect(granted(elsewhere)).toEqual([]);
        expect(await use(g, here)).toBe(true);
        expect(g.me.hand).toHaveLength(1);
        expect(here.ready).toBe(false);
    });

    it('Sherwood Forest - Outlaw Hideaway: Ward and the ability while here', async () => {
        const g = await Game.start();
        const forest = g.board('Sherwood Forest - Outlaw Hideaway');
        const [here, elsewhere] = [g.board(PLAIN), g.board(PLAIN)];
        const victim = g.board(PLAIN, g.opp, { damage: 1 });
        await g.move(here, forest);
        const hasWard = (c: CardInstance) => g.h.turnManager.abilitySystem.hasKeyword(c, 'Ward');
        expect([hasWard(here), hasWard(elsewhere)]).toEqual([true, false]);
        const ink = readyInk(g);
        expect(await use(g, here, victim)).toBe(true);
        expect(victim.damage).toBe(3);
        expect(readyInk(g)).toBe(ink - 1);
        expect(granted(elsewhere)).toEqual([]);
    });

    it('Bad-Anon - Villain Support Center: a Villain here plays its namesake for free', async () => {
        const g = await Game.start();
        const center = g.board('Bad-Anon - Villain Support Center');
        const [villain, hero] = [g.board('Gaston - Arrogant Hunter'), g.board(PLAIN)];
        const namesake = g.hand(RECKLESS);
        const other = g.hand(PLAIN);
        await g.move(villain, center);
        await g.move(hero, center);
        expect(granted(hero)).toEqual([]);
        const ink = readyInk(g);
        expect(await use(g, villain)).toBe(true);
        expect(g.me.play).toContain(namesake);
        expect(g.me.hand).toEqual([other]);
        expect(readyInk(g)).toBe(ink - 3);
    });

    it(`Flotsam - Ursula's "Baby": Jetsam returns to hand too, others don't`, async () => {
        const g = await Game.start();
        g.board(`Flotsam - Ursula's "Baby"`);
        const jetsam = g.board("Jetsam - Riffraff", g.me, { exerted: true });
        const other = g.board('Tamatoa - Drab Little Crab', g.me, { exerted: true, damage: 1 });
        const [first, second] = [g.board(PLAIN, g.opp), g.board(PLAIN, g.opp)];
        await g.pass();
        await g.challenge(first, jetsam);
        await g.challenge(second, other);
        expect(g.me.hand).toContain(jetsam);
        expect(g.me.discard).toContain(other);
    });
});

describe('Abilities granted for a turn', () => {
    it.each([
        ['Food Fight!', PLAIN, PLAIN, 1],
        ['Walk the Plank!', 'Mr. Smee - Bumbling Mate', PLAIN, undefined],
    ])('%s: the characters get it, until the turn ends', async (action, user, target, damage) => {
        const g = await Game.start();
        const mine = g.board(user);
        const victim = g.board(target, g.opp, { damage: damage ? 0 : 1 });
        const bystander = g.board(VANILLA);
        await g.play(action);
        expect(victim.damage).toBe(damage ? 0 : 1); // playing it does nothing by itself
        expect(granted(bystander)).toHaveLength(damage ? 1 : 0); // Walk the Plank! is for Pirates
        expect(await use(g, mine, victim)).toBe(true);
        expect(mine.ready).toBe(false);
        if (damage) expect(victim.damage).toBe(damage);
        else expect(g.opp.discard).toContain(victim);
        await g.pass();
        expect(granted(mine)).toEqual([]);
        expect(granted(bystander)).toEqual([]);
    });

    it('Donald Duck - Coin Collector: the other characters', async () => {
        const g = await Game.start();
        const mine = g.board(PLAIN);
        const donald = await g.play('Donald Duck - Coin Collector');
        expect(granted(donald)).toEqual([]);
        expect(await use(g, mine)).toBe(true);
        expect(g.me.hand).toHaveLength(1);
        await g.pass();
        expect(granted(mine)).toEqual([]);
    });

    it('Hero Work: +1 ¤ for all, and lore when a Hero challenges, this turn only', async () => {
        const g = await Game.start();
        g.opp.lore = 5;
        const hero = g.board(VANILLA);
        const other = g.board(PLAIN);
        const [a, b] = [g.board(PLAIN, g.opp, { exerted: true }), g.board(PLAIN, g.opp, { exerted: true })];
        await g.play('Hero Work');
        expect(other.strength).toBe(6);
        expect([g.me.lore, g.opp.lore]).toEqual([0, 5]);
        await g.challenge(other, a);
        expect([g.me.lore, g.opp.lore]).toEqual([0, 5]);
        await g.challenge(hero, b);
        expect([g.me.lore, g.opp.lore]).toEqual([1, 4]);
    });
});

describe('Draw a card and gain 1 lore', () => {
    it('Vanellope von Schweetz - Gutsy Go-Getter gains the lore as well', async () => {
        const g = await Game.start();
        const lab = g.board('The Great Illuminary - Abandoned Laboratory');
        const vanellope = g.board('Vanellope von Schweetz - Gutsy Go-Getter');
        vanellope.locationId = lab.instanceId;
        await g.pass();
        await g.pass();
        expect(g.me.lore).toBe(2); // 1 from the location
    });

    it('Stitch - Alien Troublemaker: declining gives neither', async () => {
        for (const [answer, gained] of [[undefined, 1], [[], 0]] as const) {
            const g = await Game.start();
            if (answer) g.answer = () => [...answer];
            const stitch = g.board('Stitch - Alien Troublemaker');
            const victim = g.board('Tamatoa - Drab Little Crab', g.opp, { exerted: true, damage: 3 });
            await g.challenge(stitch, victim);
            expect([g.me.hand.length, g.me.lore]).toEqual([gained, gained]);
        }
    });
});
