import { beforeEach, describe, expect, it } from 'vitest';
import { getInkDrops, inkDrops, removeInkDrops } from '../../engine/effects/ink-drops';
import { payableInk, payInk, waysToPay } from '../../engine/game-actions/pay-ink';
import { GameStateManager } from '../../engine/state';
import { GameEvent } from '../../engine/abilities/events';
import { turnEntries } from '../../engine/conditions/turn-log';
import { HeuristicBot } from '../../ai/heuristic-bot';
import { SimpleBot } from '../../controllers/SimpleBot';
import { Game, VANILLA } from './conditions/turn-history-game';

const VINE = 'Source of the Vine'; // "⟳, 2 ⬡ — Gain 1 lore.", "… you gain 1 lore unless their player pays 1 ⬡."
const RC = 'RC - Remote-Controlled Car'; // "This character can't quest or challenge unless you pay 1 ⬡."
const MERRYWEATHER = 'Merryweather - Good Fairy'; // "When you play this character, you may pay 1 ⬡ to give chosen character +2 ¤ this turn."

let g: Game;
beforeEach(async () => { g = await Game.start(); });

/** What the player can pay with. */
async function has(ready: number, drops: number, player = g.me) {
    player.inkwell.forEach((card: any, i: number) => { card.ready = i < ready; });
    await getInkDrops(g.h.turnManager, player, drops);
}
const left = (player = g.me) => [player.inkwell.filter((card: any) => card.ready).length, inkDrops(player)];
const howToPay = () => g.asked.filter(choice => /How do you want to pay/.test(choice.prompt));
const pay = (id: string) => { g.answer = choice => /How do you want to pay/.test(choice.prompt) ? [id] : undefined; };

describe('the pool', () => {
    it('logs, records in the turn log, and announces what a player gets and removes', async () => {
        const { turnManager } = g.h;
        const seen: any[] = [];
        const emit = turnManager.abilitySystem.emitEvent.bind(turnManager.abilitySystem);
        turnManager.abilitySystem.emitEvent = (event: GameEvent, context: any) => {
            seen.push([event, context.player.id, context.amount]);
            return emit(event, context);
        };
        expect(g.me.inkDrops).toBeUndefined();
        await getInkDrops(turnManager, g.me, 3);
        expect(await removeInkDrops(turnManager, g.me, 2)).toBe(true);
        expect(await removeInkDrops(turnManager, g.me, 2)).toBe(false);
        expect(inkDrops(g.me)).toBe(1);
        expect(inkDrops(g.opp)).toBe(0);

        const expected = [[GameEvent.INK_DROPS_GOT, g.me.id, 3], [GameEvent.INK_DROPS_REMOVED, g.me.id, 2]];
        expect(seen).toEqual(expected);
        expect(turnEntries(turnManager).filter(e => /^ink_drops/.test(e.event)).map(e => [e.event, e.playerId, e.amount])).toEqual(expected);
    });

    it('is kept from turn to turn, and in copies and saves of the game', async () => {
        await has(0, 2);
        await g.pass();
        await g.pass();
        expect(inkDrops(g.me)).toBe(2);
        const copy = (g.h.game as GameStateManager).clone();
        expect(inkDrops(copy.getPlayer(g.me.id))).toBe(2);
        await removeInkDrops(g.h.turnManager, g.me, 1);
        expect(inkDrops(copy.getPlayer(g.me.id))).toBe(2);
    });
});

describe('waysToPay', () => {
    it.each([
        // ready ink, drops, amount, ways
        [3, 0, 2, [0]],
        [3, 5, 2, [0, 1, 2]],
        [1, 5, 2, [1, 2]],
        [0, 2, 2, [2]],
        [1, 1, 2, [1]],
        [1, 0, 2, []],
        [1, 1, 3, []],
        [2, 2, 0, [0]],
    ])('%i ink and %i drops, to pay %i: %j', async (ink, drops, amount, ways) => {
        await has(ink, drops);
        expect(waysToPay(g.me, amount)).toEqual(ways);
        expect(payableInk(g.me)).toBe(ink + drops);
    });
});

describe('paying for an activated ability', () => {
    it('without drops nothing is asked', async () => {
        await has(3, 0);
        await g.use(g.board(VINE));
        expect(g.asked).toEqual([]);
        expect(left()).toEqual([1, 0]);
        expect(g.me.lore).toBe(1);
    });

    it.each([['drops_0', [1, 3]], ['drops_1', [2, 2]], ['drops_2', [3, 1]]])('the player decides: %s', async (id, after) => {
        await has(3, 3);
        pay(id);
        const vine = g.board(VINE);
        await g.use(vine);
        const [question] = howToPay();
        expect(question).toMatchObject({ playerId: g.me.id, prompt: 'How do you want to pay 2 ⬡?', source: { card: vine } });
        expect(question.options.map((o: any) => o.display)).toEqual(['2 ink', '1 ink and 1 ink drop', '2 ink drops']);
        expect(left()).toEqual(after);
        expect(g.me.lore).toBe(1);
    });

    it.each([[1, 1], [0, 2]])('is not asked when everything is needed: %i ink, %i drops', async (ink, drops) => {
        await has(ink, drops);
        await g.use(g.board(VINE));
        expect(g.asked).toEqual([]);
        expect(left()).toEqual([0, 0]);
        expect(g.me.lore).toBe(1);
    });

    it('is refused with too little of both', async () => {
        await has(0, 1);
        const vine = g.board(VINE);
        await expect(g.use(vine)).rejects.toThrow('Could not use');
        expect(left()).toEqual([0, 1]);
        expect(vine.ready).toBe(true);
    });

    it('an answer that is not an option uses as few drops as possible', async () => {
        await has(1, 3);
        g.answer = () => [];
        await g.use(g.board(VINE));
        expect(left()).toEqual([0, 2]);
    });
});

it('payInk returns what was paid with', async () => {
    await has(3, 3);
    pay('drops_1');
    expect(await payInk(g.h.turnManager, g.me, 2)).toEqual({ ink: 1, drops: 1 });
    expect(await payInk(g.h.turnManager, g.me, 0)).toEqual({ ink: 0, drops: 0 });
    expect(howToPay()).toHaveLength(1);
});

describe('the other costs', () => {
    it('questing and challenging "unless you pay 1 ⬡"', async () => {
        await has(0, 0);
        const { turnManager } = g.h;
        const [quester, challenger] = [g.board(RC), g.board(RC)];
        const target = g.board('Kronk - Right-Hand Man', g.opp, { exerted: true });
        expect(turnManager.questProblem(quester)).toBeTruthy();
        expect(turnManager.canChallenge(challenger, target)).toBe(false);

        await has(0, 2);
        await g.quest(quester);
        expect(left()).toEqual([0, 1]);
        await g.challenge(challenger, target);
        expect(left()).toEqual([0, 0]);
        expect(target.damage).toBeGreaterThan(0);
    });

    it('"you may pay 1 ⬡ to …": offered with only a drop, not offered with nothing', async () => {
        const target = g.board(VANILLA);
        g.answer = choice => choice.options.some((o: any) => o.id === 'yes') ? ['yes'] : undefined;
        await getInkDrops(g.h.turnManager, g.me, 1);
        g.me.inkwell.splice(g.h.getCard(MERRYWEATHER)!.cost);
        await g.play(MERRYWEATHER, target);
        expect(left()).toEqual([0, 0]);
        expect(target.strength).toBe(7);

        g.asked = [];
        g.me.inkwell.forEach((card: any) => { card.ready = true; });
        await g.play(MERRYWEATHER, target);
        expect(g.asked).toEqual([]);
    });

    it('the opponent pays "unless their player pays 1 ⬡", and is the one asked how', async () => {
        g.board(VINE, g.opp);
        const quester = g.board(VANILLA);
        await has(1, 1);
        g.answer = choice => choice.options.some((o: any) => o.id === 'yes') ? ['yes'] : ['drops_1'];
        await g.quest(quester);
        expect(howToPay().map(choice => choice.playerId)).toEqual([g.me.id]);
        expect(left()).toEqual([1, 0]);
        expect(g.opp.lore).toBe(0);
    });
});

it.each([
    ['HeuristicBot', () => new HeuristicBot(g.h.turnManager)],
    ['SimpleBot', () => new SimpleBot()],
])('%s answers with one of the ways', async (_name, bot) => {
    const player = bot();
    await has(2, 2);
    g.answer = choice => player.respondToChoiceRequest(choice).selectedIds;
    const { ink, drops } = await payInk(g.h.turnManager, g.me, 2);
    expect(ink + drops).toBe(2);
    expect(left()).toEqual([2 - ink, 2 - drops]);
});
