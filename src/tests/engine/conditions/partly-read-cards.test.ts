import { describe, it, expect } from 'vitest';
import { Game } from './turn-history-game';
import { ActionType, CardInstance } from '../../../engine/models';

/** Cards the engine read only in part. */

const PLAIN = 'Triton - The Sea King'; // 5 ¤, 9 ⛉

const offers = (g: Game, card: CardInstance, type: ActionType) =>
    g.h.turnManager.getValidActions(g.active.id).some(a => a.type === type && a.cardId === card.instanceId);

describe('Whole texts of actions that were read in part', () => {
    it.each(['Bestow a Gift', 'Making Magic'])('%s moves the damage', async name => {
        const g = await Game.start();
        const mine = g.board(PLAIN, g.me, { damage: 2 });
        const theirs = g.board(PLAIN, g.opp);
        g.prefer.add(mine.instanceId).add(theirs.instanceId);
        await g.play(name);
        expect([mine.damage, theirs.damage]).toEqual([1, 1]);
        expect(g.me.hand).toHaveLength(name === 'Making Magic' ? 1 : 0);
    });

    it.each([['Heal What Has Been Hurt', 3], ['Healing Touch', 2]])('%s heals once and draws', async (name, left) => {
        const g = await Game.start();
        const mine = g.board(PLAIN, g.me, { damage: 6 });
        await g.play(name, mine);
        expect(mine.damage).toBe(left);
        expect(g.me.hand).toHaveLength(1);
    });

    it('Try Everything readies the healed character, which can then neither quest nor challenge', async () => {
        const g = await Game.start();
        const mine = g.board(PLAIN, g.me, { damage: 6, exerted: true });
        g.board(PLAIN, g.opp, { exerted: true });
        await g.play('Try Everything', mine);
        expect([mine.damage, mine.ready]).toEqual([3, true]);
        expect(offers(g, mine, ActionType.Quest)).toBe(false);
        expect(offers(g, mine, ActionType.Challenge)).toBe(false);
    });
});

describe('The 2.10 list', () => {
    it('Figaro - Tuxedo Cat: opposing items enter play exerted, nothing else does', async () => {
        const g = await Game.start();
        g.board('Figaro - Tuxedo Cat', g.opp);
        expect((await g.play('Dinglehopper')).ready).toBe(false);
        expect((await g.play(PLAIN)).ready).toBe(true);
    });

    it("We Don't Talk About Bruno: one character, and its player discards", async () => {
        const g = await Game.start();
        const [a, b] = [g.board(PLAIN, g.opp), g.board(PLAIN, g.opp)];
        await g.play("We Don't Talk About Bruno", a);
        expect(g.opp.play).toEqual([b]);
        expect(g.opp.discard.length + g.opp.hand.length).toBe(1);
        expect(g.opp.discard).toHaveLength(1);
    });

    it.each([false, true])('Launchpad - Trusty Sidekick: discards unless Darkwing Duck is there (%s)', async there => {
        const g = await Game.start();
        const launchpad = g.board('Launchpad - Trusty Sidekick');
        if (there) g.board('Darkwing Duck - Cool Under Pressure');
        await g.use(launchpad);
        expect(g.me.hand).toHaveLength(there ? 1 : 0);
        expect(g.me.discard).toHaveLength(there ? 0 : 1);
    });

    it.each([false, true])('Mystical Rose: Beast +2 ◊ this turn, and moves damage only with Belle (%s)', async belle => {
        const g = await Game.start();
        const rose = g.board('Mystical Rose');
        const beast = g.board('Beast - Wolfsbane', g.me, { damage: 2 });
        if (belle) g.board('Belle - Strange but Special');
        const victim = g.board(PLAIN, g.opp);
        const lore = beast.lore!;
        g.prefer.add(beast.instanceId).add(victim.instanceId);
        await g.use(rose);
        expect(beast.lore).toBe(lore + 2);
        expect([beast.damage, victim.damage]).toEqual(belle ? [0, 2] : [2, 0]);
        await g.pass();
        expect(beast.lore).toBe(lore);
    });
});
