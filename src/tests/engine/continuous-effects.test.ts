import { beforeEach, describe, expect, it } from 'vitest';
import { CardInstance, ZoneType } from '../../engine/models';
import { hasAbilityKeyword } from '../../utils/ability-helpers';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Effects that last while a card is in play, and limits on playing a card. Every card is played. */

const PLAIN = 'Magic Broom - Lively Sweeper'; // 2 ¤, 4 ⛉, no abilities
const TOWER = 'Leaning Tower of Cheese-a';

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const stat = (card: CardInstance, name: 'strength' | 'willpower' | 'lore') => g.h.turnManager.abilitySystem.getModifiedStat(card, name);
const has = (card: CardInstance, keyword: string) => g.h.turnManager.abilitySystem.hasKeyword(card, keyword);
const played = (name: string, opts = {}) => g.play(name, undefined, opts).then(() => true, () => false);

it('Speaker Stack gives your characters with Singer +1 ¤ and +1 ⛉', async () => {
    const singer = g.board('Ariel - Spectacular Singer');
    const other = g.board(PLAIN);
    const theirs = g.board('Ariel - Spectacular Singer', g.opp);
    await g.play('Speaker Stack');
    const change = (card: CardInstance) => [stat(card, 'strength') - card.baseStrength!, stat(card, 'willpower') - card.baseWillpower!];
    expect([singer, other, theirs].map(change)).toEqual([[1, 1], [0, 0], [0, 0]]);
    expect([singer.strength, singer.willpower]).toEqual([singer.baseStrength! + 1, singer.baseWillpower! + 1]);

    g.board('Ancestral Guitar');
    await g.use(g.me.play.find((c: CardInstance) => c.name === 'Ancestral Guitar'), other);
    expect(change(other)).toEqual([1, 1]); // Singer it was given counts
});

it('Hyperia City Express gives your Hyperia City locations +2 ⛉, and no others', async () => {
    const hyperia = g.board('Khan Stadium - State of the Art');
    const other = g.board('Never Land - Mermaid Lagoon');
    const theirs = g.board('Khan Stadium - State of the Art', g.opp);
    await g.play('Hyperia City Express');
    expect([hyperia, other, theirs].map(card => card.willpower! - card.baseWillpower!)).toEqual([2, 0, 0]);
});

it('The Beanstalk - Onward and Upward: +1 ¤ and Evasive while there', async () => {
    const beanstalk = await g.play('The Beanstalk - Onward and Upward');
    const [there, elsewhere, challenger] = [g.board(PLAIN), g.board(PLAIN), g.board(PLAIN, g.opp)];
    await g.move(there, beanstalk);
    expect([there.strength, elsewhere.strength]).toEqual([3, 2]);
    expect([has(there, 'Evasive'), has(elsewhere, 'Evasive')]).toEqual([true, false]);
    there.ready = elsewhere.ready = false;
    await g.pass();
    expect([there, elsewhere].map(card => g.h.turnManager.canChallenge(challenger, card))).toEqual([false, true]);
});

describe(TOWER, () => {
    it('may draw a card, then discard one', async () => {
        const kept = g.hand(PLAIN);
        g.prefer.add(kept.instanceId);
        await g.play(TOWER);
        expect(kept.zone).toBe(ZoneType.Discard);
        expect(g.me.hand).toHaveLength(1);
    });

    it('gives your items Ward with exactly the fourth', async () => {
        const mine = g.board('Pawpsicle');
        const [character, theirs] = [g.board(PLAIN), g.board('Pawpsicle', g.opp)];
        for (let i = 0; i < 3; i++) g.board(TOWER);
        expect(hasAbilityKeyword(mine, 'ward')).toBe(false);
        await g.play(TOWER);
        expect([mine, character, theirs].map(card => hasAbilityKeyword(card, 'ward'))).toEqual([true, false, false]);

        await g.pass();
        const own = g.opp.play.find((c: CardInstance) => c.name === 'Pawpsicle');
        await g.play('Break'); // the first item it may choose
        expect([mine.zone, own.zone]).toEqual([ZoneType.Play, ZoneType.Discard]);
    });
});

it("Minnie Mouse - Busy Go-Getter has Resist +2 only during opponents' turns", async () => {
    const minnie = g.board('Minnie Mouse - Busy Go-Getter');
    const resist = () => g.h.turnManager.abilitySystem.getModifiedResist(minnie, g.me);
    expect(resist()).toBe(0);
    await g.pass();
    expect(resist()).toBe(2);
    await g.play('Smash', minnie); // 3 damage to 2 ⛉
    expect([minnie.damage, minnie.zone]).toEqual([1, ZoneType.Play]);
    await g.pass();
    expect(resist()).toBe(0);
});

describe('damage that Resist does not reduce', () => {
    it('Don Karnage - Debonair Pirate, on each opposing character', async () => {
        const resisting = g.board('Flash - Efficient Clerk', g.opp); // Resist +1
        const other = g.board(PLAIN, g.opp);
        const mine = g.board(PLAIN);
        await g.play('Don Karnage - Debonair Pirate');
        expect([resisting, other, mine].map(card => card.damage)).toEqual([1, 1, 0]);
    });
    it('Piercing Attack', async () => {
        const resisting = g.board('Flash - Efficient Clerk', g.opp);
        await g.play('Piercing Attack', resisting);
        expect(resisting.zone).toBe(ZoneType.Discard); // 2 ⛉
    });
});

it('Don Karnage - Debonair Pirate: opposing damaged characters get -1 ◊ while he is exerted', async () => {
    const [damaged, whole] = [g.board(PLAIN, g.opp, { damage: 1 }), g.board(PLAIN, g.opp)];
    const mine = g.board(PLAIN, g.me, { damage: 1 });
    const don = g.board('Don Karnage - Debonair Pirate');
    const lore = () => [damaged, whole, mine].map(card => stat(card, 'lore') - card.baseLore!);
    expect(lore()).toEqual([0, 0, 0]);
    await g.quest(don);
    expect(lore()).toEqual([-1, 0, 0]);
    expect(damaged.lore).toBe(damaged.baseLore! - 1); // what the screen and combat read
    await g.pass();
    await g.quest(damaged);
    expect(g.opp.lore).toBe(damaged.baseLore! - 1);
    await g.pass();
    expect(lore()).toEqual([0, 0, 0]);
});

it('Triton - Champion of Atlantica: an opposing character he weakens deals that much less in a challenge', async () => {
    const [weak, target] = [g.board(VANILLA), g.board('Maui - Hero to All', g.opp, { exerted: true })]; // 5 ¤ against 5 ⛉
    g.board('Triton - Champion of Atlantica', g.opp);
    g.board('Never Land - Mermaid Lagoon', g.opp);
    expect(weak.strength).toBe(4);
    await g.challenge(weak, target);
    expect([target.damage, target.zone]).toEqual([4, ZoneType.Play]);
});

it('Flash - Efficient Clerk: no character has or gains Rush', async () => {
    const theirs = g.board(PLAIN, g.opp, { exerted: true });
    const rushing = await g.play('Maui - Hero to All');
    expect(g.h.turnManager.canChallenge(rushing, theirs)).toBe(true);
    const flash = await g.play('Flash - Efficient Clerk');
    expect(has(rushing, 'Rush')).toBe(false);
    expect(g.h.turnManager.canChallenge(rushing, theirs)).toBe(false);
    await g.play('Dragon Fire', flash);
    expect(g.h.turnManager.canChallenge(rushing, theirs)).toBe(true);
});

describe('Ariel - Collector of Oddities', () => {
    it('draws only for an item whose name no other item of yours has', async () => {
        g.board('Ariel - Collector of Oddities');
        g.board('Pawpsicle', g.opp);
        const drawn = async (name: string) => {
            const before = g.me.deck.length;
            await g.play(name);
            return before - g.me.deck.length;
        };
        // Lantern has no ability that draws
        expect([await drawn('Lantern'), await drawn('Lantern'), await drawn('Speaker Stack')]).toEqual([1, 0, 1]);
    });
    it('gets +1 ◊ for each different name', () => {
        const ariel = g.board('Ariel - Collector of Oddities');
        expect(stat(ariel, 'lore')).toBe(1);
        for (const item of ['Lantern', 'Lantern', 'Pawpsicle']) g.board(item);
        g.board('Speaker Stack', g.opp);
        expect(stat(ariel, 'lore')).toBe(3);
    });
});

describe("can't be played unless …", () => {
    it('Clawhauser - Safety Officer: another character was played this turn', async () => {
        g.board(PLAIN);
        expect(await played('Clawhauser - Safety Officer')).toBe(false);
        await g.play('Pawpsicle');
        expect(await played('Clawhauser - Safety Officer')).toBe(false);
        await g.play(PLAIN);
        expect(await played('Clawhauser - Safety Officer')).toBe(true);
        await g.pass();
        await g.pass();
        expect(await played('Clawhauser - Safety Officer')).toBe(false);
    });
    it('Clawhauser: what an opponent played does not count', async () => {
        await g.play(PLAIN);
        await g.pass();
        expect(await played('Clawhauser - Safety Officer')).toBe(false);
    });
    it('Mirabel Madrigal - Family Gatherer: 5 characters', async () => {
        for (let i = 0; i < 4; i++) g.board(PLAIN);
        expect(await played('Mirabel Madrigal - Family Gatherer')).toBe(false);
        g.board(PLAIN);
        expect(await played('Mirabel Madrigal - Family Gatherer')).toBe(true);
    });
    it('Nathaniel Flint - Notorious Pirate: an opposing character took damage this turn', async () => {
        const theirs = g.board(PLAIN, g.opp);
        expect(await played('Nathaniel Flint - Notorious Pirate')).toBe(false);
        await g.play('Smash', theirs);
        expect(await played('Nathaniel Flint - Notorious Pirate')).toBe(true);
    });
});
