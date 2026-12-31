import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType, CardInstance } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/**
 * Three places decided whether a challenge is legal and disagreed: executeChallenge ignored "can't
 * be challenged this turn", canChallenge (the UI and the bots) refused every ready location.
 */

const PLAIN = 'Magic Broom - Lively Sweeper'; // 2 ¤, 4 ⛉, no abilities
const LOCATION = 'Pride Lands - Pride Rock'; // 7 ⛉
const BODYGUARD = 'Baloo - von Bruinwald XIII';

let g: Game;
beforeEach(async () => { g = await Game.start(); });

/** Do the UI's check, the bots' list and the real challenge give the same answer? Returns it. */
async function canChallenge(attacker: CardInstance, target: CardInstance): Promise<boolean> {
    const allowed = g.h.turnManager.canChallenge(attacker, target);
    const listed = g.h.turnManager.getValidActions(g.active.id).some((a: any) =>
        a.type === ActionType.Challenge && a.cardId === attacker.instanceId && a.targetId === target.instanceId);
    const did = await g.challenge(attacker, target).then(() => true, () => false);
    expect({ allowed, listed }).toEqual({ allowed: did, listed: did });
    return did;
}

describe('locations', () => {
    it.each([[true], [false]])('can be challenged, exerted: %s', async exerted => {
        const location = g.board(LOCATION, g.opp, { exerted });
        const attacker = g.board(PLAIN);
        expect(await canChallenge(attacker, location)).toBe(true);
        expect([location.damage, attacker.damage]).toEqual([attacker.strength, 0]);
    });

    it('are not protected by a Bodyguard, who protects "your characters"', async () => {
        g.board(BODYGUARD, g.opp, { exerted: true });
        expect(await canChallenge(g.board(PLAIN), g.board(LOCATION, g.opp))).toBe(true);
        expect(await canChallenge(g.board(PLAIN), g.board(PLAIN, g.opp, { exerted: true }))).toBe(false);
    });
});

describe('characters', () => {
    it.each([[true, true], [false, false]])('exerted: %s, can be challenged: %s', async (exerted, challenged) => {
        expect(await canChallenge(g.board(PLAIN), g.board(PLAIN, g.opp, { exerted }))).toBe(challenged);
    });

    it('cannot challenge while exerted, or on the turn they are played', async () => {
        const target = g.board(PLAIN, g.opp, { exerted: true });
        expect(await canChallenge(g.board(PLAIN, g.me, { exerted: true }), target)).toBe(false);
        expect(await canChallenge(await g.play(PLAIN), target)).toBe(false);
    });

    it('need not choose a Bodyguard they are not able to challenge', async () => {
        const evasive = g.board(BODYGUARD, g.opp, { exerted: true });
        const other = g.board(PLAIN, g.opp, { exerted: true });
        expect(await canChallenge(g.board(PLAIN), other)).toBe(false);
        evasive.baseKeywords = [...(evasive.baseKeywords ?? []), 'Evasive'];
        expect(await canChallenge(g.board(PLAIN), other)).toBe(true);
    });

    it.each([[PLAIN, false], [VANILLA, true], ['Cri-Kee - Good Luck Charm', true]])(
        '%s can challenge an Evasive character: %s', async (name, can) => { // plain, Evasive, Alert
            expect(await canChallenge(g.board(name), g.board(VANILLA, g.opp, { exerted: true }))).toBe(can);
        });

    it('an item is not a challenger', async () => {
        expect(await canChallenge(g.board('Dinglehopper'), g.board(LOCATION, g.opp))).toBe(false);
    });
});

describe('"can\'t be challenged until the start of your next turn" (Restoring Atlantis)', () => {
    it('is enforced, then ends', async () => {
        const mine = g.board(PLAIN, g.me, { exerted: true });
        const [first, second] = [g.board(PLAIN, g.opp), g.board(PLAIN, g.opp)];
        await g.play('Restoring Atlantis');
        await g.pass();
        expect(await canChallenge(first, mine)).toBe(false);
        expect(mine.damage).toBe(0);
        await g.pass();
        mine.ready = false;
        await g.pass();
        expect(await canChallenge(second, mine)).toBe(true);
    });

    it('covers your characters played afterwards, but not theirs', async () => {
        await g.play('Restoring Atlantis');
        const later = g.board(PLAIN, g.me, { exerted: true });
        const theirs = g.board(PLAIN, g.opp, { exerted: true });
        expect(await canChallenge(g.board(PLAIN), theirs)).toBe(true);
        await g.pass();
        expect(await canChallenge(g.board(PLAIN, g.opp), later)).toBe(false);
    });
});

describe('"chosen character can\'t challenge" for a while', () => {
    // during their next turn; the last two: until the start of your next turn
    const CARDS = ["John Silver - Ship's Cook", 'Putting It All Together', 'Dr. Hamsterviel - Infamous Scientist',
        'Cower Before Me!', 'Woody - Town Sheriff'];

    it.each(CARDS)('%s: the chosen one can\'t, another can, and it ends', async name => {
        const chosen = g.board(PLAIN, g.opp);
        const other = g.board(PLAIN, g.opp);
        const target = g.board(LOCATION);
        await g.play(name, chosen);
        await g.pass();
        expect(await canChallenge(chosen, target)).toBe(false);
        expect(await canChallenge(other, target)).toBe(true);
        if (name === 'Woody - Town Sheriff') await g.quest(chosen); // "… and must quest if able"
        await g.pass();
        await g.pass();
        expect(await canChallenge(chosen, target)).toBe(true);
    });
});

it('a bonus "until the start of your next turn" ends then', async () => {
    const chosen = g.board(PLAIN);
    g.h.turnManager.addActiveEffect({ // the way modify_stats adds it: without saying whose it is
        id: 'x', type: 'modify_strength', targetCardId: chosen.instanceId, value: 2,
        duration: 'until_start_of_next_turn', sourceCardId: g.board(VANILLA).instanceId,
    } as any);
    expect(chosen.strength).toBe(chosen.baseStrength! + 2);
    await g.pass();
    expect(chosen.strength).toBe(chosen.baseStrength! + 2);
    await g.pass();
    expect(chosen.strength).toBe(chosen.baseStrength!);
});

describe('"each turn, only one character can challenge" (Prince Charming)', () => {
    it('stops a second one, of either player, until the next turn', async () => {
        g.board('Prince Charming - Protector of the Realm');
        const [first, second] = [g.board(PLAIN, g.me), g.board(PLAIN, g.me)];
        const target = g.board('Li Shang - Imperial Captain', g.opp, { exerted: true });
        await g.challenge(first, target);
        expect(await canChallenge(second, target)).toBe(false);
        await g.pass(); await g.pass();
        target.ready = false;
        expect(await canChallenge(second, target)).toBe(true);
    });
});
