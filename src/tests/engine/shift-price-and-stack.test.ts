import { beforeEach, describe, expect, it } from 'vitest';
import { Game, VANILLA } from './conditions/turn-history-game';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';
import { getValidActions } from '../../engine/ai/valid-actions';
import { shiftOptions } from '../../engine/turn-manager/card-play-helpers';

/** What shifting costs, what a shifted character goes on top of, and what it takes over (rule 8.10). */

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const ROCK_STAR = 'Stitch - Rock Star'; // cost 6, Shift 4
const readyInk = () => g.me.inkwell.filter((c: any) => c.ready).length;
const setReadyInk = (n: number) => g.me.inkwell.forEach((c: any, i: number) => { c.ready = i < n; });
const shiftOnto = (card: CardInstance, target: CardInstance) => g.h.turnManager.resolveAction({
    type: ActionType.PlayCard, playerId: g.me.id, cardId: card.instanceId, shiftTargetId: target.instanceId,
});
/** The ink that shifting onto `target` really takes. */
const paid = async (card: CardInstance, target: CardInstance) => {
    const before = readyInk();
    expect(await shiftOnto(card, target)).toBe(true);
    return before - readyInk();
};
const offeredTargets = (card: CardInstance) => getValidActions(g.h.turnManager, g.me.id)
    .filter(a => a.cardId === card.instanceId && a.shiftTargetId).map(a => a.shiftTargetId);

describe('what shifting costs', () => {
    it('Lantern: the next character you play may be shifted, and that uses the discount up', async () => {
        await g.use(g.board('Lantern'));
        expect(await paid(g.hand(ROCK_STAR), g.board('Stitch - New Dog'))).toBe(3);
        expect(g.cost(g.hand(VANILLA))).toBe(8);
    });

    it('Mrs. Incredible - Created by the Vine: only the next character you shift', async () => {
        g.board('Mrs. Incredible - Created by the Vine');
        await g.quest(g.board(ROCK_STAR));
        expect(g.cost(g.hand(VANILLA))).toBe(8);
        await g.play('Stitch - New Dog'); // played, not shifted: the discount stays
        expect(await paid(g.hand(ROCK_STAR), g.board('Stitch - New Dog'))).toBe(3);
        expect(await paid(g.hand(ROCK_STAR), g.board('Stitch - New Dog'))).toBe(4);
    });

    it('Belle - Always Reading: the menu, the bot and the engine agree on the price of each target', async () => {
        const reading = g.board('Belle - Always Reading');
        const other = g.board('Belle - Inventive Engineer');
        const card = g.hand('Belle - Mechanic Extraordinaire'); // Shift 7
        setReadyInk(6);
        const menu = shiftOptions(g.h.turnManager, g.me, card)!;
        expect([menu.cost, menu.costOnto(reading), menu.costOnto(other)]).toEqual([6, 6, 7]);
        expect(menu.costOnto({ ...reading })).toBe(6); // the screen holds copies of the cards
        expect(offeredTargets(card)).toEqual([reading.instanceId]);
        expect(await shiftOnto(card, other)).toBe(false);
        expect(await paid(card, reading)).toBe(6);
    });

    it('Belle - Mechanic Extraordinaire: cheaper for each item in the discard, but only her Shift', async () => {
        g.add(g.me, 'Dragon Gem', ZoneType.Discard);
        g.add(g.me, 'Lantern', ZoneType.Discard);
        const card = g.hand('Belle - Mechanic Extraordinaire');
        expect(g.cost(card)).toBe(9);
        expect(await paid(card, g.board('Belle - Inventive Engineer'))).toBe(5);
    });
});

describe('Duo and Combo Shift', () => {
    const MICKEY = 'Mickey Mouse - True Friend', MINNIE = 'Minnie Mouse - Beloved Princess';
    const DUO = 'Mickey Mouse & Minnie Mouse - Adventuring Duo', COMBO = 'Sulley & Boo - Scare Buddies';

    it('Duo goes on top of both, and they leave play with it', async () => {
        const mickey = g.board(MICKEY), minnie = g.board(MINNIE);
        const duo = g.hand(DUO);
        expect(await paid(duo, mickey)).toBe(0);
        expect(g.me.play).toEqual([duo]);
        expect(g.asked).toEqual([]); // only one Minnie Mouse: nothing to choose
        await g.play('Pleakley - Scientific Expert', duo);
        expect([duo, mickey, minnie].every(c => g.me.inkwell.includes(c))).toBe(true);
    });

    it('Duo: the player chooses which of two', async () => {
        const mickey = g.board(MICKEY), minnie = g.board(MINNIE), other = g.board('Minnie Mouse - Always Classy');
        g.prefer.add(other.instanceId);
        const duo = g.hand(DUO);
        await shiftOnto(duo, mickey);
        expect(g.me.play).toEqual([minnie, duo]);
        expect(g.asked).toHaveLength(1);
        expect(g.asked[0].options.map((o: any) => o.id)).toEqual([minnie.instanceId, other.instanceId]);
    });

    it('Combo goes on one or on both, as the player likes', async () => {
        const sulley = g.board('Sulley - The New Boss'), boo = g.board('Boo - Human Child');
        g.answer = choice => choice.source?.abilityName === 'Shift' ? [] : undefined;
        const first = g.hand(COMBO);
        await shiftOnto(first, sulley);
        expect(g.me.play).toEqual([boo, first]);

        const newSulley = g.board('Sulley - The New Boss');
        g.answer = undefined;
        const second = g.hand(COMBO);
        expect(await paid(second, boo)).toBe(4);
        expect(g.me.play).toContain(second);
        expect(g.me.play).not.toContain(boo);
        expect([first, newSulley].filter(c => g.me.play.includes(c))).toHaveLength(1);
    });

    it('takes over the damage of both, and is exerted and drying if one of them is', async () => {
        const mickey = g.board(MICKEY, g.me, { damage: 1 });
        const minnie = g.board(MINNIE, g.me, { damage: 1, exerted: true });
        minnie.turnPlayed = g.h.game.state.turnCount;
        const duo = g.hand(DUO);
        await shiftOnto(duo, mickey);
        expect([duo.damage, duo.ready, duo.turnPlayed]).toEqual([2, false, g.h.game.state.turnCount]);
    });

    it('takes the whole stack along when one of the two was shifted itself', async () => {
        const boo = g.board('Boo - Human Child');
        const sulley = g.board('Sulley - The New Boss');
        const first = g.hand(COMBO), second = g.hand(COMBO);
        g.answer = choice => choice.source?.abilityName === 'Shift' ? [] : undefined;
        await shiftOnto(first, sulley);
        g.answer = undefined;
        await shiftOnto(second, first);
        expect(g.me.play).toEqual([second]);
        await g.play('Pleakley - Scientific Expert', second);
        expect([first, second, sulley, boo].every(c => g.me.inkwell.includes(c))).toBe(true);
    });
});

it('a shifted character has not used the ability that the one beneath it used', async () => {
    const thinker = g.board('Kida - Creative Thinker');
    await g.use(thinker);
    const scion = g.hand('Kida - Crystal Scion');
    expect(await shiftOnto(scion, thinker)).toBe(true);
    expect(getValidActions(g.h.turnManager, g.me.id)
        .some(a => a.type === ActionType.UseAbility && a.cardId === scion.instanceId)).toBe(true);
    await g.use(scion);
});
