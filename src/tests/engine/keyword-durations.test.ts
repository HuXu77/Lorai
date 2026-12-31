import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType, CardInstance } from '../../engine/models';
import { Game } from './conditions/turn-history-game';

/** When a granted keyword or a restriction starts and ends, on the cards that got it wrong. */

const PLAIN = 'Magic Broom - Lively Sweeper'; // 2 ¤, 4 ⛉, no abilities
const LOCATION = 'Pride Lands - Pride Rock';

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const mayChallenge = (attacker: CardInstance, target: CardInstance) => g.h.turnManager.canChallenge(attacker, target);
const keywords = (card: CardInstance) =>
    g.h.turnManager.abilitySystem.getModifiedKeywords(card, g.me).filter((k: string) => /resist|challenger|reckless/i.test(k));
const resist = (card: CardInstance) => g.h.turnManager.abilitySystem.getModifiedResist(card, g.me);
const ink = async () => {
    const card = g.hand(PLAIN);
    await g.h.turnManager.resolveAction({ type: ActionType.InkCard, playerId: g.active.id, cardId: card.instanceId } as any);
};

it('Raya has Resist only once a card is inked, until the start of your next turn', async () => {
    const raya = g.board('Raya - Guidance Seeker');
    expect([keywords(raya), resist(raya)]).toEqual([[], 0]);
    await ink();
    expect([keywords(raya), resist(raya)]).toEqual([['Resist +1'], 1]);
    await g.pass();
    expect(resist(raya)).toBe(1);
    await g.pass();
    expect([keywords(raya), resist(raya)]).toEqual([[], 0]);
});

it('Royal Guard has no Challenger before anything has happened', () => {
    expect(keywords(g.board('Royal Guard - Octopus Soldier'))).toEqual([]);
});

describe('"can\'t be challenged until the start of your next turn"', () => {
    it.each([
        ['Safe and Sound', PLAIN], ['Mother Will Protect You', PLAIN], ['Winterspell', LOCATION],
    ])('%s', async (name, chosenName) => {
        const chosen = g.board(chosenName, g.me, { exerted: true });
        const other = g.board(chosenName, g.me, { exerted: true });
        await g.play(name, chosen);
        const attacker = g.board(PLAIN, g.opp);
        await g.pass();
        expect([mayChallenge(attacker, chosen), mayChallenge(attacker, other)]).toEqual([false, true]);
        await g.pass();
        chosen.ready = false;
        expect(mayChallenge(attacker, chosen)).toBe(true);
    });
});

it('This Growing Pressure: the character can\'t challenge during its next turn, and can after', async () => {
    const chosen = g.board(PLAIN, g.opp);
    const other = g.board(PLAIN, g.opp);
    const target = g.board(PLAIN, g.me, { exerted: true });
    await g.play('This Growing Pressure', chosen);
    await g.pass();
    expect([mayChallenge(chosen, target), mayChallenge(other, target)]).toEqual([false, true]);
    await g.quest(chosen); // it must
    await g.pass();
    await g.pass();
    target.ready = false;
    expect(mayChallenge(chosen, target)).toBe(true);
});

it('Reckless during their next turn lasts through your own next turn on your own character', async () => {
    const iago = g.board('Iago - Loud-Mouthed Parrot');
    const mine = g.board(PLAIN);
    await g.use(iago, mine);
    await g.pass();
    await g.pass();
    expect(keywords(mine)).toEqual(['Reckless']);
    await g.pass();
    expect(keywords(mine)).toEqual([]);
});

it('Reckless during their next turn ends with the opponent\'s turn on theirs', async () => {
    const theirs = g.board(PLAIN, g.opp);
    const iago = g.board('Iago - Loud-Mouthed Parrot');
    await g.use(iago, theirs);
    await g.pass();
    expect(keywords(theirs)).toEqual(['Reckless']);
    await g.challenge(theirs, iago); // it must
    await g.pass();
    expect(keywords(theirs)).toEqual([]);
});

it('Vault Door: your locations, and characters at them, have Resist +1', async () => {
    g.board('Vault Door');
    const location = g.board(LOCATION);
    const [there, away] = [g.board(PLAIN), g.board(PLAIN)];
    await g.move(there, location);
    expect([location, there, away, g.board(LOCATION, g.opp)].map(resist)).toEqual([1, 1, 0, 0]);
});

it('Last-Ditch Effort gives your character Challenger +2 this turn', async () => {
    const mine = g.board(PLAIN);
    const theirs = g.board(PLAIN, g.opp);
    g.prefer = new Set([mine.instanceId, theirs.instanceId]);
    await g.play('Last-Ditch Effort');
    expect([theirs.ready, keywords(mine)]).toEqual([false, ['Challenger +2']]);
    await g.pass();
    expect(keywords(mine)).toEqual([]);
});
