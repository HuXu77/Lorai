import { beforeEach, describe, expect, it } from 'vitest';
import { CardInstance } from '../../engine/models';
import { Game } from './conditions/turn-history-game';

/** ◊ is lore, ⛉ is willpower and ¤ is strength: nine copies of that table had two of them swapped. */

const PLAIN = 'Magic Broom - Lively Sweeper'; // 2 ¤, 4 ⛉, no abilities
const stats = (c: CardInstance) => [c.strength, c.willpower, c.lore];
const plus = ([s, w, l]: any[], [ds, dw, dl]: number[]) => [s + ds, w + dw, l + dl];

let g: Game;
beforeEach(async () => { g = await Game.start(); });

describe('"chosen character gets +N ◊ this turn"', () => {
    it.each([
        ['Chip - Friend Indeed', 1],
        ['Darling Dear - Beloved Wife', 2],
        ['Donald Duck - Musketeer Soldier', 1],
        ['Pocahontas - Finding the Way', 1],
        ['Sneezy - Startlingly Loud', 1],
    ])('%s gives +%i ◊, which counts when questing and ends with the turn', async (name, amount) => {
        const chosen = g.board(PLAIN);
        const before = stats(chosen);
        await g.play(name, chosen);
        expect(stats(chosen)).toEqual(plus(before, [0, 0, amount]));

        const lore = g.me.lore;
        await g.quest(chosen);
        expect(g.me.lore - lore).toBe((before[2] ?? 0) + amount);

        await g.pass();
        expect(stats(chosen)).toEqual(before);
    });
});

describe('"+N ¤ this turn" read as lore', () => {
    it('Flash - Records Specialist gives a Detective +2 ¤ when he quests', async () => {
        const detective = g.board('Judy Hopps - Optimistic Officer');
        detective.subtypes = [...detective.subtypes, 'Detective'];
        const before = stats(detective);
        g.prefer.add(detective.instanceId);
        await g.quest(g.board('Flash - Records Specialist'));
        expect(stats(detective)).toEqual(plus(before, [2, 0, 0]));
        await g.pass();
        expect(stats(detective)).toEqual(before);
    });

    it('Mulan - Elite Archer gets +3 ¤ if she was shifted', async () => {
        const base = g.board('Mulan - Reflecting');
        const mulan = await g.play('Mulan - Elite Archer', undefined, { shiftOnto: base });
        const printed = [mulan.baseStrength, mulan.baseWillpower, mulan.baseLore];
        expect(stats(mulan)).toEqual(plus(printed, [3, 0, 0]));
        await g.pass();
        expect(stats(mulan)).toEqual(printed);
    });

    it('Tuk Tuk - Lively Partner gives the other character +2 ¤', async () => {
        const other = g.board(PLAIN);
        g.board('Never Land - Mermaid Lagoon'); // no abilities: they do move there
        const before = stats(other);
        await g.play('Tuk Tuk - Lively Partner', other);
        expect(stats(other)).toEqual(plus(before, [2, 0, 0]));
        await g.pass();
        expect(stats(other)).toEqual(before);
    });
});
