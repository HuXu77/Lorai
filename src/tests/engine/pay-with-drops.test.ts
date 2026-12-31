import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';
import { dropsRemovedToPlay } from '../../engine/conditions';
import { getInkDrops, inkDrops } from '../../engine/effects/ink-drops';
import { getValidActions } from '../../engine/ai/valid-actions';
import { moveProblem } from '../../engine/game-actions/move-action';
import { GameEvent } from '../../engine/abilities/events';
import { moveCardToZone } from '../../engine/state';
import { HeuristicBot } from '../../ai/heuristic-bot';
import { RandomBot } from '../../ai/random-bot';
import { playBotTurn } from '../../ai/bot-turn';
import { Game, VANILLA } from './conditions/turn-history-game';

/** "You may remove an ink drop to pay 1 ⬡": for playing, shifting and moving. */

const CHEAP = 'Flounder - Voice of Reason'; // cost 1
const DOG = 'Stitch - New Dog';
const ROCK_STAR = 'Stitch - Rock Star'; // cost 6, Shift 4
const SONG = 'Friends on the Other Side'; // cost 3, "Draw 2 cards."
const WALL = 'The Wall - Border Fortress'; // 2 ⬡ to move there
const BELLE = 'Belle - Apprentice Inventor'; // cost 3, "you may banish chosen item of yours to play this character for free"

let g: Game;
beforeEach(async () => { g = await Game.start(); });

async function has(ready: number, drops: number) {
    g.me.inkwell.forEach((card: any, i: number) => { card.ready = i < ready; });
    await getInkDrops(g.h.turnManager, g.me, drops - inkDrops(g.me));
}
const left = () => [g.me.inkwell.filter((card: any) => card.ready).length, inkDrops(g.me)];
const isHowToPay = (choice: any) => /How do you want to pay/.test(choice.prompt);
const howToPay = () => g.asked.filter(isHowToPay);
const pay = (drops: number) => { g.answer = choice => isHowToPay(choice) ? [`drops_${drops}`] : undefined; };
const removed = (card: CardInstance) => dropsRemovedToPlay(g.h.turnManager, card);
const act = (action: any) => g.h.turnManager.resolveAction({ playerId: g.me.id, ...action });
const playCard = (card: CardInstance, more = {}) => act({ type: ActionType.PlayCard, cardId: card.instanceId, ...more });
const offered = (card: CardInstance) => getValidActions(g.h.turnManager, g.me.id)
    .filter(a => a.type === ActionType.PlayCard && a.cardId === card.instanceId).map(a => a.shiftTargetId ?? 'play');

describe('playing a card (cost 3)', () => {
    it.each([
        // ready ink, drops, drops to use, left, asked
        ['ink only, without drops', 4, 0, 0, [1, 0], 0],
        ['ink only, with drops', 4, 2, 0, [1, 2], 1],
        ['a mix', 4, 2, 1, [2, 1], 1],
        ['a mix, when it takes everything', 1, 2, 2, [0, 0], 0],
        ['drops only', 4, 3, 3, [4, 0], 1],
        ['drops only, without ink', 0, 3, 3, [0, 0], 0],
    ])('%s', async (_name, ink, drops, use, after, asked) => {
        await has(ink, drops);
        pay(use);
        const card = g.hand(SONG);
        expect(offered(card)).toEqual(['play']);
        expect(await playCard(card)).toBe(true);
        expect(left()).toEqual(after);
        expect(howToPay()).toHaveLength(asked);
        expect(removed(card)).toBe(use);
        expect(card.zone).toBe(ZoneType.Discard);
        expect(g.me.hand).toHaveLength(2);
    });

    it('is refused with too little of both, and nothing changes', async () => {
        await has(1, 1);
        await g.use(g.board('Lantern'));
        const card = g.hand(ROCK_STAR); // 5 with the discount
        expect(offered(card)).toEqual([]);
        expect(await playCard(card)).toBe(false);
        expect([left(), g.me.hand, g.asked]).toEqual([[1, 1], [card], []]);
        expect(g.me.costReductions).toHaveLength(1);
    });

    it('nothing has happened yet while the player is asked', async () => {
        await has(5, 5);
        await g.use(g.board('Lantern'));
        const card = g.hand(ROCK_STAR);
        let then: any;
        g.answer = choice => {
            if (!isHowToPay(choice)) return undefined;
            then = [choice.prompt, left(), [...g.me.hand], g.me.costReductions.length];
            return ['drops_2'];
        };
        expect(await playCard(card)).toBe(true);
        expect(then).toEqual(['How do you want to pay 5 ⬡?', [5, 5], [card], 1]);
        expect([left(), g.me.costReductions]).toEqual([[2, 3], []]);
        expect(removed(card)).toBe(2);
    });

    it('a discount down to 0 asks nothing', async () => {
        await has(3, 3);
        await g.use(g.board('Lantern'));
        const card = await g.play(CHEAP);
        expect([left(), g.asked, removed(card)]).toEqual([[3, 3], [], 0]);
    });

    it('banishing an item instead asks nothing; declining that asks how to pay', async () => {
        await has(3, 3);
        const item = g.board('Lantern');
        const free = await g.play(BELLE, item);
        expect([left(), howToPay(), removed(free), item.zone]).toEqual([[3, 3], [], 0, ZoneType.Discard]);

        g.board('Lantern');
        g.answer = choice => isHowToPay(choice) ? ['drops_2'] : [];
        const paid = await g.play(BELLE);
        expect([left(), removed(paid)]).toEqual([[2, 1], 2]);
    });

    it('declining that without enough to pay changes nothing', async () => {
        await has(1, 1);
        const item = g.board('Lantern');
        g.answer = () => [];
        const belle = g.hand(BELLE);
        expect(await playCard(belle)).toBe(false);
        expect([left(), belle.zone, item.zone]).toEqual([[1, 1], ZoneType.Hand, ZoneType.Play]);
    });
});

describe('Shift 4', () => {
    it('a mix, and with drops only', async () => {
        const dog = g.board(DOG), other = g.board(DOG);
        await has(3, 2);
        pay(2);
        const card = g.hand(ROCK_STAR);
        expect(offered(card)).toEqual([dog.instanceId, other.instanceId]);
        expect(await playCard(card, { shiftTargetId: dog.instanceId })).toBe(true);
        expect([left(), removed(card), card.meta.shiftedUnder]).toEqual([[1, 0], 2, dog]);

        await has(0, 4);
        const second = await g.play(ROCK_STAR, undefined, { shiftOnto: other });
        expect([left(), removed(second)]).toEqual([[0, 0], 4]);
        expect(howToPay()).toHaveLength(1);
    });

    it('is refused with too little of both, and nothing changes', async () => {
        const dog = g.board(DOG);
        await has(2, 1);
        const card = g.hand(ROCK_STAR);
        expect(offered(card)).toEqual([]);
        expect(await playCard(card, { shiftTargetId: dog.instanceId })).toBe(false);
        expect([left(), card.zone, dog.zone]).toEqual([[2, 1], ZoneType.Hand, ZoneType.Play]);
        expect(g.me.play).toEqual([dog]);
    });
});

describe('singing and playing for free', () => {
    it('ask nothing, and no drop was removed', async () => {
        await has(5, 5);
        const song = await g.play(SONG, undefined, { singer: g.board(VANILLA) });
        expect([left(), g.asked, removed(song)]).toEqual([[5, 5], [], 0]);

        pay(0);
        const free = g.hand(CHEAP);
        g.prefer.add(free.instanceId);
        await g.play('Just in Time'); // "You may play a character with cost 5 or less for free."
        expect(free.zone).toBe(ZoneType.Play);
        expect(howToPay()).toHaveLength(1); // for Just in Time
        expect([left(), removed(free)]).toEqual([[2, 5], 0]);
    });
});

it('an effect that lets you play a card: it can be paid with drops, or shifted with them', async () => {
    const cauldron = g.board('The Black Cauldron');
    const dog = g.board(DOG);
    const star = g.add(g.me, ROCK_STAR, ZoneType.Discard);
    const use = async (abilityIndex: number) => {
        cauldron.ready = true;
        expect(await act({ type: ActionType.UseAbility, cardId: cauldron.instanceId, abilityIndex })).toBe(true);
    };
    await use(0);
    await has(1, 4);
    pay(0);
    await use(1);
    expect(star.meta.shiftedUnder).toBe(dog);
    expect([left(), removed(star)]).toEqual([[0, 0], 4]);
});

describe('moving to a location (2 ⬡)', () => {
    it.each([
        [3, 0, 0, [1, 0], 0],
        [3, 3, 1, [2, 2], 1],
        [1, 1, 1, [0, 0], 0],
        [0, 2, 2, [0, 0], 0],
    ])('%i ink and %i drops, using %i', async (ink, drops, use, after, asked) => {
        const wall = g.board(WALL), mickey = g.board(VANILLA);
        await has(ink, drops);
        pay(use);
        expect(getValidActions(g.h.turnManager, g.me.id).filter(a => a.type === ActionType.Move)).toHaveLength(1);
        await g.move(mickey, wall);
        expect([left(), mickey.locationId]).toEqual([after, wall.instanceId]);
        expect(howToPay()).toHaveLength(asked);
    });

    it('is refused with too little of both', async () => {
        const wall = g.board(WALL), mickey = g.board(VANILLA);
        await has(0, 1);
        expect(moveProblem(g.h.turnManager, g.me, mickey, wall)).toBe('costs 2 ⬡');
        await expect(g.move(mickey, wall)).rejects.toThrow('could not move');
        expect([left(), mickey.locationId]).toEqual([[0, 1], undefined]);
    });
});

describe('what the card remembers', () => {
    it('is known to the triggers of the card, and to those of others', async () => {
        await has(5, 5);
        pay(1);
        const known: any[] = [];
        const { abilitySystem } = g.h.turnManager as any;
        const emit = abilitySystem.emitEvent.bind(abilitySystem);
        abilitySystem.emitEvent = (event: GameEvent, context: any) => {
            if (event === GameEvent.CARD_PLAYED) known.push(removed(context.card));
            return emit(event, context);
        };
        const executeActionCard = abilitySystem.executeActionCard.bind(abilitySystem);
        abilitySystem.executeActionCard = (card: any, ...rest: any[]) => {
            known.push(removed(card));
            return executeActionCard(card, ...rest);
        };
        await g.play(CHEAP);
        await g.play(SONG);
        await g.play(ROCK_STAR, undefined, { shiftOnto: g.board(DOG) });
        expect(known).toEqual([1, 1, 1, 1]);
    });

    it.each([[CHEAP, undefined], [ROCK_STAR, DOG]])('%s: a trigger on removing drops finds the card in play, and it does not listen itself', async (name, onto) => {
        await has(5, 5);
        pay(1);
        const listen = (card: CardInstance) => g.h.turnManager.abilitySystem.registerAbility(card, {
            type: 'triggered', event: GameEvent.INK_DROPS_REMOVED, rawText: 'test', effects: [{ type: 'draw', amount: 1 }],
        } as any);
        const listeners = [g.board(VANILLA), ...(onto ? [g.board(onto)] : [])];
        listeners.forEach(listen);
        const card = g.hand(name);
        const seen: any[] = [];
        const { abilitySystem } = g.h.turnManager as any;
        const resolveAbility = abilitySystem.resolveAbility.bind(abilitySystem);
        abilitySystem.resolveAbility = (ability: any, source: any, context: any) => {
            if (ability.rawText === 'test') seen.push([source.name, card.zone, g.me.play.includes(card), g.me.hand.includes(card)]);
            return resolveAbility(ability, source, context);
        };
        const registerCard = abilitySystem.registerCard.bind(abilitySystem);
        abilitySystem.registerCard = (c: any) => { registerCard(c); if (c === card) listen(c); };

        expect(await playCard(card, { shiftTargetId: onto && listeners[1].instanceId })).toBe(true);
        expect(seen).toEqual(listeners.map(listener => [listener.name, ZoneType.Play, true, false]));
        expect(g.me.hand).toHaveLength(listeners.length);
    });

    it('is about this card and this play only, and gone when the card leaves play', async () => {
        await has(9, 5);
        pay(1);
        const paid = await g.play(CHEAP);
        pay(0);
        const other = await g.play(CHEAP);
        expect([removed(paid), removed(other)]).toEqual([1, 0]);

        moveCardToZone(g.me, paid, ZoneType.Hand);
        expect(removed(paid)).toBe(0);
        await playCard(paid);
        expect(removed(paid)).toBe(0);
        moveCardToZone(g.me, paid, ZoneType.Hand);
        pay(1);
        await playCard(paid);
        expect(removed(paid)).toBe(1);
        await g.play('Dragon Fire', paid);
        expect([paid.zone, removed(paid)]).toEqual([ZoneType.Discard, 0]);
    });

    it('is known in a copy of the game', async () => {
        await has(1, 1);
        pay(1);
        const card = await g.play(CHEAP);
        const copy = (g.h.game as any).clone();
        const copied = copy.getPlayer(g.me.id).play.find((c: any) => c.instanceId === card.instanceId);
        expect(dropsRemovedToPlay({ game: copy }, copied)).toBe(1);
    });
});

describe('the bots', () => {
    const start = (Bot: typeof HeuristicBot | typeof RandomBot) => {
        const bot = new Bot(g.h.turnManager);
        bot.onGameStart(g.me.id, g.h.game.state);
        if (bot instanceof HeuristicBot) g.answer = choice => bot.respondToChoiceRequest(choice).selectedIds;
        g.me.inkedThisTurn = true;
        return bot;
    };

    it('HeuristicBot plays a card it needs its drops for, and ends its turn', async () => {
        const bot = start(HeuristicBot);
        await has(1, 2);
        const card = g.hand(BELLE);
        await playBotTurn(g.h.turnManager, bot);
        expect([card.zone, inkDrops(g.me)]).toEqual([ZoneType.Play, 0]);
        expect(g.h.game.state.turnPlayerId).toBe(g.opp.id);
    });

    it('HeuristicBot keeps the drops it doesn\'t need, except for "if you removed an ink drop to play this"', async () => {
        start(HeuristicBot);
        await has(9, 3);
        await g.play(BELLE);
        expect(left()).toEqual([6, 3]);
        await has(1, 3);
        await g.play(BELLE);
        expect(left()).toEqual([0, 1]);
        await has(9, 3);
        for (const name of ['Intense Research', 'Wasabi - Future Thinker']) await g.play(name); // cost 2 and 5
        expect(left()).toEqual([4, 1]);
    });

    it.each([['HeuristicBot', HeuristicBot], ['RandomBot', RandomBot]])('%s ends its turn with many drops', async (_name, Bot) => {
        const bot = start(Bot);
        await has(3, 40);
        [g.board(WALL), g.board(WALL), g.board(VANILLA), g.board('Source of the Vine')].forEach(card => { card.ready = true; });
        for (let i = 0; i < 4; i++) g.hand(CHEAP);
        await playBotTurn(g.h.turnManager, bot);
        const { turnPlayerId, winnerId } = g.h.game.state;
        expect(winnerId ?? turnPlayerId).toBe(g.opp.id); // the random one may concede
        expect(inkDrops(g.me)).toBeGreaterThanOrEqual(0);
    });
});
