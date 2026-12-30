import { beforeEach, describe, expect, it } from 'vitest';
import { ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Damage from an effect passes its source as the banisher, which was taken to mean a challenge. */
describe('"banished in a challenge" and damage from effects', () => {
    let g: Game;
    beforeEach(async () => { g = await Game.start(); });

    it('Marshmallow returns to hand from a challenge, but not from Smash', async () => {
        const smashed = g.board('Marshmallow - Persistent Guardian', g.opp, { damage: 2 });
        await g.play('Smash', smashed);
        expect(smashed.zone).toBe(ZoneType.Discard);

        const challenged = g.board('Marshmallow - Persistent Guardian', g.opp, { exerted: true, damage: 2 });
        await g.challenge(g.board(VANILLA), challenged);
        expect(challenged.zone).toBe(ZoneType.Hand);
    });

    it('Tinker Bell deals her 2 damage after banishing in a challenge, not after Rock the Boat', async () => {
        const weak = g.board('Sleepy - Nodding Off', g.opp, { damage: 2 });
        const other = g.board(VANILLA, g.opp);
        g.prefer.add(other.instanceId);
        const tink = await g.play('Tinker Bell - Giant Fairy');
        expect(weak.zone).toBe(ZoneType.Discard);
        expect(other.damage).toBe(1);

        tink.turnPlayed = -1;
        await g.challenge(tink, g.board('Sleepy - Nodding Off', g.opp, { exerted: true }));
        expect(other.damage).toBe(3);
    });

    it('"when this character is banished" fires once either way', async () => {
        await g.play('Smash', g.board('Baloo - von Bruinwald XIII', g.opp));
        expect(g.opp.lore).toBe(2);
        await g.challenge(g.board(VANILLA), g.board('Baloo - von Bruinwald XIII', g.opp, { exerted: true }));
        expect(g.opp.lore).toBe(4);
    });
});
