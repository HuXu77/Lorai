import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType } from '../../../engine/models';
import { getValidActions } from '../../../engine/ai/valid-actions';
import { Game } from '../conditions/turn-history-game';
import * as t from './helpers';

/** Continuous abilities of characters and locations of set 13, on a real board. */
const { BIG, EVASIVE, FLOODBORN, HUNNY, ITEM, PLAIN, Hand, Inkwell, Play, canChallenge, keywords, resist, stat } = t;

let g: Game;
beforeEach(async () => { g = await Game.start(); });

type Case = [name: string, what: 'strength' | 'willpower' | 'lore' | 'resist', before: number, after: number, change: (card: any) => void];
const cases: Case[] = [
    ['The Bear - Territorial Animal', 'strength', 2, 5, card => { card.damage = 1; }],
    ['Omnidroid - Scanning for Threats', 'strength', 6, 4, card => { card.damage = 1; }],
    ['Beast - Fierce Defender', 'strength', 3, 5, () => g.board('Belle - Always Reading')],
    ['Beast - Fierce Defender', 'strength', 3, 3, () => g.board('Belle - Always Reading', g.opp)],
    ['Sulley - Strategic Scarer', 'strength', 6, 4, () => { g.me.inkwell.length = 4; }],
    ['Sulley - Strategic Scarer', 'strength', 6, 6, () => { g.me.inkwell.length = 5; }],
    ['Megavolt - Electrical Menace', 'resist', 2, 0, () => g.hand(PLAIN)],
    ['Megavolt - Electrical Menace', 'resist', 2, 2, () => g.hand(PLAIN, g.opp)],
];
const value = (card: any, what: Case[1]) => what === 'resist' ? resist(g, card) : stat(g, card, what);

it.each(cases)('%s: %s %i, then %i', async (name, what, before, after, change) => {
    const card = g.board(name);
    expect(value(card, what)).toBe(before);
    change(card);
    expect(value(card, what)).toBe(after);
});

it('Pacha - Panicked Customer: +4 ¤ in your turn only', async () => {
    const pacha = g.board('Pacha - Panicked Customer');
    expect(stat(g, pacha, 'strength')).toBe(6);
    pacha.ready = false; // or he must challenge
    await g.pass();
    expect(stat(g, pacha, 'strength')).toBe(2);
});

describe('your Floodborn characters', () => {
    it.each([
        ["Rapunzel's Tower - Taken by the Vine", 'willpower', 5, 2],
        ['Ring of Stones - Taken by the Vine', 'lore', 2, 1],
        ['Gaston - Created by the Vine', 'strength', 9, 1],
        ['Willie the Giant - Created by the Vine', 'resist', 0, 1],
    ] as [string, Case[1], number, number][])('%s: %s', async (name, what, printed, more) => {
        const [mine, theirs, other] = [g.board(FLOODBORN), g.board(FLOODBORN, g.opp), g.board(PLAIN)];
        const plain = value(other, what);
        g.board(name);
        expect([value(mine, what), value(theirs, what), value(other, what)]).toEqual([printed + more, printed, plain]);
    });

    it("Beast's Castle - Overrun by the Vine: Rush", async () => {
        g.board("Beast's Castle - Overrun by the Vine");
        const target = g.board(BIG, g.opp, { exerted: true });
        const [fresh, plain] = [await g.play(FLOODBORN), await g.play(PLAIN)];
        expect(await canChallenge(g, plain, target)).toBe(false);
        expect(await canChallenge(g, fresh, target)).toBe(true);
    });

    it('Robin Hood - Created by the Vine: Alert', async () => {
        const flying = g.board(EVASIVE, g.opp, { exerted: true });
        const [floodborn, plain] = [g.board(FLOODBORN), g.board(PLAIN)];
        expect(await canChallenge(g, floodborn, flying)).toBe(false);
        g.board('Robin Hood - Created by the Vine');
        expect(await canChallenge(g, plain, flying)).toBe(false);
        expect(await canChallenge(g, floodborn, flying)).toBe(true);
    });

    it('The Vine - Towering Stalk: the other exerted ones have Bodyguard', async () => {
        const vine = g.board('The Vine - Towering Stalk', g.me, { exerted: true });
        const [floodborn, plain, ready] = [g.board(FLOODBORN, g.me, { exerted: true }), g.board(PLAIN, g.me, { exerted: true }), g.board(FLOODBORN)];
        expect([vine, floodborn, plain, ready].map(card => keywords(g, card).includes('bodyguard'))).toEqual([false, true, false, false]);
        await g.pass();
        const attacker = g.board(PLAIN, g.opp);
        expect(await canChallenge(g, attacker, plain)).toBe(false);
        expect(await canChallenge(g, attacker, floodborn)).toBe(true);
    });
});

it('Diablo - Protecting His Mistress: Resist +1 for your Maleficents, whose damage is reduced', async () => {
    const MALEFICENT = 'Maleficent - Exultant Spellcaster';
    const [mine, theirs, other] = [g.board(MALEFICENT), g.board(MALEFICENT, g.opp), g.board(PLAIN)];
    const diablo = g.board('Diablo - Protecting His Mistress');
    expect([mine, theirs, other, diablo].map(card => resist(g, card))).toEqual([1, 0, 0, 0]);
    mine.ready = false;
    await g.pass();
    await g.challenge(g.board(HUNNY, g.opp), mine); // 2 ¤
    expect([mine.damage, mine.zone]).toEqual([1, Play]);
});

describe('Evasive', () => {
    it("Peter Pan & Tinker Bell - Fast Friends: only characters with Evasive can challenge yours", async () => {
        const mine = g.board(PLAIN, g.me, { exerted: true });
        const pair = g.board('Peter Pan & Tinker Bell - Fast Friends');
        const [theirs, flying] = [g.board(BIG, g.opp), g.board(EVASIVE, g.opp)];
        expect([mine, pair, theirs].map(card => keywords(g, card).includes('evasive'))).toEqual([true, true, false]);
        await g.pass();
        expect(await canChallenge(g, theirs, mine)).toBe(false);
        expect(await canChallenge(g, flying, mine)).toBe(true);
    });

    it('Roo - Hunny Rogue: with another Hunny character of yours', async () => {
        const roo = g.board('Roo - Hunny Rogue', g.me, { exerted: true });
        g.board(HUNNY, g.opp);
        expect(keywords(g, roo)).toEqual(['ward']);
        g.board(HUNNY);
        expect(keywords(g, roo).sort()).toEqual(['evasive', 'ward']);
        await g.pass();
        expect(await canChallenge(g, g.board(BIG, g.opp), roo)).toBe(false);
    });

    it("Buzz Lightyear - Grounded can't gain it, from a character or an action", async () => {
        const [buzz, other] = [g.board('Buzz Lightyear - Grounded', g.me, { exerted: true }), g.board(PLAIN)];
        g.board('Peter Pan & Tinker Bell - Fast Friends');
        await g.play('Protective Aura');
        expect([buzz, other].map(card => keywords(g, card).includes('evasive'))).toEqual([false, true]);
        await g.pass();
        expect(await canChallenge(g, g.board(BIG, g.opp), buzz)).toBe(true);
    });
});

describe.each(['Madam Mim - Hummingbird', 'Hidden Inkcaster'])('%s', name => {
    const DARK = 'Maleficent - Biding Her Time'; // no ◉
    const ink = (card: any) => g.h.turnManager.resolveAction({ type: ActionType.InkCard, playerId: g.me.id, cardId: card.instanceId } as any);
    const offered = (card: any) => getValidActions(g.h.turnManager, g.me.id).some(a => a.type === ActionType.InkCard && a.cardId === card.instanceId);

    it.each([[true, Inkwell], [false, Hand]])('yours: %s: a card without ◉ ends in the %s', async (mine, zone) => {
        const card = g.hand(DARK);
        expect([offered(card), await ink(card)]).toEqual([false, false]);
        g.board(name, mine ? g.me : g.opp);
        expect([offered(card), await ink(card), card.zone]).toEqual([mine, mine, zone]);
    });
});

it.each([['Roz - Always Watching', false], ["Merlin's Cottage - The Wizard's Home", true]])("%s: the opponent's top card is faceup; yours: %s", (name, both) => {
    const faceup = () => [g.opp, g.me].map(player => g.h.turnManager.abilitySystem.faceupTopCard(player));
    expect(faceup()).toEqual([undefined, undefined]);
    g.board(name);
    expect(faceup()).toEqual([t.top(g.opp), both ? t.top(g.me) : undefined]);
    t.deckTop(g, g.opp, ITEM);
    expect(faceup()[0].fullName).toBe(ITEM);
});
