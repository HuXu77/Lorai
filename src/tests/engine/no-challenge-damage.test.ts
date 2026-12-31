import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from './conditions/turn-history-game';

/** "Takes no damage from challenges": for as long as it says, and only from challenges. */

const BIG = 'Maui - Demigod'; // 8/8
const PLAIN = 'Kashekim - Ancient Ruler'; // 4/3
const FIREBALL = 'Fire the Cannons!'; // action: deal 2 damage to chosen character

let g: Game;
beforeEach(async () => { g = await Game.start(); });

describe('Noi - Acrobatic Baby', () => {
    it('takes no damage as the challenger after an action, and still deals hers', async () => {
        const noi = g.board('Noi - Acrobatic Baby');
        const target = g.board(BIG, g.opp, { exerted: true });
        await g.play(FIREBALL, target);
        await g.challenge(noi, target);
        expect([noi.zone, noi.damage, target.damage]).toEqual(['Play', 0, 2 + noi.strength!]);
    });

    it('takes it without an action, and again the turn after', async () => {
        const noi = g.board('Noi - Acrobatic Baby');
        const target = g.board(BIG, g.opp, { exerted: true });
        await g.play(FIREBALL, target);
        await g.pass();
        noi.ready = false;
        await g.challenge(target, noi);
        expect(noi.zone).toBe('Discard');
    });

    it('is still damaged by an effect', async () => {
        const noi = g.board('Noi - Acrobatic Baby');
        await g.play(FIREBALL, noi);
        await g.play(FIREBALL, noi);
        expect(noi.zone).toBe('Discard');
    });
});

describe('Mulan - Standing Her Ground', () => {
    const boosted = async (boost: boolean) => {
        const mulan = g.board('Mulan - Standing Her Ground');
        const host = g.board('Beast - Aggressive Lord');
        const target = g.board(PLAIN, g.opp, { exerted: true });
        if (boost) await g.use(host);
        return { mulan, target };
    };

    it('takes no damage once a card was put under any of your characters', async () => {
        const { mulan, target } = await boosted(true);
        await g.challenge(mulan, target);
        expect([mulan.zone, mulan.damage, target.zone]).toEqual(['Play', 0, 'Discard']);
    });

    it('takes it otherwise', async () => {
        const { mulan, target } = await boosted(false);
        await g.challenge(mulan, target);
        expect(mulan.zone).toBe('Discard');
    });

    it("takes it on an opponent's turn", async () => {
        const { mulan, target } = await boosted(true);
        await g.pass();
        mulan.ready = false;
        await g.challenge(target, mulan);
        expect(mulan.zone).toBe('Discard');
    });
});

describe("Nothing We Won't Do", () => {
    it('readies all of yours, who take no challenge damage and cannot quest', async () => {
        const [one, two] = [g.board(PLAIN, g.me, { exerted: true }), g.board(PLAIN, g.me, { exerted: true })];
        const target = g.board(BIG, g.opp, { exerted: true });
        await g.play("Nothing We Won't Do");
        expect([one.ready, two.ready]).toEqual([true, true]);
        await expect(g.quest(two)).rejects.toThrow();
        await g.challenge(one, target);
        expect([one.damage, one.zone, target.damage]).toEqual([0, 'Play', 4]);
    });
});

describe('Mickey Mouse - Pirate Captain', () => {
    it('protects the one Pirate that is chosen', async () => {
        const mickey = g.board('Mickey Mouse - Pirate Captain');
        const piglet = g.board('Piglet - Pooh Pirate Captain');
        const target = g.board(BIG, g.opp, { exerted: true });
        const plain = g.board(PLAIN);
        g.prefer.add(piglet.instanceId);
        await g.quest(mickey);
        expect(g.asked.flatMap(c => c.options.filter((o: any) => o.valid !== false).map((o: any) => o.id))).not.toContain(plain.instanceId);
        expect(piglet.strength).toBe(4);
        await g.challenge(piglet, target);
        expect([piglet.zone, piglet.damage, target.damage]).toEqual(['Play', 0, 4]);
        await g.challenge(plain, target);
        expect(plain.zone).toBe('Discard');
    });
});
