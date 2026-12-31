import * as fs from 'fs';
import * as path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import { ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/**
 * "This character enters play exerted." did nothing unless it carried a condition. The list of cards
 * is read from the printed text, so a new card with the wording is covered as soon as it is imported.
 */
const cards: any[] = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'allCards.json'), 'utf-8')).cards;
const textOf = (c: any) => (c.fullText ?? '').replace(/\s+/g, ' ');
const namesWhere = (pattern: RegExp) => [...new Set<string>(cards.filter(c => pattern.test(textOf(c))).map(c => c.fullName))];

const always = namesWhere(/This (?:character|item) enters play exerted(?! unless)/);

describe('"enters play exerted"', () => {
    let g: Game;
    beforeAll(() => expect(always.length).toBeGreaterThanOrEqual(21));

    it.each(always)('%s enters exerted', async name => {
        g = await Game.start();
        g.board(VANILLA, g.opp);
        expect((await g.play(name)).ready).toBe(false);
    });

    it('a card without the wording enters ready', async () => {
        g = await Game.start();
        expect((await g.play(VANILLA)).ready).toBe(true);
        expect((await g.play('Dinglehopper')).ready).toBe(true);
    });

    it.each(namesWhere(/This character may enter play exerted\. (?!An opposing)/))('%s only "may", so is not forced to', async name => {
        g = await Game.start();
        g.answer = () => ['no'];
        expect((await g.play(name)).ready).toBe(true);
    });

    it('Figaro does not exert himself, nor his own player\'s items', async () => {
        g = await Game.start();
        expect((await g.play('Figaro - Tuxedo Cat')).ready).toBe(true);
        expect((await g.play('Dinglehopper')).ready).toBe(true);
    });

    it('Dale enters exerted without Chip, ready with him', async () => {
        g = await Game.start();
        expect((await g.play('Dale - Friend in Need')).ready).toBe(false);
        g.board('Chip - Friend Indeed');
        expect((await g.play('Dale - Friend in Need')).ready).toBe(true);
    });

    it('is not a choice for a character that also has Bodyguard', async () => {
        g = await Game.start();
        const asked: string[] = [];
        g.h.turnManager.registerChoiceHandler(g.me.id, async (choice: any) => {
            asked.push(choice.prompt);
            return { requestId: choice.id, playerId: choice.playerId, selectedIds: ['no'], timestamp: 0 } as any;
        });
        expect((await g.play('Flotsam - Wicked Defender')).ready).toBe(false);
        expect(asked).toEqual([]);
        expect((await g.play('Simba - Protective Cub')).ready).toBe(true);
        expect(asked).toHaveLength(1);
    });

    it('applies to a card played for free by an effect', async () => {
        g = await Game.start();
        const exerted = g.hand('Flash - Records Specialist');
        g.prefer.add(exerted.instanceId);
        await g.play('Just in Time');
        expect(exerted.zone).toBe(ZoneType.Play);
        expect(exerted.ready).toBe(false);

        const ready = g.hand('Baloo - Fun-Loving Bear');
        g.prefer.add(ready.instanceId);
        await g.play('Just in Time');
        expect(ready.zone).toBe(ZoneType.Play);
        expect(ready.ready).toBe(true);
    });
});
