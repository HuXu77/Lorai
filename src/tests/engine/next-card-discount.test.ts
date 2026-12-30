import { describe, expect, it } from 'vitest';
import { Game, VANILLA } from './conditions/turn-history-game';

const ITEM = 'Dinglehopper';
const PIRATE = 'Captain Hook - Forceful Duelist';

/** Quest with a "you pay 1 ⬡ less for the next … you play this turn" character, then price cards. */
async function afterQuest(name: string) {
    const g = await Game.start();
    await g.quest(g.board(name));
    return { g, off: (card: string) => { const c = g.hand(card); return c.cost - g.cost(c); } };
}

describe('"You pay 1 ⬡ less for the next … you play this turn"', () => {
    it.each([
        ['Belle - Inventive Engineer', ITEM, VANILLA],
        ['Doc - Leader of the Seven Dwarfs', VANILLA, ITEM],
        ['Winnie the Pooh - Hunny Pirate', PIRATE, VANILLA],
        ['Aurora - Holding Court', 'Ariel - On Human Legs', VANILLA],
    ])('%s: covers %s, not %s', async (source, covered, notCovered) => {
        const { off } = await afterQuest(source);
        expect(off(covered)).toBe(1);
        expect(off(notCovered)).toBe(0);
    });

    it('is used up by the next such card, not by another kind', async () => {
        const { g, off } = await afterQuest('Belle - Inventive Engineer');
        await g.play(VANILLA);
        expect(off(ITEM)).toBe(1);
        await g.play(ITEM);
        expect(off(ITEM)).toBe(0);
    });

    it('expires at the end of the turn', async () => {
        const { g, off } = await afterQuest('Belle - Inventive Engineer');
        await g.pass();
        expect(off(ITEM)).toBe(0);
    });
});
