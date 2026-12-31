import { describe, it, expect } from 'vitest';
import { Game, VANILLA } from './turn-history-game';
import { ActionType, CardInstance, ZoneType } from '../../../engine/models';

/** Prices, limits and permissions that hold only for some characters, turns or players. */

const PLAIN = 'Triton - The Sea King'; // 5 ¤, 9 ⛉
const KNIGHT = 'Sir Kay - Unruly Knight';

const readyInk = (p: any) => p.inkwell.filter((c: any) => c.ready).length;
const offers = (g: Game, card: CardInstance, type: ActionType) =>
    g.h.turnManager.getValidActions(g.active.id).some(a => a.type === type && a.cardId === card.instanceId);
const use = (g: Game, card: CardInstance, player = g.active) => g.h.turnManager.resolveAction({
    type: ActionType.UseAbility, playerId: player.id, cardId: card.instanceId,
    abilityIndex: card.parsedEffects!.findIndex((e: any) => e.type === 'activated'),
} as any);

describe('RC - Remote-Controlled Car', () => {
    it('pays 1 ⬡ each time it quests or challenges, and can do neither without', async () => {
        const g = await Game.start();
        g.h.setInk(g.me.id, 2);
        const [a, b, c] = [1, 2, 3].map(() => g.board('RC - Remote-Controlled Car'));
        const target = g.board(PLAIN, g.opp, { exerted: true });
        await g.quest(a);
        expect([g.me.lore, readyInk(g.me)]).toEqual([2, 1]);
        await g.challenge(b, target);
        expect([target.damage, readyInk(g.me)]).toEqual([3, 0]);
        expect(offers(g, c, ActionType.Quest)).toBe(false);
        expect(offers(g, c, ActionType.Challenge)).toBe(false);
        await expect(g.quest(c)).rejects.toThrow();
        await expect(g.challenge(c, target)).rejects.toThrow();
        expect(c.ready).toBe(true);
    });
});

describe('Lilo - Bundled Up', () => {
    it("takes no damage the first time on each opponent's turn", async () => {
        const g = await Game.start();
        const lilo = g.board('Lilo - Bundled Up', g.me, { exerted: true });
        const weak = [1, 2].map(() => g.board('Tamatoa - Drab Little Crab', g.opp));
        await g.pass();
        await g.challenge(weak[0], lilo);
        expect(lilo.damage).toBe(0);
        await g.challenge(weak[1], lilo);
        expect(lilo.damage).toBe(1);
        await g.pass();
        lilo.ready = false;
        await g.pass();
        await g.challenge(weak[0], lilo);
        expect(lilo.damage).toBe(1);
    });

    it('is not protected on her own turn', async () => {
        const g = await Game.start();
        const lilo = g.board('Lilo - Bundled Up');
        await g.challenge(lilo, g.board('Tamatoa - Drab Little Crab', g.opp, { exerted: true }));
        expect(lilo.damage).toBe(1);
    });
});

describe('Abilities for the other player to use', () => {
    it.each([
        ['Hercules - Manipulated Hero', (p: any) => { p.lore = 3; }, (p: any) => p.lore],
        ['Monumental Scarab - Skittering Statue', () => {}, (p: any) => readyInk(p) - 27],
    ])('%s', async (name, enrich, left) => {
        const g = await Game.start();
        const card = g.board(name);
        g.me.lore = 5;
        expect(offers(g, card, ActionType.UseAbility)).toBe(false);
        expect(await use(g, card)).toBe(false);
        g.h.setInk(g.opp.id, 2);
        await g.pass();
        expect(offers(g, card, ActionType.UseAbility)).toBe(false);
        expect(await use(g, card)).toBe(false);
        g.h.setInk(g.opp.id, 30);
        enrich(g.opp);
        expect(offers(g, card, ActionType.UseAbility)).toBe(true);
        expect(await use(g, card)).toBe(true);
        expect(g.me.discard).toContain(card);
        expect(left(g.opp)).toBe(0);
        expect(g.me.lore).toBe(5);
    });

    it("doesn't let a player use the other's ordinary abilities", async () => {
        const g = await Game.start();
        const dumbo = g.board('Dumbo - Ninth Wonder of the Universe', g.opp);
        expect(offers(g, dumbo, ActionType.UseAbility)).toBe(false);
        expect(await use(g, dumbo)).toBe(false);
    });
});

describe('Pride Lands - Jungle Oasis', () => {
    it('can be banished for a character from the discard once 3 characters are here', async () => {
        const g = await Game.start();
        const oasis = g.board('Pride Lands - Jungle Oasis');
        const buried = g.add(g.me, PLAIN, ZoneType.Discard);
        const here = [1, 2, 3].map(() => g.board(VANILLA));
        for (const c of here.slice(0, 2)) await g.move(c, oasis);
        expect(offers(g, oasis, ActionType.UseAbility)).toBe(false);
        expect(await use(g, oasis)).toBe(false);
        expect(g.me.play).toContain(oasis);
        await g.move(here[2], oasis);
        const ink = readyInk(g.me);
        expect(await use(g, oasis)).toBe(true);
        expect(g.me.discard).toEqual([oasis]);
        expect(g.me.play).toContain(buried);
        expect(readyInk(g.me)).toBe(ink);
    });
});

describe('The first time a character moves here', () => {
    it("Seven Dwarfs' Mine: 1 damage, 2 for a Knight, once each turn", async () => {
        for (const [mover, damage] of [[VANILLA, 1], [KNIGHT, 2]] as const) {
            const g = await Game.start();
            const mine = g.board("Seven Dwarfs' Mine - Secure Fortress");
            const [first, second] = [g.board(mover), g.board(KNIGHT)];
            const victim = g.board(PLAIN, g.opp);
            g.prefer.add(victim.instanceId);
            await g.move(first, mine);
            expect(victim.damage).toBe(damage);
            await g.move(second, mine);
            expect(victim.damage).toBe(damage);
        }
    });

    it('Vine Entrance - Ominous Passageway: only Floodborn characters count', async () => {
        const g = await Game.start();
        const vine = g.board('Vine Entrance - Ominous Passageway');
        const plain = g.board(PLAIN);
        const floodborn = [g.board('Hades - King of Olympus'), g.board('Hades - King of Olympus')];
        const victim = g.board(PLAIN, g.opp);
        g.prefer.add(victim.instanceId);
        await g.move(plain, vine);
        expect(victim.damage).toBe(0);
        for (const c of floodborn) await g.move(c, vine);
        expect(victim.damage).toBe(1);
    });
});

describe('Healing the character that quests here', () => {
    it.each([[PLAIN, 3], ['Hercules - Hero in Training', 1]])('Winter Camp - Medical Tent: %s', async (name, left) => {
        const g = await Game.start();
        const camp = g.board('Winter Camp - Medical Tent');
        const quester = g.board(name, g.me, {});
        const other = g.board(PLAIN, g.me, { damage: 5 });
        await g.move(quester, camp);
        quester.willpower = quester.baseWillpower = 9;
        quester.damage = 5;
        g.prefer.add(other.instanceId);
        await g.quest(quester);
        expect(quester.damage).toBe(left);
        expect(other.damage).toBe(5);
    });

    it('Casa Madrigal - Courtyard: and the location itself', async () => {
        const g = await Game.start();
        const casa = g.board('Casa Madrigal - Courtyard', g.me, { damage: 3 });
        const quester = g.board(PLAIN, g.me, { damage: 5 });
        const other = g.board(PLAIN, g.me, { damage: 5 });
        await g.move(quester, casa);
        g.prefer.add(other.instanceId);
        await g.quest(quester);
        expect([quester.damage, casa.damage, other.damage]).toEqual([3, 1, 5]);
    });
});

describe('Pepa Madrigal - Weather Maker', () => {
    it.each([false, true])("the exerted character can't ready next turn unless at a location (there: %s)", async there => {
        const g = await Game.start();
        const victim = g.board(PLAIN, g.opp);
        const lab = g.board('The Great Illuminary - Abandoned Laboratory', g.opp);
        await g.play('Pepa Madrigal - Weather Maker', victim);
        expect(victim.ready).toBe(false);
        if (there) victim.locationId = lab.instanceId;
        await g.pass();
        expect(victim.ready).toBe(there);
        await g.pass();
        await g.pass();
        expect(victim.ready).toBe(true);
    });

    it('may be declined', async () => {
        const g = await Game.start();
        g.answer = () => [];
        const victim = g.board(PLAIN, g.opp);
        await g.play('Pepa Madrigal - Weather Maker');
        expect(victim.ready).toBe(true);
    });
});

describe('Wisdom of the Willow', () => {
    it('draws for each of your characters that quests, for the rest of the turn only', async () => {
        const g = await Game.start();
        const [a, b] = [g.board(PLAIN), g.board(PLAIN)];
        await g.play('Wisdom of the Willow');
        expect(g.me.hand).toHaveLength(0);
        await g.quest(a);
        await g.quest(b);
        expect(g.me.hand).toHaveLength(2);
        await g.pass();
        await g.pass();
        const before = g.me.hand.length;
        await g.quest(a);
        expect(g.me.hand).toHaveLength(before);
    });
});

describe('Flynn Rider - Breaking and Entering', () => {
    it('gives lore only when the challenging player does not discard', async () => {
        for (const discards of [true, false]) {
            const g = await Game.start();
            const flynn = g.board('Flynn Rider - Breaking and Entering', g.me, { exerted: true });
            const challenger = g.board(PLAIN, g.opp);
            const card = g.hand(PLAIN, g.opp);
            g.answer = choice => choice.playerId === g.opp.id && !discards ? [] : undefined;
            await g.pass();
            await g.challenge(challenger, flynn);
            expect(g.opp.discard.includes(card)).toBe(discards);
            expect(g.me.lore).toBe(discards ? 0 : 2);
        }
    });
});

describe('Prince John - Gold Lover', () => {
    it('exerts to play the item, which enters exerted', async () => {
        const g = await Game.start();
        const john = g.board('Prince John - Gold Lover');
        const item = g.add(g.me, 'Record Player', ZoneType.Discard);
        await g.use(john);
        expect(john.ready).toBe(false);
        expect(g.me.play).toContain(item);
        expect(item.ready).toBe(false);
    });
});

describe('Returning a character banished in a challenge', () => {
    it('Dr. Facilier - Agent Provocateur: your other characters, not himself', async () => {
        const g = await Game.start();
        const facilier = g.board('Dr. Facilier - Agent Provocateur', g.me, { exerted: true, damage: 4 });
        const other = g.board('Tamatoa - Drab Little Crab', g.me, { exerted: true });
        const attackers = [g.board(PLAIN, g.opp), g.board(PLAIN, g.opp)];
        await g.pass();
        await g.challenge(attackers[0], other);
        await g.challenge(attackers[1], facilier);
        expect(g.me.hand).toContain(other);
        expect(g.me.discard).toContain(facilier);
    });
});
