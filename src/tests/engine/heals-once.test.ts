import * as fs from 'fs';
import * as path from 'path';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseToAbilityDefinition } from '../../engine/ability-parser';
import { Game, VANILLA } from './conditions/turn-history-game';

/** The activated-ability fallback parsed "Remove up to N damage from …" twice, so these healed 2N. */
describe('activated heals happen once', () => {
    let g: Game;
    beforeEach(async () => { g = await Game.start(); });

    it.each([
        ['Baymax - Personal Healthcare Companion', 1],
        ['Cinderella - Gentle and Kind', 3],
    ])('%s heals the chosen character by %i', async (name, amount) => {
        const hurt = g.board('Cinderella - Gentle and Kind', g.me, { damage: 4 });
        const other = g.board('Cinderella - Gentle and Kind', g.me, { damage: 4 });
        g.prefer.add(hurt.instanceId);
        await g.use(g.board(name));
        expect([hurt.damage, other.damage]).toEqual([4 - amount, 4]);
    });

    it.each([
        ['Jumbo Pop', 2], ['Cleansing Rainwater', 2], ['Amber Chromicon', 1],
    ])('%s heals each of your characters by %i, and nobody else', async (name, amount) => {
        const mine = [g.board(VANILLA, g.me, { damage: 4 }), g.board(VANILLA, g.me, { damage: 4 })];
        const theirs = g.board(VANILLA, g.opp, { damage: 4 });
        const hand = g.me.hand.length;
        await g.use(g.board(name));
        expect(mine.map(c => c.damage)).toEqual([4 - amount, 4 - amount]);
        expect(theirs.damage).toBe(4);
        expect(g.me.hand.length - hand).toBe(name === 'Jumbo Pop' ? 1 : 0);
    });

    it('triggers "whenever you remove damage" once per character healed', async () => {
        g.board('Grand Pabbie - Oldest and Wisest');
        g.board(VANILLA, g.me, { damage: 4 });
        await g.use(g.board('Amber Chromicon'));
        expect(g.me.lore).toBe(2);
    });

    it('no ability has more heals than its text has', () => {
        const { cards } = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'allCards.json'), 'utf-8'));
        const doubled = new Set<string>();
        for (const card of cards) {
            for (const ability of parseToAbilityDefinition({ ...card }) as any[]) {
                const heals = JSON.stringify(ability.effects ?? []).match(/"type":"(heal|remove_damage|remove_all_damage|heal_and_draw)"/g) ?? [];
                const printed = (ability.rawText ?? '').match(/remove (?:up to )?(?:\d+|all) damage/gi) ?? [];
                if (heals.length > 1 && heals.length > printed.length) doubled.add(card.fullName);
            }
        }
        expect([...doubled]).toEqual([]);
    });
});
