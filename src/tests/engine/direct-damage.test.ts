import { beforeEach, describe, expect, it } from 'vitest';
import { CardInstance, ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/**
 * Handlers that added to `card.damage` themselves, so Resist, the damage events and banishment were
 * all skipped (roadmap 2.25).
 */

const BROOM = 'Magic Broom - Lively Sweeper'; // 2 ¤, 4 ⛉, no abilities
const RESIST = 'Eeyore - Overstuffed Donkey'; // 4 ¤, 5 ⛉, Resist +1
const BALOO = 'Baloo - von Bruinwald XIII'; // 0 ¤, 3 ⛉, "When this character is banished, gain 2 lore."
const MARSHMALLOW = 'Marshmallow - Persistent Guardian'; // 5 ⛉, returns to hand if banished in a challenge
const TARGET = 'Jumba Jookiba - Renegade Scientist'; // 4 ¤, 5 ⛉, no abilities
const MULAN = 'Mulan - Elite Archer'; // 2 ¤, 6 ⛉
const NAMAARI = 'Namaari - Heir of Fang';

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });

const prefer = (...cards: CardInstance[]) => cards.forEach(c => g.prefer.add(c.instanceId));
const damaged = (card: CardInstance) => g.h.game.state.turnLog!.entries
    .filter(e => e.event === 'card_damaged' && e.card?.instanceId === card.instanceId).map(e => e.amount);

/** The harness picks `min` options; "up to 2" needs a player who takes both. */
const takeAll = () => g.h.turnManager.registerChoiceHandler(g.me.id, async (choice: any) => ({
    requestId: choice.id, playerId: choice.playerId, timestamp: Date.now(),
    selectedIds: choice.options.filter((o: any) => g.prefer.has(o.id) || o.id === 'yes').map((o: any) => o.id),
}) as any);

describe('Mulan - Elite Archer: "deal the same amount of damage to up to 2 other chosen characters"', () => {
    beforeEach(takeAll);

    it('banishes at its willpower, and not below', async () => {
        const [lethal, fine] = [g.board(BALOO, g.opp, { damage: 1 }), g.board(BROOM, g.opp, { damage: 1 })];
        prefer(lethal, fine);
        await g.challenge(g.board(MULAN), g.board(TARGET, g.opp, { exerted: true }));
        expect(lethal.zone).toBe(ZoneType.Discard);
        expect(g.opp.lore).toBe(2); // once
        expect([fine.zone, fine.damage]).toEqual([ZoneType.Play, 3]);
        expect(damaged(fine)).toEqual([2]);
    });

    it('is reduced by the Resist of the characters it is dealt to', async () => {
        const [resists, other] = [g.board(RESIST, g.opp), g.board(BROOM, g.opp)];
        prefer(resists, other);
        await g.challenge(g.board(MULAN), g.board(TARGET, g.opp, { exerted: true }));
        expect([resists.damage, other.damage]).toEqual([1, 2]);
    });

    it('is the damage she dealt: what was left after the Resist of the character she challenged', async () => {
        const other = g.board(BROOM, g.opp);
        prefer(other);
        const challenged = g.board(RESIST, g.opp, { exerted: true });
        await g.challenge(g.board(MULAN), challenged);
        expect([challenged.damage, other.damage]).toEqual([1, 1]);
    });

    it('is not a banish in a challenge', async () => {
        const marshmallow = g.board(MARSHMALLOW, g.opp, { damage: 3 });
        prefer(marshmallow);
        await g.challenge(g.board(MULAN), g.board(TARGET, g.opp, { exerted: true }));
        expect(marshmallow.zone).toBe(ZoneType.Discard);
    });

    it('does nothing when she challenges a location', async () => {
        const other = g.board(BROOM, g.opp);
        prefer(other);
        const location = g.board('Pride Lands - Pride Rock', g.opp);
        await g.challenge(g.board(MULAN), location);
        expect([location.damage, other.damage]).toEqual([2, 0]);
    });

    it('does nothing on the opponent\'s turn', async () => {
        const mulan = g.board(MULAN, g.me, { exerted: true });
        const other = g.board(BROOM, g.opp);
        prefer(other);
        await g.pass();
        mulan.ready = false;
        await g.challenge(g.board(VANILLA, g.opp), mulan);
        expect(other.damage).toBe(0);
    });
});

describe('Namaari - Heir of Fang: "you may deal the same amount of damage to another chosen character"', () => {
    it('deals it on her player\'s turn', async () => {
        takeAll();
        const other = g.board(RESIST, g.opp);
        prefer(other);
        const namaari = g.board(NAMAARI);
        await g.challenge(namaari, g.board(TARGET, g.opp, { exerted: true }));
        expect(other.damage).toBe(namaari.baseStrength! - 1);
    });

    it('does nothing on the opponent\'s turn', async () => {
        takeAll();
        const namaari = g.board(NAMAARI);
        const other = g.board(BROOM, g.opp);
        prefer(other);
        await g.pass();
        namaari.ready = false;
        await g.challenge(g.board(VANILLA, g.opp), namaari);
        expect(other.damage).toBe(0);
    });
});

describe('"Each opponent chooses one of their characters and deals N damage to them"', () => {
    const CARDS: [string, number][] = [["Triton's Decree", 2], ['Unfortunate Situation', 4], ['Dinky - Has the Brains', 1]];

    it.each(CARDS)('%s: %i damage to the opponent\'s choice of their own', async (name, amount) => {
        const mine = g.board(VANILLA);
        const [first, chosen] = [g.board(VANILLA, g.opp), g.board(VANILLA, g.opp)];
        prefer(mine, chosen);
        await g.play(name);
        expect([mine.damage, first.damage, chosen.damage]).toEqual([0, 0, amount]);
        expect(damaged(chosen)).toEqual([amount]);
    });

    it('Dinky does it only when he is played himself', async () => {
        const theirs = g.board(VANILLA, g.opp);
        await g.play('Dinky - Has the Brains');
        await g.play(VANILLA);
        expect(theirs.damage).toBe(1);
    });

    it.each(CARDS)('%s: Resist reduces it', async (name, amount) => {
        const resists = g.board(RESIST, g.opp);
        await g.play(name);
        expect(resists.damage).toBe(amount - 1);
    });

    it.each(CARDS)('%s: banishes at the willpower, once', async (name, amount) => {
        const baloo = g.board(BALOO, g.opp, { damage: Math.max(0, 3 - amount) });
        await g.play(name);
        expect(baloo.zone).toBe(ZoneType.Discard);
        expect(g.opp.lore).toBe(2);
    });

    it.each(CARDS)('%s: does nothing when the opponent has no characters', async name => {
        const mine = g.board(VANILLA);
        await g.play(name);
        expect(mine.damage).toBe(0);
    });
});
