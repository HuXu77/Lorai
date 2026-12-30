import { beforeEach, describe, expect, it } from 'vitest';
import { CardInstance, ZoneType } from '../../engine/models';
import { holdBanishmentChecks, releaseBanishmentChecks, checkMovedDamage } from '../../engine/combat';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Moved damage was added to the character it moved to, and nothing then checked its willpower. */
describe('moving damage onto a character', () => {
    let g: Game;
    beforeEach(async () => { g = await Game.start(); });
    const choose = (...cards: CardInstance[]) => cards.forEach(c => g.prefer.add(c.instanceId));

    it('leaves it in play below its willpower and banishes it at its willpower', async () => {
        const mine = g.board(VANILLA, g.me, { damage: 2 });
        const theirs = g.board('Sleepy - Nodding Off', g.opp, { damage: 1 }); // 3 willpower
        choose(mine, theirs);

        await g.play('Belle - Untrained Mystic');
        expect([mine.damage, theirs.damage, theirs.zone]).toEqual([1, 2, ZoneType.Play]);

        await g.play('Belle - Untrained Mystic');
        expect(mine.damage).toBe(0);
        expect(g.opp.discard).toContain(theirs);
        expect(g.opp.play).not.toContain(theirs);
    });

    it('works from an activated ability', async () => {
        const mine = g.board(VANILLA, g.me, { damage: 1 });
        const theirs = g.board('Sleepy - Nodding Off', g.opp, { damage: 2 });
        choose(mine, theirs);
        await g.use(g.board('Rose Lantern'));
        expect(theirs.zone).toBe(ZoneType.Discard);
    });

    it('fires "when banished" exactly once', async () => {
        const mine = g.board(VANILLA, g.me, { damage: 3 });
        const baloo = g.board('Baloo - von Bruinwald XIII', g.opp, { damage: 1 }); // 3 willpower
        choose(mine, baloo);
        await g.play('Belle - Accomplished Mystic');
        expect(g.opp.discard.filter((c: any) => c === baloo)).toHaveLength(1);
        expect(g.opp.lore).toBe(2);
    });

    it('is not a banish in a challenge', async () => {
        const mine = g.board(VANILLA, g.me, { damage: 1 });
        const marshmallow = g.board('Marshmallow - Persistent Guardian', g.opp, { damage: 4 });
        choose(mine, marshmallow);
        await g.play('Belle - Untrained Mystic');
        expect(marshmallow.zone).toBe(ZoneType.Discard);
    });

    it('banishes a character that moves lethal damage onto itself', async () => {
        const hurt = g.board(VANILLA, g.me, { damage: 3 });
        const luisa = g.board('Luisa Madrigal - No Pressure', g.me, { damage: 3 }); // 7 willpower
        choose(hurt);
        await g.quest(luisa);
        expect([luisa.damage, luisa.zone]).toEqual([6, ZoneType.Play]);

        const weaker = g.board('Luisa Madrigal - No Pressure', g.me, { damage: 5 });
        hurt.damage = 3;
        await g.quest(weaker);
        expect(weaker.zone).toBe(ZoneType.Discard);
    });

    describe('Luisa Madrigal - Confident Climber (4 willpower), who moves it on again', () => {
        it('survives reaching her willpower when the same ability takes the damage off her', async () => {
            const hurt = g.board(VANILLA, g.me, { damage: 1 });
            const luisa = g.board('Luisa Madrigal - Confident Climber', g.me, { damage: 3 });
            const theirs = g.board('Sleepy - Nodding Off', g.opp);
            choose(hurt, theirs);
            await g.use(luisa);
            expect([luisa.damage, luisa.zone]).toEqual([0, ZoneType.Play]);
            expect(theirs.zone).toBe(ZoneType.Discard);
        });

        it('is banished when there is nobody to move it to', async () => {
            const hurt = g.board(VANILLA, g.me, { damage: 1 });
            const luisa = g.board('Luisa Madrigal - Confident Climber', g.me, { damage: 3 });
            choose(hurt);
            await g.use(luisa);
            expect(luisa.zone).toBe(ZoneType.Discard);
        });
    });

    it('a group of effects inside an ability leaves the waiting checks to the ability', async () => {
        const theirs = g.board('Sleepy - Nodding Off', g.opp, { damage: 3 });
        const context = {};
        expect(holdBanishmentChecks(context)).toBe(true);
        await checkMovedDamage(g.h.turnManager, theirs, context);
        expect(holdBanishmentChecks(context)).toBe(false);
        expect(theirs.zone).toBe(ZoneType.Play);
        await releaseBanishmentChecks(context);
        expect(theirs.zone).toBe(ZoneType.Discard);
    });
});
