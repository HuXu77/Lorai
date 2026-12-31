import { beforeEach, describe, expect, it } from 'vitest';
import { ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Cards that say the opponent chooses. The engine used to take their cheapest card without asking. */
let g: Game;
beforeEach(async () => { g = await Game.start(); });

const CHEAP = 'Olaf - Friendly Snowman';
const DEAR = 'Triton - The Sea King';
const LOCATION = 'Never Land - Mermaid Lagoon';

/** The opponent picks `card` whenever it is offered. */
const theyPick = (...cards: any[]) => {
    g.answer = c => {
        const card = c.playerId === g.opp.id && cards.find(x => c.options?.some((o: any) => o.id === x.instanceId));
        return card ? [card.instanceId] : undefined;
    };
};
const asked = () => g.asked.filter(c => c.playerId === g.opp.id);
const offered = (choice: any) => choice.options.filter((o: any) => o.valid !== false).map((o: any) => o.id).sort();
const ids = (...cards: any[]) => cards.map(c => c.instanceId).sort();
const zones = (...cards: any[]) => cards.map(c => c.zone);

describe('one of their characters', () => {
    it.each([
        ['Be King Undisputed', ZoneType.Discard],
        ['Lash Out', ZoneType.Discard],
        ['Capsize', ZoneType.Discard],
        ['Lady Tremaine - Imperious Queen', ZoneType.Discard],
        ['Mother Gothel - Unwavering Schemer', ZoneType.Hand],
    ])('%s: the opponent chooses which', async (name, zone) => {
        const mine = g.board(CHEAP);
        const [cheap, dear] = [g.board(CHEAP, g.opp), g.board(DEAR, g.opp)];
        const item = g.board('Dinglehopper', g.opp);
        theyPick(dear);
        await g.play(name);
        expect(asked()).toHaveLength(1);
        expect(offered(asked()[0])).toEqual(ids(cheap, dear));
        expect(zones(cheap, dear, item, mine)).toEqual([ZoneType.Play, zone, ZoneType.Play, ZoneType.Play]);
    });

    it('Daisy Duck - Multitalented Pirate: when a card goes into your inkwell', async () => {
        g.board('Daisy Duck - Multitalented Pirate');
        const [cheap, dear] = [g.board(CHEAP, g.opp), g.board(DEAR, g.opp)];
        theyPick(dear);
        await g.h.turnManager.resolveAction({ type: 'InkCard' as any, playerId: g.me.id, cardId: g.hand(VANILLA).instanceId });
        await new Promise(r => setTimeout(r, 0));
        expect(zones(cheap, dear)).toEqual([ZoneType.Play, ZoneType.Hand]);
    });

    it('Gunther - Interior Designer: when he is challenged and banished', async () => {
        const gunther = g.board('Gunther - Interior Designer', g.me, { exerted: true });
        const [cheap, dear] = [g.board(CHEAP, g.opp), g.board(DEAR, g.opp)];
        theyPick(cheap);
        await g.pass();
        await g.challenge(dear, gunther);
        expect(gunther.zone).toBe(ZoneType.Discard);
        expect(zones(cheap, dear)).toEqual([ZoneType.Hand, ZoneType.Play]);
    });

    it("Triton's Decree: the damage goes where they say", async () => {
        const [cheap, dear] = [g.board(CHEAP, g.opp), g.board(DEAR, g.opp)];
        theyPick(dear);
        await g.play("Triton's Decree");
        expect([cheap.damage, dear.damage]).toEqual([0, 2]);
    });

    it('Swooping Strike: only a ready one', async () => {
        g.board(CHEAP, g.opp, { exerted: true });
        const [a, b] = [g.board(CHEAP, g.opp), g.board(DEAR, g.opp)];
        theyPick(b);
        await g.play('Swooping Strike');
        expect(offered(asked()[0])).toEqual(ids(a, b));
        expect([a.ready, b.ready]).toEqual([true, false]);
    });

    it("Chernabog - Creature of the Night: and it can't ready at the start of their next turn", async () => {
        const [a, b] = [g.board(CHEAP, g.opp), g.board(DEAR, g.opp)];
        theyPick(b);
        await g.play('Chernabog - Creature of the Night');
        await g.pass();
        expect([a.ready, b.ready]).toEqual([true, false]);
    });
});

describe('other cards', () => {
    it('Tamatoa - Grabby Crab: an item or location of theirs', async () => {
        const mine = g.board('Dinglehopper');
        const [item, location, character] = ['Dinglehopper', LOCATION, CHEAP].map(n => g.board(n, g.opp));
        theyPick(location);
        await g.play('Tamatoa - Grabby Crab');
        expect(offered(asked()[0])).toEqual(ids(item, location));
        expect(zones(item, location, character, mine)).toEqual([ZoneType.Play, ZoneType.Discard, ZoneType.Play, ZoneType.Play]);
    });

    it('Fortunate Hit: they choose one of your items', async () => {
        const [a, b] = [g.board('Dinglehopper'), g.board('Weight Set')];
        const theirs = g.board('Dinglehopper', g.opp);
        theyPick(b);
        await g.play('Fortunate Hit');
        expect(offered(asked()[0])).toEqual(ids(a, b));
        expect(zones(a, b, theirs)).toEqual([ZoneType.Play, ZoneType.Discard, ZoneType.Play]);
    });

    it('Metal Scorpion: one character, one item and one location, of the Illumineers only', async () => {
        const mine = [CHEAP, 'Dinglehopper', LOCATION].map(n => g.board(n));
        const [cheap, dear, item, location] = [CHEAP, DEAR, 'Dinglehopper', LOCATION].map(n => g.board(n, g.opp));
        theyPick(dear);
        await g.play('Metal Scorpion - Deadly Statue');
        expect(cheap.zone).toBe(ZoneType.Play);
        expect(zones(dear, item, location)).toEqual([ZoneType.Discard, ZoneType.Discard, ZoneType.Discard]);
        expect(new Set(zones(...mine))).toEqual(new Set([ZoneType.Play]));
    });

    it('Cataclysmic Cyclone: they keep the one they choose', async () => {
        const mine = g.board(CHEAP);
        const [cheap, dear, item, location] = [CHEAP, DEAR, 'Dinglehopper', LOCATION].map(n => g.board(n, g.opp));
        theyPick(item);
        await g.play('Cataclysmic Cyclone');
        expect(offered(asked()[0])).toEqual(ids(cheap, dear, item, location));
        expect(zones(item, mine)).toEqual([ZoneType.Play, ZoneType.Play]);
        expect(zones(cheap, dear, location)).toEqual([ZoneType.Discard, ZoneType.Discard, ZoneType.Discard]);
    });

    it('The Sultan - Spectral Ruler: the Illumineers discard, not the player of the card', async () => {
        const mine = g.hand(CHEAP);
        const [a, b] = [g.hand(CHEAP, g.opp), g.hand(DEAR, g.opp)];
        theyPick(b);
        await g.play('The Sultan - Spectral Ruler');
        expect(zones(mine, a, b)).toEqual([ZoneType.Hand, ZoneType.Hand, ZoneType.Discard]);
    });

    it('Chernabog - Unnatural Force: that player may play a character from their discard', async () => {
        const shuffled = g.board(CHEAP, g.opp);
        const [a, b] = [CHEAP, DEAR].map(n => g.add(g.opp, n, ZoneType.Discard));
        theyPick(b);
        g.prefer.add(shuffled.instanceId);
        await g.play('Chernabog - Unnatural Force');
        expect(zones(shuffled, a, b)).toEqual([ZoneType.Deck, ZoneType.Discard, ZoneType.Play]);
        expect(b.ownerId).toBe(g.opp.id);
    });

    it('Escape Plan: each player chooses 2 of their characters', async () => {
        g.board("Triton - The Sea King");
        const mine = [CHEAP, CHEAP, DEAR].map(n => g.board(n));
        const theirs = [CHEAP, CHEAP, DEAR].map(n => g.board(n, g.opp));
        await g.play('Brawl', mine[0]);
        await g.play('Brawl', theirs[0]);
        await g.play('Escape Plan');
        expect(g.me.play.filter((c: any) => c.type === 'Character')).toHaveLength(1);
        expect(g.opp.play.filter((c: any) => c.type === 'Character')).toHaveLength(0);
    });
});

describe('a tie: they choose from the tied characters', () => {
    it.each([
        ['Choppy Waters', DEAR, CHEAP],
        ['Gaston - Egotistical Bully', CHEAP, DEAR],
        ['Endless Staircase - Perilous Ascent', DEAR, CHEAP],
    ])('%s', async (name, tied, other) => {
        const [a, b, c] = [tied, tied, other].map(n => g.board(n, g.opp));
        theyPick(b);
        await g.play(name);
        expect(offered(asked()[0])).toEqual(ids(a, b));
        expect([a.damage, c.damage, a.zone]).toEqual([0, 0, ZoneType.Play]);
        expect(b.damage > 0 || b.zone === ZoneType.Discard).toBe(true);
    });
});

/** `shuffle_into_deck` took the first card of the player's hand, whatever the card said. */
describe('shuffled into its player\'s deck', () => {
    it('Yzma - Scary Beyond All Reason: the chosen character, and that player draws 2', async () => {
        const kept = g.hand(CHEAP);
        const [other, chosen] = [g.board(CHEAP, g.opp), g.board(DEAR, g.opp)];
        const [hand, deck] = [g.opp.hand.length, g.opp.deck.length];
        g.prefer.add(chosen.instanceId);
        await g.play('Yzma - Scary Beyond All Reason');
        expect(zones(kept, other)).toEqual([ZoneType.Hand, ZoneType.Play]);
        expect(g.opp.play).not.toContain(chosen);
        expect([g.opp.hand.length, g.opp.deck.length]).toEqual([hand + 2, deck - 1]);
    });

    it('Magica De Spell - Shadowy and Sinister: a card from either discard', async () => {
        const kept = g.hand(CHEAP);
        const [mine, theirs] = [g.add(g.me, CHEAP, ZoneType.Discard), g.add(g.opp, CHEAP, ZoneType.Discard)];
        g.prefer.add(theirs.instanceId);
        await g.play('Magica De Spell - Shadowy and Sinister');
        expect(zones(kept, mine, theirs)).toEqual([ZoneType.Hand, ZoneType.Discard, ZoneType.Deck]);
        expect(g.opp.deck).toContain(theirs);
    });

    it('Pua - Potbellied Buddy: Pua, when banished', async () => {
        const kept = g.hand(CHEAP);
        const pua = g.board('Pua - Potbellied Buddy');
        await g.play('Dragon Fire', pua);
        expect(zones(kept, pua)).toEqual([ZoneType.Hand, ZoneType.Deck]);
    });
});
