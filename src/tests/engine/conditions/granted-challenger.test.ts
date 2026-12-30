import { describe, expect, it } from 'vitest';
import { Game } from './turn-history-game';

/** No abilities; exerted, and made tough enough that nothing below banishes it, so its damage can be read back. */
const WALL = 'Stitch - New Dog';

async function damageDealt(attackerName: string, alongside: string[] = []): Promise<number> {
    const g = await Game.start();
    alongside.forEach(name => g.board(name));
    const attacker = g.board(attackerName);
    const wall = g.board(WALL, g.opp, { exerted: true });
    wall.willpower = wall.baseWillpower = 50;
    await g.challenge(attacker, wall);
    return wall.damage - (g.h.getCard(attackerName).strength ?? 0);
}

describe('Challenger is added exactly once', () => {
    it.each([
        ['Peter Pan - Fearless Fighter', "Tinker Bell - Peter Pan's Ally", 1],
        ['Captain Hook - Forceful Duelist', "Captain Hook's Rapier", 3], // printed +2, granted +1
        ['Mickey Mouse - Artful Rogue', 'Pete - Created by the Vine', 1],
    ])('%s beside %s: +%i', async (attacker, granter, bonus) => {
        expect(await damageDealt(attacker, [granter])).toBe(bonus);
    });

    it('is not granted to a character outside the filter', async () => {
        expect(await damageDealt('Peter Pan - Fearless Fighter', ['Pete - Created by the Vine'])).toBe(0);
    });

    it('stays at the printed value without a granter', async () => {
        expect(await damageDealt('Captain Hook - Forceful Duelist')).toBe(2);
    });

    it('adds up across two granters', async () => {
        expect(await damageDealt('Peter Pan - Fearless Fighter',
            ["Tinker Bell - Peter Pan's Ally", "Tinker Bell - Peter Pan's Ally"])).toBe(2);
    });
});
