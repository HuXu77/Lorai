import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';
import * as t from './helpers';

/** The items of set 13, used. */
const { BIG, ITEM, PLAIN, WEAK, Discard, Inkwell, Play, decline, deckTop, offered, pick, stat, zones } = t;

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; });

const exertedInk = () => g.me.inkwell.filter((card: any) => !card.ready).length;

describe('Broken Pod', () => {
    it.each(['me', 'opp'] as const)('puts a card from the discard of %s on the bottom of their deck', async who => {
        const [card, other] = [g.add(g[who], PLAIN, Discard), g.add(g[who === 'me' ? 'opp' : 'me'], ITEM, Discard)];
        g.answer = choice => offered(choice).includes(card.instanceId) ? [card.instanceId] : [g[who].id];
        const pod = g.board('Broken Pod');
        await g.use(pod);
        expect(g[who].deck[0]).toBe(card);
        expect([other.zone, pod.ready, exertedInk()]).toEqual([Discard, false, 1]);
    });
});

describe('Laugh Canister', () => {
    it.each([[true, 1], [false, 0]])('the opponent may do the same: %s', async (yes, theirs) => {
        const [mine] = deckTop(g, g.me, WEAK), [top] = deckTop(g, g.opp, WEAK);
        const ink = [g.me.inkwell.length, g.opp.inkwell.length];
        if (yes) pick(g); else decline(g);
        const canister = g.board('Laugh Canister');
        await g.use(canister);
        expect([mine.zone, mine.ready, canister.ready]).toEqual([Inkwell, false, false]);
        expect([g.me.inkwell.length - ink[0], g.opp.inkwell.length - ink[1]]).toEqual([1, theirs]);
        if (yes) expect([top.zone, top.ready]).toEqual([Inkwell, false]);
        expect(g.asked.map(choice => [choice.playerId, choice.prompt])).toEqual(
            [[g.opp.id, 'COPYCAT: Put the top card of your deck into your inkwell facedown and exerted?']]);
    });
});

describe('Translation Collar', () => {
    it('+1 ◊ and Support this turn', async () => {
        const [quester, helped] = [g.board(PLAIN), g.board(WEAK)];
        await g.use(g.board('Translation Collar'), quester);
        expect([stat(g, quester, 'lore'), exertedInk()]).toEqual([3, 1]);
        pick(g, helped);
        await g.quest(quester);
        expect([g.me.lore, stat(g, helped, 'strength')]).toEqual([3, 1 + 3]);
        await g.pass();
        expect([stat(g, quester, 'lore'), t.keywords(g, quester)]).toEqual([2, []]);
    });
});

describe('The Weedwhacker', () => {
    it('Challenger +2 this turn', async () => {
        const [attacker, target] = [g.board(PLAIN), g.board(BIG, g.opp, { exerted: true })];
        await g.use(g.board('The Weedwhacker'), attacker);
        expect(stat(g, attacker, 'strength')).toBe(3);
        await g.challenge(attacker, target);
        expect([target.damage, exertedInk()]).toEqual([5, 1]);
        await g.pass();
        expect(t.keywords(g, attacker)).toEqual([]);
    });

    it('2 ⬡ and itself to banish a Vineling', async () => {
        const [vineling, plain] = [g.board('Pete - Created by the Vine', g.opp), g.board(PLAIN, g.opp)];
        const whacker = g.board('The Weedwhacker', g.me, { exerted: true });
        pick(g, plain, vineling);
        await g.h.turnManager.resolveAction({ type: ActionType.UseAbility, playerId: g.me.id, cardId: whacker.instanceId, abilityIndex: 1 } as any);
        expect([...zones(whacker, vineling, plain), exertedInk()]).toEqual([Discard, Discard, Play, 2]);
        expect(offered(g.asked[0])).toEqual([vineling.instanceId]);
    });
});

it('Bunch of Balloons: 3 ⬡ to return it to your hand', async () => {
    const balloons = g.board('Bunch of Balloons');
    await g.use(balloons);
    expect([balloons.zone, exertedInk()]).toEqual([t.Hand, 3]);
});

it('Potato enters play exerted', async () => {
    expect((await g.play('Potato')).ready).toBe(false);
    expect((await g.play(ITEM)).ready).toBe(true);
});
