import { beforeEach, describe, expect, it } from 'vitest';
import { CardInstance, ZoneType } from '../../engine/models';
import { moveCardToZone } from '../../engine/state';
import { Game, VANILLA } from './conditions/turn-history-game';

/** "At the end of your turn, remove all damage from this character and return only this card to your hand." */

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const WU = 'Grandma Wu - Fierce Red Panda', WISE_WU = 'Grandma Wu - Wise Grandmother';
const KRONK = 'Kronk - Right-Hand Man'; // 6 ¤, 6 ⛉, no abilities
const shift = (name: string, target: CardInstance) => g.play(name, undefined, { shiftOnto: target });
const { Hand, Play, Discard } = ZoneType;

it.each([
    [WU, WISE_WU],
    ['Meilin Lee - Popular Red Panda', 'Meilin Lee - Losing Control'],
    ['Ming Lee - Giant Red Panda', 'Ming Lee - Proud Parent'],
    ['Sun Yee - Red Panda Spirit', 'Meilin Lee - Losing Control'],
])('%s goes back to the hand, and %s stays in play', async (name, onto) => {
    const below = g.board(onto);
    const panda = await shift(name, below);
    const index = g.me.play.indexOf(panda);
    await g.pass();
    expect([panda.zone, below.zone]).toEqual([Hand, Play]);
    expect(g.me.hand).toContain(panda);
    expect(g.me.play.indexOf(below)).toBe(index);
    expect(g.me.play).not.toContain(panda);
    expect(panda.meta.shiftedUnder).toBeUndefined();
});

describe('the character that stays', () => {
    it('has no damage, is as ready as the one above was, and where that one was', async () => {
        const wall = g.board('The Wall - Border Fortress');
        const below = g.board(WISE_WU);
        await g.move(below, wall);
        const panda = await shift(WU, below);
        await g.challenge(panda, g.board(KRONK, g.opp, { exerted: true }));
        expect([panda.damage, panda.ready]).toEqual([6, false]);
        await g.pass();
        expect([below.damage, below.ready, below.locationId, panda.damage]).toEqual([0, false, wall.instanceId, 0]);
        await g.pass();
        expect(below.ready).toBe(true);
    });

    it('has its own text again, and the card in the hand has not', async () => {
        const below = g.board(WISE_WU); // Challenger +2, 1 ¤
        for (let turn = 0; turn < 2; turn++) {
            await shift(WU, below);
            await g.pass();
            await g.pass();
        }
        const target = g.board(KRONK, g.opp, { exerted: true });
        expect(g.me.lore).toBe(2); // 1 for each shift onto her
        await g.challenge(below, target);
        expect(target.damage).toBe(3);
        expect(g.me.lore).toBe(2); // Fierce Red Panda would gain 2 more
    });

    it('keeps the cards that were under it', async () => {
        const first = g.board('Meilin Lee - Losing Control');
        const under = g.add(g.me, VANILLA, Discard);
        g.me.discard.splice(g.me.discard.indexOf(under), 1);
        first.cardsUnder = [under];
        first.meta = { cardsUnder: first.cardsUnder };
        const panda = await shift('Meilin Lee - Popular Red Panda', first);
        await g.pass();
        await g.play('Dragon Fire', first);
        expect([first.zone, under.zone, panda.zone]).toEqual([Discard, Discard, Hand]);
    });
});

it('removing the damage counts as removing damage', async () => {
    g.board('Grand Pabbie - Oldest and Wisest'); // "Whenever you remove 1 or more damage from one of your characters, gain 2 lore."
    await shift(WU, g.board(WISE_WU, g.me, { damage: 1 }));
    const { lore } = g.me;
    await g.pass();
    expect(g.me.lore).toBe(lore + 2);
});

it('only at the end of your own turn', async () => {
    const below = g.board(WISE_WU, g.opp);
    await g.pass();
    const panda = await shift(WU, below);
    await g.pass();
    expect([panda.zone, below.zone]).toEqual([Hand, Play]);
    expect(g.opp.hand).toContain(panda);
});

it('not when it was played for its full cost, also after an earlier Shift', async () => {
    const played = await g.play(WU);
    const shifted = await shift(WU, g.board(WISE_WU));
    await g.play('Dragon Fire', shifted);
    expect(shifted.zone).toBe(Discard);
    moveCardToZone(g.me, shifted, Hand);
    g.me.inkwell.forEach((card: any) => { card.ready = true; });
    await g.h.turnManager.playCard(g.me, shifted.instanceId);
    await g.pass();
    expect([played.zone, shifted.zone]).toEqual([Play, Play]);
});

it('a character shifted on top of it is not returned', async () => {
    const wu = await shift(WU, g.board(WISE_WU));
    const top = await shift('Baymax - Giant Robot', wu); // Universal Shift
    await g.pass();
    expect([top.zone, top.meta.shiftedUnder]).toEqual([Play, wu]);
});

it('Grandma Wu on top of a Grandma Wu that was shifted too: only the one on top returns', async () => {
    const wise = g.board(WISE_WU);
    const first = await shift(WU, wise);
    const second = await shift(WU, first);
    await g.pass();
    expect([second.zone, first.zone, first.meta.shiftedUnder]).toEqual([Hand, Play, wise]);
    await g.pass();
    await g.pass(); // the end of the next turn
    expect([first.zone, wise.zone]).toEqual([Hand, Play]);
});

it('returns also when the character under it is gone', async () => {
    const below = g.board(WISE_WU);
    const panda = await shift(WU, below);
    await g.play('Come Out and Fight!', panda); // puts it on the bottom of the deck
    expect(below.zone).toBe(ZoneType.Deck);
    await g.pass();
    expect(panda.zone).toBe(Hand);
    expect(g.me.play).not.toContain(panda);
});
