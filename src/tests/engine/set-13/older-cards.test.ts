import { beforeEach, describe, expect, it } from 'vitest';
import { Game } from '../conditions/turn-history-game';
import * as t from './helpers';

/** Cards of older sets that share a wording with set 13 and were wrong in the same way. */
const { BIG, ITEM, PLACE, PLAIN, WEAK, Discard, Play, decline, offered, pick, stat, zones } = t;

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });

describe('Support that a character gains', () => {
    const quests = async (quester: any) => {
        const helped = g.board(WEAK); // 1 ¤
        pick(g, helped);
        await g.quest(quester);
        return stat(g, helped, 'strength') - 1;
    };

    it.each(['Work Together', 'Promising Lead', "Boss's Orders"])('from %s', async name => {
        const [quester, other] = [g.board(PLAIN), g.board(PLAIN)];
        await g.play(name, quester);
        expect(await quests(other)).toBe(0);
        expect(await quests(quester)).toBe(3);
    });

    it('from Alice - Growing Girl: the others, not she', async () => {
        const [alice, other] = [g.board('Alice - Growing Girl'), g.board(PLAIN)];
        expect(await quests(alice)).toBe(0);
        expect(await quests(other)).toBe(3);
    });

    it('is asked for once by a character that has it twice', async () => {
        const lilo = g.board('Lilo - Patient Weaver'); // Support
        await g.play('Work Together', lilo);
        g.asked = [];
        await quests(lilo);
        expect(g.asked.filter(choice => choice.source?.abilityName === 'Support')).toHaveLength(1);
    });
});

describe('"you may banish", declined', () => {
    it.each([
        ['Maleficent - Monstrous Dragon', BIG], ['Launchpad - Exceptional Pilot', PLACE], ['Beast - Hardheaded', ITEM],
    ])('%s', async (name, victim) => {
        const target = g.board(victim, g.opp);
        decline(g);
        const card = await g.play(name); // Maleficent could be chosen too
        expect(zones(card, target)).toEqual([Play, Play]);
        pick(g, target);
        await g.play(name);
        expect(target.zone).toBe(Discard);
    });

    it.each([['Moana - Chosen by the Ocean', 'Te Kā - The Burning One'], ['Scar - Betrayer', 'Mufasa - Betrayed Leader']])(
        '%s: only the character it names', async (name, victim) => {
            const [named, other] = [g.board(victim, g.opp), g.board(PLAIN, g.opp)];
            pick(g, other, named);
            await g.play(name);
            expect(offered(g.asked[0])).toEqual([named.instanceId]);
            expect(zones(named, other)).toEqual([Discard, Play]);
        });
});

it('Simba - Rightful Heir: no lore for a location banished in a challenge', async () => {
    const [first, second] = [g.board('Simba - Rightful Heir'), g.board('Simba - Rightful Heir')];
    const place = g.board(PLACE, g.opp, { damage: 3 });
    await g.challenge(first, place);
    expect([place.zone, g.me.lore]).toEqual([Discard, 0]);
    await g.challenge(second, g.board(WEAK, g.opp, { exerted: true }));
    expect(g.me.lore).toBe(1);
});
