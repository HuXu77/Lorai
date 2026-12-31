import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';
import { hasAbilityKeyword } from '../../utils/ability-helpers';
import { Game } from './conditions/turn-history-game';

/**
 * "… gains Evasive until the start of your next turn" was granted as a keyword of that whole name,
 * which no rule looks for, and "loses Reckless" was a grant of "loses Reckless".
 */

const PLAIN = 'Magic Broom - Lively Sweeper'; // 2 ¤, 4 ⛉, no abilities

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const mayChallenge = (attacker: CardInstance, target: CardInstance) => g.h.turnManager.canChallenge(attacker, target);
const canQuest = (card: CardInstance) => g.quest(card).then(() => true, () => false);
const opponentMayChoose = (card: CardInstance) => !hasAbilityKeyword(card, 'ward');

/** An opposing character that could challenge, seen from the opponent's turn. */
async function opponentsTurn() {
    await g.pass();
    return g.board(PLAIN, g.opp);
}

describe('keywords that last until the start of your next turn', () => {
    it.each([
        ['You Can Fly!'], ['Twitterpated'], ['Dodge!'], ['Stand Out'], ['Like a Bird in the Sky'],
    ])('%s gives Evasive through the opponent\'s turn, and no longer', async name => {
        const chosen = g.board(PLAIN, g.me, { exerted: true });
        const other = g.board(PLAIN, g.me, { exerted: true });
        await g.play(name, chosen);
        const attacker = await opponentsTurn();
        expect([mayChallenge(attacker, chosen), mayChallenge(attacker, other)]).toEqual([false, true]);
        await g.pass();
        chosen.ready = false;
        expect(mayChallenge(attacker, chosen)).toBe(true);
    });

    it('Dodge! gives both keywords to one character, chosen once', async () => {
        const chosen = g.board(PLAIN);
        const other = g.board(PLAIN);
        await g.play('Dodge!', chosen);
        expect([chosen, other].map(c => [hasAbilityKeyword(c, 'ward'), hasAbilityKeyword(c, 'evasive')]))
            .toEqual([[true, true], [false, false]]);
    });

    it('Stand Out: the +3 ¤ lasts as long as the Evasive', async () => {
        const chosen = g.board(PLAIN);
        await g.play('Stand Out', chosen);
        await g.pass();
        expect(chosen.strength).toBe(5);
        await g.pass();
        expect(chosen.strength).toBe(2);
    });

    it('Belle - Of the Ball gives your other characters Ward', async () => {
        const mine = g.board(PLAIN);
        const theirs = g.board(PLAIN, g.opp);
        await g.play('Belle - Of the Ball');
        await g.pass();
        expect([opponentMayChoose(mine), opponentMayChoose(theirs)]).toEqual([false, true]);
        await g.pass();
        expect(opponentMayChoose(mine)).toBe(true);
    });

    it('Four Dozen Eggs gives your characters Resist +2', async () => {
        const mine = g.board(PLAIN, g.me, { exerted: true });
        await g.play('Four Dozen Eggs');
        const attacker = await opponentsTurn();
        await g.challenge(attacker, mine);
        expect(mine.damage).toBe(0);
        await g.pass();
        expect(g.h.turnManager.abilitySystem.getModifiedResist(mine, g.me)).toBe(0);
    });
});

describe('granted Bodyguard', () => {
    it.each([['Training Dummy'], ['Fortisphere']])('%s: the opponent must challenge that character', async name => {
        const guard = g.board(PLAIN, g.me, { exerted: true });
        const other = g.board(PLAIN, g.me, { exerted: true });
        const item = g.board(name);
        g.prefer.add(guard.instanceId);
        await g.use(item, guard);
        const attacker = await opponentsTurn();
        await expect(g.challenge(attacker, other)).rejects.toThrow();
        await g.challenge(attacker, guard);
        expect(guard.damage).toBe(2);

        await g.pass();
        guard.ready = other.ready = false;
        attacker.ready = true;
        expect(mayChallenge(attacker, other)).toBe(true);
    });

    it('So Much to Give grants it too', async () => {
        const guard = g.board(PLAIN, g.me, { exerted: true });
        const other = g.board(PLAIN, g.me, { exerted: true });
        await g.play('So Much to Give', guard);
        const attacker = await opponentsTurn();
        expect([mayChallenge(attacker, other), mayChallenge(attacker, guard)]).toEqual([false, true]);
    });
});

describe('lost keywords', () => {
    it('Maui - Soaring Demigod can quest once HeiHei has, for that turn', async () => {
        const maui = g.board('Maui - Soaring Demigod');
        const heihei = g.board('HeiHei - Boat Snack');
        g.board(PLAIN, g.opp, { exerted: true }); // someone Reckless would have to challenge
        const offersQuest = () => g.h.turnManager.getValidActions(g.me.id)
            .some((a: any) => a.type === ActionType.Quest && a.cardId === maui.instanceId);
        const before = maui.lore!;
        expect([await canQuest(maui), offersQuest(), hasAbilityKeyword(maui, 'reckless')]).toEqual([false, false, true]);

        await g.quest(heihei);
        expect([maui.lore, offersQuest(), hasAbilityKeyword(maui, 'reckless')]).toEqual([before + 1, true, false]);
        const lore = g.me.lore;
        await g.quest(maui);
        expect(g.me.lore - lore).toBe(before + 1);

        await g.pass();
        await g.pass();
        expect([maui.lore, await canQuest(maui)]).toEqual([before, false]);
    });

    it('Captain Hook - Master Swordsman: no Peter Pan has or gains Evasive', async () => {
        const pan = g.board('Peter Pan - Never Landing', g.opp, { exerted: true }); // Evasive
        const attacker = g.board(PLAIN);
        expect(mayChallenge(attacker, pan)).toBe(false);
        const hook = g.board('Captain Hook - Master Swordsman');
        expect(mayChallenge(attacker, pan)).toBe(true);
        await g.play('You Can Fly!', pan);
        expect(mayChallenge(attacker, pan)).toBe(true);
        expect(mayChallenge(attacker, g.board('Flounder - Voice of Reason', g.opp, { exerted: true }))).toBe(true);

        g.me.moveCard(hook, ZoneType.Discard);
        g.h.turnManager.recalculateEffects();
        expect(mayChallenge(attacker, pan)).toBe(false);
    });

    it('Angela - Night Warrior: your Gargoyles ready with 3 or more cards in hand', async () => {
        const mine = g.board('Hudson - Determined Reader', g.me, { exerted: true });
        const theirs = g.board('Hudson - Determined Reader', g.opp, { exerted: true });
        for (const p of [g.me, g.opp]) for (let i = 0; i < 4; i++) g.hand(PLAIN, p);
        await g.pass();
        await g.pass();
        expect([mine.ready, theirs.ready]).toEqual([false, false]);
        g.board('Angela - Night Warrior');
        await g.pass();
        await g.pass();
        expect([mine.ready, theirs.ready]).toEqual([true, false]);
    });
});

describe('Reckless during their next turn', () => {
    it.each([['The Beast is Mine!'], ['Night Howler Rage']])('%s: they cannot quest until that turn is over', async name => {
        const chosen = g.board(PLAIN, g.opp);
        await g.play(name, chosen);
        await g.pass();
        expect(await canQuest(chosen)).toBe(false);
        await g.pass();
        await g.pass();
        expect(await canQuest(chosen)).toBe(true);
    });
});

describe('several changes in one sentence', () => {
    it('Attack of the Vine!: Floodborn gain Resist +2 and can challenge ready characters, this turn', async () => {
        const floodborn = g.board('Mickey Mouse - Artful Rogue');
        const other = g.board(PLAIN);
        const ready = g.board(PLAIN, g.opp);
        const resist = (c: CardInstance) => g.h.turnManager.abilitySystem.getModifiedResist(c, g.me);
        await g.play('Attack of the Vine!');
        expect([mayChallenge(floodborn, ready), mayChallenge(other, ready), resist(floodborn), resist(other)])
            .toEqual([true, false, 2, 0]);
        await g.pass();
        await g.pass();
        expect([mayChallenge(floodborn, ready), resist(floodborn)]).toEqual([false, 0]);
    });

    it('Fairy Godmother - Mystic Armorer: Challenger +3, and back to hand when banished in a challenge', async () => {
        const attacker = g.board(PLAIN);
        const target = g.board('Goofy - Knight for a Day', g.opp, { exerted: true }); // 10 ¤, 10 ⛉
        await g.quest(g.board('Fairy Godmother - Mystic Armorer'));
        await g.challenge(attacker, target);
        expect([target.damage, attacker.zone]).toEqual([5, ZoneType.Hand]);
    });

    it('Break Free: the damaged character gains Rush and +1 ¤', async () => {
        const chosen = await g.play(PLAIN);
        const target = g.board(PLAIN, g.opp, { exerted: true });
        await g.play('Break Free', chosen);
        expect([chosen.damage, chosen.strength, mayChallenge(chosen, target)]).toEqual([1, 3, true]);
    });

    it('Judy Hopps - Lead Detective: Detectives have Alert and Resist +2 in your turn only', async () => {
        const judy = g.board('Judy Hopps - Lead Detective');
        const evasive = g.board('Peter Pan - Never Landing', g.opp, { exerted: true });
        const resist = () => g.h.turnManager.abilitySystem.getModifiedResist(judy, g.me);
        expect([mayChallenge(judy, evasive), resist()]).toEqual([true, 2]);
        await g.pass();
        expect(resist()).toBe(0);
    });

    it('Noi - Orphaned Thief has Resist +1 and Ward while you have an item', () => {
        const noi = g.board('Noi - Orphaned Thief');
        const state = () => [opponentMayChoose(noi), g.h.turnManager.abilitySystem.getModifiedResist(noi, g.me)];
        expect(state()).toEqual([true, 0]);
        g.board('Dinglehopper');
        expect(state()).toEqual([false, 1]);
    });

    it('Daisy Duck - Sapphire Champion: your OTHER SAPPHIRE characters', () => {
        const daisy = g.board('Daisy Duck - Sapphire Champion');
        const sapphire = g.board('Mickey Mouse - Detective');
        const amber = g.board(PLAIN);
        amber.color = 'Amber';
        g.h.turnManager.recalculateEffects();
        expect([daisy, sapphire, amber].map(c => g.h.turnManager.abilitySystem.getModifiedResist(c, g.me))).toEqual([0, 1, 0]);
    });
});
