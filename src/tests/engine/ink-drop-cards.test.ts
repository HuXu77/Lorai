import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';
import { getValidActions } from '../../engine/ai/valid-actions';
import { getInkDrops, inkDrops, removeInkDrops } from '../../engine/effects/ink-drops';
import { waysToPlay } from '../../engine/game-actions/ways-to-play';
import { HeuristicBot } from '../../ai/heuristic-bot';
import { playBotTurn } from '../../ai/bot-turn';
import { shiftOptions } from '../../engine/turn-manager/card-play-helpers';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Hyperia City cards that ask about ink drops, are paid with them or give them in an unusual way, played. */
const KRONK = 'Kronk - Right-Hand Man'; // 6 ¤, 6 ⛉, no abilities
const FLOUNDER = 'Flounder - Voice of Reason'; // 2 ¤, 2 ⛉, no abilities
const WALL = 'The Wall - Border Fortress';
const ITEM = 'Dinglehopper';
const TOWER = 'Leaning Tower of Cheese-a';
const BAYMAX = 'Baymax - Amped Up';
const LAB = 'Baymax - Lab Assistant';

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });

const drops = () => [inkDrops(g.me), inkDrops(g.opp)];
const get = (amount: number, player = g.me) => getInkDrops(g.h.turnManager, player, amount);
const remove = (amount = 1, player = g.me) => removeInkDrops(g.h.turnManager, player, amount);
const abilities = () => g.h.turnManager.abilitySystem;
const has = (card: CardInstance, keyword: string) => abilities().hasKeyword(card, keyword);
const strength = (card: CardInstance) => [card.strength, abilities().getModifiedStat(card, 'strength')];
const readyInk = (player = g.me) => player.inkwell.filter((card: any) => card.ready).length;
const isHowToPay = (choice: any) => /How do you want to pay/.test(choice.prompt);
/** Pay with this many ink drops, and answer yes or no to what is optional. */
const reply = (amount: number, may: 'yes' | 'no' = 'yes') => {
    g.answer = choice => isHowToPay(choice) ? [`drops_${amount}`]
        : choice.options.some((o: any) => o.id === 'yes') ? [may] : undefined;
};
const act = (action: any) => g.h.turnManager.resolveAction({ playerId: g.active.id, ...action });
const emptyHand = () => { g.me.hand.splice(0); };

describe('"while you have an ink drop"', () => {
    it('Madam Mim - Bauble Chaser: Evasive', async () => {
        const mim = g.board('Madam Mim - Bauble Chaser', g.me, { exerted: true });
        const attacker = g.board(FLOUNDER, g.opp);
        const reachable = () => g.h.turnManager.canChallenge(attacker, mim);
        await get(1, g.opp);
        expect([has(mim, 'Evasive'), mim.keywords.includes('Evasive'), reachable()]).toEqual([false, false, true]);
        await get(1);
        expect([has(mim, 'Evasive'), mim.keywords.includes('Evasive'), reachable()]).toEqual([true, true, false]);
        await remove();
        expect([has(mim, 'Evasive'), mim.keywords.includes('Evasive'), reachable()]).toEqual([false, false, true]);
    });

    it('Sir Kay - Determined to Win: Challenger +3', async () => {
        const victims = [1, 2].map(() => g.board(KRONK, g.opp, { exerted: true }));
        const [first, second] = [1, 2].map(() => g.board('Sir Kay - Determined to Win'));
        const own = first.strength!;
        for (const kay of [first, second]) kay.willpower = kay.baseWillpower = 20;
        for (const victim of victims) victim.willpower = victim.baseWillpower = 20;
        await g.challenge(first, victims[0]);
        await get(1);
        await g.challenge(second, victims[1]);
        expect(victims.map(victim => victim.damage)).toEqual([own, own + 3]);
        expect(second.strength).toBe(own);
    });

    it('Wasabi - Called into Battle: +2 ¤, gone the moment the last ink drop pays for something', async () => {
        const wasabi = g.board('Wasabi - Called into Battle');
        const own = wasabi.strength!;
        await get(2);
        expect(strength(wasabi)).toEqual([own + 2, own + 2]);
        await remove();
        expect(strength(wasabi)).toEqual([own + 2, own + 2]);
        // What removing it triggers sees it gone already
        g.board('Madam Mim - Resourceful Trickster');
        let during: any;
        const { executor } = abilities();
        const execute = executor.execute.bind(executor);
        executor.execute = (effect: any, context: any) => { during ??= [context.card.name, ...strength(wasabi)]; return execute(effect, context); };
        reply(1);
        await g.play(FLOUNDER);
        expect(during).toEqual(['Madam Mim', own, own]);
        expect(strength(wasabi)).toEqual([own, own]);
    });
});

describe('Wasabi - Called into Battle: TWIN BLADES', () => {
    it('deals damage equal to his ¤ to another character than the two', async () => {
        const wasabi = g.board('Wasabi - Called into Battle');
        const victim = g.board(FLOUNDER, g.opp, { exerted: true });
        const other = g.board(KRONK, g.opp);
        other.willpower = other.baseWillpower = 20;
        await get(1);
        await g.challenge(wasabi, victim);
        const [asked] = g.asked;
        expect(asked.options.filter((o: any) => o.valid !== false).map((o: any) => o.id)).toEqual([other.instanceId]);
        expect(other.damage).toBe(wasabi.baseStrength! + 2);
        expect(victim.zone).toBe(ZoneType.Discard);
    });

    it('not when he is challenged, and not for a location', async () => {
        const wasabi = g.board('Wasabi - Called into Battle');
        const [other, location] = [g.board(KRONK, g.opp), g.board(WALL, g.opp)];
        await g.challenge(wasabi, location);
        expect(location.damage + (location.zone === ZoneType.Discard ? 1 : 0)).toBeGreaterThan(0);
        expect(other.damage).toBe(0);
        await g.pass();
        wasabi.ready = false;
        await g.challenge(g.board(FLOUNDER, g.opp), wasabi);
        expect(other.damage).toBe(0);
    });
});

describe('Baloo - Delivery Pilot: "unless you got an ink drop this turn"', () => {
    const canDo = (baloo: CardInstance, target: CardInstance) =>
        [!g.h.turnManager.questProblem(baloo), g.h.turnManager.canChallenge(baloo, target)];

    it('one he already had, one the opponent got and one from last turn don\'t count', async () => {
        const baloo = g.board('Baloo - Delivery Pilot');
        const target = g.board(KRONK, g.opp, { exerted: true });
        await get(1, g.opp);
        expect(canDo(baloo, target)).toEqual([false, false]);
        await get(1);
        expect(canDo(baloo, target)).toEqual([true, true]);
        await remove();
        expect(canDo(baloo, target)).toEqual([true, true]);
        await get(1);
        await g.pass();
        await g.pass();
        target.ready = false;
        expect(inkDrops(g.me)).toBe(1);
        expect(canDo(baloo, target)).toEqual([false, false]);
        await expect(g.quest(baloo)).rejects.toThrow();
        await get(1);
        await g.quest(baloo);
        expect(g.me.lore).toBe(baloo.lore);
    });
});

describe('"if you removed an ink drop to play"', () => {
    it.each([[0, 2], [1, 5]])('Jousting Match, with %i: %i damage', async (paid, damage) => {
        const target = g.board(KRONK, g.opp);
        await get(1);
        reply(paid);
        await g.play('Jousting Match', target);
        expect(target.damage).toBe(damage);
        expect(drops()).toEqual([1 - paid, 0]);
    });

    it.each([[0, 2], [1, 5]])('Intense Research, with %i: the top %i cards', async (paid, looked) => {
        await get(1);
        reply(paid);
        const top = g.me.deck.slice(-looked).map((card: any) => card.instanceId);
        const size = g.me.deck.length;
        await g.play('Intense Research');
        const choice = g.asked.find(c => !isHowToPay(c));
        expect(choice.options.map((o: any) => o.id).sort()).toEqual([...top].sort());
        expect(g.me.hand).toHaveLength(1);
        expect(g.me.deck).toHaveLength(size - 1);
        const bottom = g.me.deck.slice(0, looked - 1).map((card: any) => card.instanceId);
        expect([...bottom, g.me.hand[0].instanceId].sort()).toEqual([...top].sort());
    });

    it.each([[0, false], [1, true]])('Wasabi - Future Thinker, with %i: Resist and Ward %s', async (paid, protects) => {
        const [mine, theirs] = [g.board(KRONK), g.board(KRONK, g.opp)];
        await get(1);
        reply(paid);
        const wasabi = await g.play('Wasabi - Future Thinker');
        const covered = () => [mine, wasabi, theirs].map(card => {
            g.h.turnManager.recalculateEffects();
            return [has(card, 'Ward'), abilities().getModifiedResist(card, g.h.getPlayer(card.ownerId))];
        });
        const plain = [false, 0];
        expect(covered()).toEqual([protects ? [true, 1] : plain, plain, plain]);
        await g.pass();
        expect(covered()[0]).toEqual(protects ? [true, 1] : plain);
        await g.pass();
        expect(covered()).toEqual([plain, plain, plain]);
    });
});

describe('Madam Mim - Resourceful Trickster', () => {
    const MIM = 'Madam Mim - Resourceful Trickster';

    it.each([[0, 0], [1, 2], [3, 2]])('UPPER HAND: with %i ink drops, %i cards; BAUBLE GAME does not see them', async (paid, drawn) => {
        await get(3);
        reply(paid);
        await g.play(MIM);
        expect(g.me.hand).toHaveLength(drawn);
    });

    it('BAUBLE GAME: once during your turn, for your own ink drops', async () => {
        g.board(MIM);
        await get(5);
        await get(5, g.opp);
        await remove(1, g.opp);
        expect(g.me.hand).toHaveLength(0);
        await remove(2);
        expect(g.me.hand).toHaveLength(1);
        await remove(1);
        expect(g.me.hand).toHaveLength(1);
        await g.pass();
        const hand = g.me.hand.length;
        await remove(1);
        expect(g.me.hand).toHaveLength(hand);
        await g.pass();
        emptyHand();
        reply(1);
        await g.play(FLOUNDER);
        expect(g.me.hand).toHaveLength(1);
    });

    it('played again after returning to the hand, she still does not see her own', async () => {
        const mim = g.board(MIM);
        await g.h.turnManager.abilitySystem.executor.execute(
            { type: 'return_to_hand', target: { type: 'self' } } as any, { player: g.me, card: mim, gameState: g.h.game } as any);
        expect(mim.zone).toBe(ZoneType.Hand);
        await get(1);
        reply(1);
        expect(await act({ type: ActionType.PlayCard, cardId: mim.instanceId })).toBe(true);
        expect(g.me.hand).toHaveLength(2);
    });
});

describe('Baymax - Amped Up: Shift Remove 2 ink drops', () => {
    const offered = (card: CardInstance) => getValidActions(g.h.turnManager, g.me.id)
        .filter(a => a.type === ActionType.PlayCard && a.cardId === card.instanceId).map(a => a.shiftTargetId ?? 'play');
    const shift = (card: CardInstance, onto: CardInstance) =>
        act({ type: ActionType.PlayCard, cardId: card.instanceId, shiftTargetId: onto.instanceId });

    it.each([[0, false], [1, false], [2, true], [3, true]])('with %i: %s', async (amount, can) => {
        const below = g.board(LAB);
        const card = g.hand(BAYMAX);
        await get(amount);
        expect(offered(card)).toEqual(can ? ['play', below.instanceId] : ['play']);
        expect(shiftOptions(g.h.turnManager, g.me, card)).toMatchObject({ cost: 0, drops: 2 });
        expect(await shift(card, below)).toBe(can);
        expect(drops()).toEqual([can ? amount - 2 : amount, 0]);
        expect(readyInk()).toBe(30);
        expect(card.zone).toBe(can ? ZoneType.Play : ZoneType.Hand);
        expect(below.meta?.shiftedUnder).toBeUndefined();
        expect(g.me.play).toEqual([can ? card : below]);
        expect(g.asked).toEqual([]);
    });

    it('can be shifted without any ink, and a discount on ⬡ does not pay for it', async () => {
        const below = g.board(LAB);
        const card = g.hand(BAYMAX);
        await g.use(g.board('Lantern')); // "You pay 1 ⬡ less for the next character you play this turn."
        g.me.inkwell.forEach((ink: any) => { ink.ready = false; });
        await get(1);
        expect(await shift(card, below)).toBe(false);
        expect(g.me.costReductions).toHaveLength(1);
        await get(1);
        expect(await shift(card, below)).toBe(true);
        expect(drops()).toEqual([0, 0]);
    });

    it('triggers "whenever you remove an ink drop" once for the two', async () => {
        g.board('Madam Mim - Resourceful Trickster');
        await get(2);
        await g.play(BAYMAX, undefined, { shiftOnto: g.board(LAB) });
        expect(g.me.hand).toHaveLength(1);
    });

    it('an effect that plays him offers the same price, or shifts him for free', async () => {
        const below = g.board(LAB);
        const card = g.hand(BAYMAX);
        const ways = (options: any) => waysToPlay(g.h.turnManager, g.me, card, options).filter(way => way.shiftTargetId).map(way => way.display);
        await get(1);
        expect(ways({})).toEqual([]);
        expect(ways({ free: true, shift: 'may' })).toEqual([`Shift it onto ${LAB} for free`]);
        await get(1);
        expect(ways({})).toEqual([`Shift it onto ${LAB} by removing 2 ink drops`]);
        g.answer = choice => choice.options.some((o: any) => o.id === below.instanceId) ? [below.instanceId] : undefined;
        await g.h.turnManager.playCard(g.me, card.instanceId, undefined, undefined, undefined, undefined, undefined, { byEffect: true, free: true, shift: 'must' });
        expect(card.zone).toBe(ZoneType.Play);
        expect(drops()).toEqual([2, 0]);
    });

    it('HeuristicBot shifts him with 2 and not with 1', async () => {
        for (const amount of [1, 2]) {
            g = await Game.start();
            const bot = new HeuristicBot(g.h.turnManager as any);
            bot.onGameStart(g.me.id, g.h.game.state as any);
            g.me.inkwell.forEach((ink: any) => { ink.ready = false; });
            g.board(LAB, g.me, { exerted: true });
            const card = g.hand(BAYMAX);
            await get(amount);
            await playBotTurn(g.h.turnManager, bot);
            expect(card.zone).toBe(amount === 2 ? ZoneType.Play : ZoneType.Hand);
        }
    });
});

describe('Baymax - Amped Up: SUPERCHARGE', () => {
    it('puts the top card into the inkwell instead, once however many ink drops it would be', async () => {
        g.board(BAYMAX);
        g.board(BAYMAX);
        reply(0);
        const top = g.me.deck[g.me.deck.length - 1];
        const size = g.me.deck.length;
        await g.play('Higitus Figitus'); // 3 ink drops
        expect(g.asked.map(choice => choice.playerId)).toEqual([g.me.id]);
        expect(top).toMatchObject({ zone: ZoneType.Inkwell, ready: false });
        expect(g.me.deck).toHaveLength(size - 1);
        expect(drops()).toEqual([0, 0]);
    });

    it('declined, not his player\'s, or without a deck: the ink drops', async () => {
        g.board(BAYMAX);
        reply(0, 'no');
        await get(2);
        expect(g.asked).toHaveLength(1);
        await get(2, g.opp);
        g.me.deck.splice(0);
        reply(0);
        await get(1);
        expect(g.asked).toHaveLength(1);
        expect(drops()).toEqual([3, 2]);
        expect(g.me.inkwell).toHaveLength(30);
    });

    it('instead of getting one, so Baloo still can\'t quest', async () => {
        g.board(BAYMAX);
        const baloo = g.board('Baloo - Delivery Pilot');
        reply(0);
        await get(1);
        expect(g.h.turnManager.questProblem(baloo)).toBeTruthy();
        reply(0, 'no');
        await get(1);
        expect(g.h.turnManager.questProblem(baloo)).toBeFalsy();
    });
});

describe('ink drops for more than one player', () => {
    it.each([[true, [1, 1]], [false, [0, 0]]])('Mickey Mouse - Best in Town: at the end of your turn, exerted %s', async (exerted, after) => {
        const mickey = g.board('Mickey Mouse - Best in Town');
        if (exerted) await g.quest(mickey);
        else mickey.turnPlayed = g.h.game.state.turnCount; // drying, or Adventurous would make him quest
        await g.pass();
        expect(g.h.game.state.turnPlayerId).toBe(g.opp.id);
        expect(drops()).toEqual(after);
        await g.pass(); // the end of the opponent's turn is not yours
        expect(drops()).toEqual(after);
    });

    it('Port Authority - Center Hub: the first character that moves there on your turn', async () => {
        const [port, wall] = [g.board('Port Authority - Center Hub'), g.board(WALL)];
        await g.move(g.board(VANILLA), wall);
        expect([...drops(), g.me.lore, g.opp.lore]).toEqual([0, 0, 0, 0]);
        await g.move(g.board(VANILLA), port);
        await g.move(g.board(VANILLA), port);
        expect([...drops(), g.me.lore, g.opp.lore]).toEqual([1, 1, 1, 1]);
    });

    it.each(['Molly Cunningham - Remembers to Share', 'Kit Cloudkicker - Irrepressible Bear'])('%s: when played', async name => {
        await g.quest(g.board(name));
        expect(drops()).toEqual([0, 0]);
        await g.play(name);
        expect(drops()).toEqual([1, 1]);
    });

    it('Another Tale to Spin: also draws a card, and can be sung', async () => {
        await g.play('Another Tale to Spin');
        expect([g.me.hand.length, g.opp.hand.length, ...drops()]).toEqual([1, 0, 1, 1]);
        await g.play('Another Tale to Spin', undefined, { singer: g.board(VANILLA) });
        expect([g.me.hand.length, g.opp.hand.length, ...drops()]).toEqual([2, 0, 2, 2]);
    });

    describe('This Is Business: the opponent chooses', () => {
        const choose = (mode: number, discarded?: CardInstance) => {
            g.answer = choice => choice.prompt === 'Choose one:' ? [choice.options[mode].id] : discarded && [discarded.instanceId];
        };

        it('to discard a card of your choice', async () => {
            const mine = g.hand(VANILLA);
            const theirs = [FLOUNDER, KRONK].map(name => g.hand(name, g.opp));
            choose(0, theirs[1]);
            await g.play('This Is Business');
            expect(g.asked.map(choice => choice.playerId)).toEqual([g.opp.id, g.me.id]);
            expect([...theirs, mine].map(card => card.zone)).toEqual([ZoneType.Hand, ZoneType.Discard, ZoneType.Hand]);
            expect(drops()).toEqual([0, 2]);
        });

        it('that you draw a card', async () => {
            const theirs = g.hand(FLOUNDER, g.opp);
            choose(1);
            await g.play('This Is Business');
            expect(g.asked.map(choice => choice.playerId)).toEqual([g.opp.id]);
            expect(g.me.hand).toHaveLength(1);
            expect(g.opp.hand).toEqual([theirs]);
            expect(drops()).toEqual([2, 0]);
        });
    });
});

describe('"If you do"', () => {
    describe('Honey Lemon - Testing the Limits', () => {
        const HONEY = 'Honey Lemon - Testing the Limits';

        it('when played and when she quests: for an item of yours', async () => {
            const [mine, second, theirs] = [g.board(ITEM), g.board(ITEM), g.board(ITEM, g.opp)];
            const honey = await g.play(HONEY);
            expect(g.asked[0].options.map((o: any) => o.id)).not.toContain(theirs.instanceId);
            expect([mine.zone, second.zone, theirs.zone]).toEqual([ZoneType.Discard, ZoneType.Play, ZoneType.Play]);
            expect([g.me.hand.length, ...drops()]).toEqual([1, 1, 0]);
            honey.turnPlayed = -1;
            await g.quest(honey);
            expect(second.zone).toBe(ZoneType.Discard);
            expect([g.me.hand.length, ...drops()]).toEqual([2, 2, 0]);
        });

        it('nothing without an item, or if you decline', async () => {
            const theirs = g.board(ITEM, g.opp);
            await g.play(HONEY);
            const mine = g.board(ITEM);
            g.answer = choice => choice.options.some((o: any) => o.id === 'no') ? ['no'] : [];
            await g.play(HONEY);
            expect([mine.zone, theirs.zone]).toEqual([ZoneType.Play, ZoneType.Play]);
            expect([g.me.hand.length, ...drops()]).toEqual([0, 0, 0]);
        });
    });

    describe.each([
        ['Blinding Chem Ball', (card: CardInstance) => strength(card)[0]! - card.baseStrength!, -2],
        ['Prototype Chem Ball', (card: CardInstance) => abilities().getModifiedResist(card, g.me), 1],
    ])('%s', (name, change, met) => {
        const now = (card: CardInstance) => { g.h.turnManager.recalculateEffects(); return change(card); };

        it('banishes itself for ⟳, 2 ⬡, and only that one triggers', async () => {
            const [ball, another] = [g.board(name), g.board(name)];
            const target = g.board(KRONK);
            g.prefer.add(target.instanceId);
            reply(0);
            await g.use(ball);
            expect([ball.zone, another.zone, readyInk()]).toEqual([ZoneType.Discard, ZoneType.Play, 28]);
            expect(drops()).toEqual([1, 0]);
            expect(now(target)).toBe(met);
        });

        it('declined, or replaced by SUPERCHARGE: neither', async () => {
            const target = g.board(KRONK);
            g.prefer.add(target.instanceId);
            reply(0, 'no');
            await g.use(g.board(name));
            expect([...drops(), now(target)]).toEqual([0, 0, 0]);
            g.board(BAYMAX);
            reply(0, 'yes');
            await g.use(g.board(name));
            expect(g.me.inkwell).toHaveLength(31);
            expect([...drops(), now(target)]).toEqual([0, 0, 0]);
        });

        it('banished by something else, on your turn only', async () => {
            const target = g.board(KRONK);
            g.prefer.add(target.instanceId);
            reply(0);
            g.board(name);
            await g.play('Honey Lemon - Testing the Limits');
            expect([...drops(), now(target)]).toEqual([2, 0, met]);
            const ball = g.board(name);
            await g.pass();
            const before = drops();
            await g.play('Break', ball); // "Banish chosen item."
            expect(ball.zone).toBe(ZoneType.Discard);
            expect(drops()).toEqual(before);
        });

        it('another item of yours banished does not trigger it', async () => {
            g.board(name);
            await g.play('Break', g.board(ITEM));
            expect(drops()).toEqual([0, 0]);
        });
    });
});

it('Bobby Zimuruski - Soundboard Whiz: gives the ability to your Leaning Towers, for as long as he is in play', async () => {
    const [tower, late, other, theirs] = [g.board(TOWER), g.board(TOWER), g.board(ITEM), g.board(TOWER, g.opp)];
    const granted = (card: CardInstance) => card.parsedEffects!.findIndex((ability: any) => ability.grantedBy);
    const useIt = (card: CardInstance) => act({ type: ActionType.UseAbility, cardId: card.instanceId, abilityIndex: granted(card) });
    expect(granted(tower)).toBe(-1);
    const bobby = await g.play('Bobby Zimuruski - Soundboard Whiz');
    expect([tower, late, other, theirs, bobby].map(card => granted(card) >= 0)).toEqual([true, true, false, false, false]);
    const ink = readyInk();
    expect(await useIt(tower)).toBe(true);
    expect([tower.ready, readyInk(), ...drops()]).toEqual([false, ink - 1, 1, 0]);
    expect(await useIt(tower)).toBe(false);
    await g.play('Dragon Fire', bobby);
    expect(granted(late)).toBe(-1);
});

describe('Yama - Notorious Criminal: for each challenge of your characters this turn', () => {
    it('against a character, even if she leaves play, and until the turn ends', async () => {
        const yama = g.board('Yama - Notorious Criminal');
        const victims = [1, 2, 3].map(() => g.board(KRONK, g.opp, { exerted: true }));
        await g.challenge(g.board(FLOUNDER), victims[0]);
        expect(drops()).toEqual([0, 0]);
        await g.use(yama);
        expect(readyInk()).toBe(24);
        await g.challenge(g.board(FLOUNDER), g.board(WALL, g.opp));
        expect(drops()).toEqual([0, 0]);
        await g.challenge(g.board(FLOUNDER), victims[1]);
        expect(drops()).toEqual([1, 0]);
        await g.play('Dragon Fire', yama);
        expect(yama.zone).toBe(ZoneType.Discard);
        await g.challenge(g.board(FLOUNDER), victims[2]);
        expect(drops()).toEqual([2, 0]);
        const mine = g.board(KRONK, g.me, { exerted: true });
        await g.pass();
        mine.ready = false;
        await g.challenge(g.board(FLOUNDER, g.opp), mine);
        await g.pass();
        const [target] = g.opp.play.filter((card: any) => card.name === 'Kronk');
        target.ready = false;
        await g.challenge(g.board(FLOUNDER), target);
        expect(drops()).toEqual([2, 0]);
    });
});

describe('Pushing Boundaries', () => {
    it('the chosen character takes no damage while challenging, only this turn', async () => {
        const [chosen, other, theirs] = [g.board(FLOUNDER), g.board(FLOUNDER), g.board(FLOUNDER, g.opp)];
        const victim = g.board(KRONK, g.opp, { exerted: true });
        victim.willpower = victim.baseWillpower = 20;
        g.prefer.add(chosen.instanceId);
        await g.play('Pushing Boundaries');
        const choice = g.asked.find(c => c.options.some((o: any) => o.id === chosen.instanceId));
        expect(choice.options.filter((o: any) => o.valid !== false).map((o: any) => o.id)).not.toContain(theirs.instanceId);
        expect(drops()).toEqual([1, 0]);
        await g.challenge(chosen, victim);
        await g.challenge(other, victim);
        expect([chosen.zone, chosen.damage, other.zone]).toEqual([ZoneType.Play, 0, ZoneType.Discard]);
        expect(victim.damage).toBe(4);
        await g.pass();
        await g.pass();
        victim.ready = false;
        await g.challenge(chosen, victim);
        expect(chosen.zone).toBe(ZoneType.Discard);
    });

    it('takes damage while not challenging', async () => {
        const chosen = g.board(KRONK);
        await g.play('Pushing Boundaries', chosen);
        await g.play('Ink Explosion', chosen); // 4 damage
        expect(chosen.damage).toBe(4);
    });
});
