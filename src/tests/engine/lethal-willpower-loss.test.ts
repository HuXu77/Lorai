import { beforeEach, describe, expect, it } from 'vitest';
import { CardInstance, ZoneType } from '../../engine/models';
import { banishLethallyDamaged, whileResolving } from '../../engine/combat';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Damage became lethal because the willpower went down, and nothing checked it (roadmap 2.25). */

const BROOM = 'Magic Broom - Lively Sweeper'; // 2 ¤, 4 ⛉, no abilities
const PRIDE_ROCK = 'Pride Lands - Pride Rock'; // 7 ⛉, "Characters get +2 ⛉ while here."
const ELSEWHERE = 'Forbidden Mountain - Maleficent\'s Castle';
const RHINO = 'Rhino - Motivational Speaker'; // 7 ⛉, "Your other characters get +2 ⛉."
const BALOO = 'Baloo - von Bruinwald XIII'; // 3 ⛉, "When this character is banished, gain 2 lore."
const MARSHMALLOW = 'Marshmallow - Persistent Guardian'; // 5 ⛉, returns to hand if banished in a challenge

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });

const here = (location: CardInstance, name: string, damage: number, player = g.me) => {
    const card = g.board(name, player, { damage });
    card.locationId = location.instanceId;
    g.h.turnManager.recalculateEffects();
    return card;
};
const inPlay = (...cards: CardInstance[]) => cards.map(c => c.zone === ZoneType.Play);
const timesBanished = (card: CardInstance) => g.h.game.state.turnLog!.entries
    .filter(e => e.event === 'card_banished' && e.card?.instanceId === card.instanceId).length;

describe('leaving a location that gives willpower', () => {
    it.each([[3, true], [4, false], [5, false]])('with %i damage on 4 ⛉: stays in play %s', async (damage, stays) => {
        const rock = g.board(PRIDE_ROCK);
        const broom = here(rock, BROOM, damage);
        expect(broom.willpower).toBe(6);
        await g.move(broom, g.board(ELSEWHERE));
        expect(inPlay(broom)).toEqual([stays]);
        expect(g.me.discard.includes(broom)).toBe(!stays);
        expect(timesBanished(broom)).toBe(stays ? 0 : 1);
    });

    it('stays while it is still there', async () => {
        const broom = here(g.board(PRIDE_ROCK), BROOM, 5);
        await g.play(VANILLA);
        await g.pass();
        expect(inPlay(broom)).toEqual([true]);
    });

    it('banishes everyone the location kept alive when it is banished', async () => {
        const rock = g.board(PRIDE_ROCK);
        const [lethal, alsoLethal, fine] = [here(rock, BROOM, 5), here(rock, BALOO, 3), here(rock, BROOM, 3)];
        await g.play('Rise of the Titans', rock);
        expect(inPlay(rock, lethal, alsoLethal, fine)).toEqual([false, false, false, true]);
        expect(g.me.lore).toBe(2); // Baloo's own trigger, once
    });

    it('banishes them when the location falls to a challenge', async () => {
        const rock = g.board(PRIDE_ROCK, g.opp, { damage: 6 });
        const marshmallow = here(rock, MARSHMALLOW, 5, g.opp);
        await g.challenge(g.board(VANILLA), rock);
        expect(inPlay(rock, marshmallow)).toEqual([false, false]);
        expect(marshmallow.zone).toBe(ZoneType.Discard); // nobody challenged this one
    });
});

describe('another card that gives willpower leaves play', () => {
    it('banishes those it kept alive, and each banish triggers once', async () => {
        const rhino = g.board(RHINO, g.opp);
        const [baloo, broom, fine] = [g.board(BALOO, g.opp, { damage: 4 }), g.board(BROOM, g.opp, { damage: 4 }), g.board(BROOM, g.opp, { damage: 3 })];
        await g.play('Dragon Fire', rhino);
        expect(inPlay(rhino, baloo, broom, fine)).toEqual([false, false, false, true]);
        expect([rhino, baloo, broom].map(timesBanished)).toEqual([1, 1, 1]);
        expect(g.opp.lore).toBe(2);
    });

    it('goes on when a character banished this way was itself keeping one alive', async () => {
        const [first, second] = [g.board(RHINO, g.opp), g.board(RHINO, g.opp, { damage: 7 })];
        const broom = g.board(BROOM, g.opp, { damage: 5 });
        await g.play('Dragon Fire', first);
        expect(inPlay(first, second, broom)).toEqual([false, false, false]);
        expect(timesBanished(broom)).toBe(1);
    });

    it('spares the one the remaining bonus still covers', async () => {
        const [first, second] = [g.board(RHINO, g.opp), g.board(RHINO, g.opp, { damage: 6 })];
        const broom = g.board(BROOM, g.opp, { damage: 5 });
        await g.play('Dragon Fire', first);
        expect(inPlay(second, broom)).toEqual([true, true]);
    });

    it('is not a banish in a challenge for the bystanders of one', async () => {
        const rhino = g.board(RHINO, g.opp, { damage: 6, exerted: true });
        const bystander = g.board(MARSHMALLOW, g.opp, { damage: 5 });
        await g.challenge(g.board(VANILLA), rhino);
        expect(rhino.zone).toBe(ZoneType.Discard);
        expect(bystander.zone).toBe(ZoneType.Discard);
    });

    it('still is one for the character challenge damage banished', async () => {
        const marshmallow = g.board(MARSHMALLOW, g.opp, { damage: 4, exerted: true });
        await g.challenge(g.board(VANILLA), marshmallow);
        expect(marshmallow.zone).toBe(ZoneType.Hand);
    });

    it('works for an item', async () => {
        const krunchies = g.board('Kanine Krunchies', g.opp);
        const puppies = [2, 1].map(damage => g.board('Lucky - The 15th Puppy', g.opp, { damage }));
        const printed = puppies[0].baseWillpower!;
        expect(puppies[0].willpower).toBe(printed + 1);
        puppies[0].damage = printed;
        puppies[1].damage = printed - 1;
        await g.play('Break', krunchies);
        expect(inPlay(...puppies)).toEqual([false, true]);
    });
});

describe('a bonus with a duration, and reductions', () => {
    // No card prints a willpower change "this turn" yet, so the effect is added the way modify_stats does.
    const change = (card: CardInstance, value: number, duration: string) => g.h.turnManager.addActiveEffect({
        id: `test_${value}`, type: 'modify_willpower', targetCardId: card.instanceId, value, duration, sourcePlayerId: g.me.id,
    } as any);

    it('banishes when "this turn" ends, before the next turn begins', async () => {
        const [lethal, fine] = [g.board(BALOO, g.me, { damage: 3 }), g.board(BROOM, g.me, { damage: 3 })];
        change(lethal, 1, 'until_end_of_turn');
        change(fine, 1, 'until_end_of_turn');
        await g.play(VANILLA);
        expect(inPlay(lethal)).toEqual([true]);
        const turn = g.h.game.state.turnCount;
        let banishedOn = 0;
        const move = g.me.discard.push.bind(g.me.discard);
        g.me.discard.push = (...cards: any[]) => { if (cards.includes(lethal)) banishedOn = g.h.game.state.turnCount; return move(...cards); };
        await g.pass();
        expect(inPlay(lethal, fine)).toEqual([false, true]);
        expect(banishedOn).toBe(turn);
        expect(g.me.lore).toBe(2);
    });

    it('banishes when "until the start of your next turn" ends', async () => {
        const baloo = g.board(BALOO, g.me, { damage: 3 });
        change(baloo, 1, 'until_source_next_start');
        await g.pass();
        expect(inPlay(baloo)).toEqual([true]);
        await g.pass();
        expect(inPlay(baloo)).toEqual([false]);
        expect(g.me.lore).toBe(2);
    });

    it('banishes when the willpower is reduced to the damage', async () => {
        const [lethal, fine] = [g.board(BROOM, g.opp, { damage: 3 }), g.board(BROOM, g.opp, { damage: 2 })];
        await whileResolving(g.h.turnManager, async () => { change(lethal, -1, 'until_end_of_turn'); change(fine, -1, 'until_end_of_turn'); });
        expect(inPlay(lethal, fine)).toEqual([false, true]);
    });

    it('applies to locations', async () => {
        const [lethal, fine] = [g.board(PRIDE_ROCK, g.opp, { damage: 7 }), g.board(PRIDE_ROCK, g.opp, { damage: 6 })];
        change(lethal, 1, 'until_end_of_turn');
        change(fine, 1, 'until_end_of_turn');
        await g.play(VANILLA);
        expect(inPlay(lethal, fine)).toEqual([true, true]);
        await g.pass();
        expect(inPlay(lethal, fine)).toEqual([false, true]);
    });
});

it('is not checked halfway through an ability', async () => {
    const broom = g.board(BROOM, g.me, { damage: 5 });
    await whileResolving(g.h.turnManager, async () => {
        await whileResolving(g.h.turnManager, async () => g.h.turnManager.recalculateEffects());
        expect(inPlay(broom)).toEqual([true]);
        broom.damage = 3;
    });
    expect(inPlay(broom)).toEqual([true]);
    broom.damage = 4;
    await banishLethallyDamaged(g.h.turnManager);
    expect(inPlay(broom)).toEqual([false]);
});
