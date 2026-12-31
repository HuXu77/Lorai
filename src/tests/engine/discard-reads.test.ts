import { describe, it, expect } from 'vitest';
import { Game } from './conditions/turn-history-game';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';
import { discardCards } from '../../engine/effects/discard';
import { putCardUnder } from '../../engine/effects/put-card-under';

/** Roadmap 2.28: who discards, what, whether they may refuse, and what depends on it. */

const PLAIN = 'Virana - Fang Chief'; // character, no abilities, cost 5, 5/5
const WEAK = 'Stitch - New Dog'; // character, no abilities, cost 1, 2/2, an Alien
const ACTION = 'Mosquito Bite';
const SONG = 'Let It Go';
const ITEM = 'Pawpsicle';
const PLACE = 'Never Land - Mermaid Lagoon'; // cost 1
const KRONK = 'Kronk - Laid Back';

const fill = (g: Game, player: any, count: number, name = PLAIN): CardInstance[] =>
    Array.from({ length: count }, () => g.hand(name, player));
const sizes = (g: Game) => [g.me.hand.length, g.opp.hand.length];
const lore = (g: Game) => [g.me.lore, g.opp.lore];

/** This player answers yes/no questions with "no" and picks nothing where that is allowed. */
const declines = (g: Game, player: any) => g.h.turnManager.registerChoiceHandler(player.id, (async (choice: any) => ({
    requestId: choice.id, playerId: choice.playerId, timestamp: 0,
    selectedIds: choice.type === 'yes_no' ? ['no']
        : choice.min === 0 ? [] : choice.options.filter((o: any) => o.valid !== false).slice(0, choice.min ?? 1).map((o: any) => o.id),
})) as any);

/** Every question asked, in order. */
const questions = (g: Game) => {
    const asked: any[] = [];
    const tm = g.h.turnManager as any;
    const ask = tm.requestChoice.bind(tm);
    tm.requestChoice = (request: any) => { asked.push(request); return ask(request); };
    return asked;
};

const canDo = (g: Game, card: CardInstance, type: ActionType) =>
    g.h.turnManager.getValidActions(g.me.id).filter((a: any) => a.type === type && a.cardId === card.instanceId);

describe('Somebody discards', () => {
    it('Ransack: draw 2, then discard 2 of your choice', async () => {
        const g = await Game.start();
        const chosen = fill(g, g.me, 3).slice(1);
        chosen.forEach(c => g.prefer.add(c.instanceId));
        await g.play('Ransack');
        expect([g.me.hand.length, ...chosen.map(c => c.zone)]).toEqual([3, ZoneType.Discard, ZoneType.Discard]);
    });

    it('Undermine: the opponent discards, and a character gets +2 ¤', async () => {
        const g = await Game.start();
        const mine = g.board(PLAIN);
        fill(g, g.me, 1);
        fill(g, g.opp, 2);
        const strength = mine.strength!;
        await g.play('Undermine', mine);
        expect([...sizes(g), mine.strength]).toEqual([1, 1, strength + 2]);
    });

    it.each([[3, 2, [1, 2]], [1, 4, [1, 2]], [3, 3, [1, 1]]])(
        'Search for Clues, hands of %i and %i: the fullest hands discard 2, without a Detective too', async (mine, theirs, left) => {
            const g = await Game.start();
            fill(g, g.me, mine);
            fill(g, g.opp, theirs);
            await g.play('Search for Clues');
            expect([sizes(g), g.me.lore]).toEqual([left, 0]);
        });

    it('Search for Clues with a Detective: 1 lore as well', async () => {
        const g = await Game.start();
        g.board('Basil - Great Mouse Detective');
        fill(g, g.opp, 3);
        await g.play('Search for Clues');
        expect([sizes(g), g.me.lore]).toEqual([[0, 1], 1]);
    });

    it('Geppetto: 1 lore for each item card discarded, and only item cards', async () => {
        const g = await Game.start();
        const geppetto = g.board('Geppetto - Skilled Craftsman');
        const items = fill(g, g.me, 3, ITEM);
        const other = g.hand(PLAIN);
        [...items.slice(1), other].forEach(c => g.prefer.add(c.instanceId));
        g.h.turnManager.registerChoiceHandler(g.me.id, (async (choice: any) => ({
            requestId: choice.id, playerId: choice.playerId, timestamp: 0,
            selectedIds: choice.options.filter((o: any) => g.prefer.has(o.id)).map((o: any) => o.id),
        })) as any);
        await g.quest(geppetto);
        expect([g.me.lore, g.me.hand.length, other.zone]).toEqual([geppetto.lore! + 2, 2, ZoneType.Hand]);
    });

    it('Geppetto, discarding none: only the lore of the quest', async () => {
        const g = await Game.start();
        const geppetto = g.board('Geppetto - Skilled Craftsman');
        fill(g, g.me, 2, ITEM);
        declines(g, g.me);
        await g.quest(geppetto);
        expect([g.me.lore, g.me.hand.length]).toEqual([geppetto.lore, 2]);
    });
});

describe('The right player discards', () => {
    it.each([['Sign the Scroll', [2, 0], 0], ["Ursula's Trickery", [0, 0], 1]])(
        '%s: the opponent may discard, or you are paid', async (name, paid, drawn) => {
            const g = await Game.start();
            fill(g, g.me, 1);
            fill(g, g.opp, 2);
            await g.play(name);
            expect([sizes(g), lore(g)]).toEqual([[1, 1], [0, 0]]);
            declines(g, g.opp);
            await g.play(name);
            expect([sizes(g), lore(g)]).toEqual([[1 + drawn, 1], paid]);
        });

    it.each([['an empty hand', false], ['Kronk', true]])('Sign the Scroll pays when the opponent can\'t discard: %s', async (_why, kronk) => {
        const g = await Game.start();
        if (kronk) {
            g.board(KRONK, g.opp);
            fill(g, g.opp, 1);
        }
        await g.play('Sign the Scroll');
        expect(g.me.lore).toBe(2);
    });

    it('Flynn Rider - Breaking and Entering: the challenging player may discard, or you gain 2 lore', async () => {
        const g = await Game.start();
        const flynn = 'Flynn Rider - Breaking and Entering';
        const [first, second] = [0, 1].map(() => g.board(flynn, g.opp, { exerted: true }));
        const [a, b] = [g.board(PLAIN), g.board(PLAIN)];
        fill(g, g.me, 2);
        fill(g, g.opp, 1);
        await g.challenge(a, first);
        expect([sizes(g), lore(g)]).toEqual([[1, 1], [0, 0]]);
        declines(g, g.me);
        await g.challenge(b, second);
        expect([sizes(g), lore(g)]).toEqual([[1, 1], [0, 2]]);
    });

    it('Flynn Rider - High-Climbing Rogue: the opponent who chooses him discards', async () => {
        const g = await Game.start();
        const flynn = g.board('Flynn Rider - High-Climbing Rogue', g.opp);
        fill(g, g.me, 2);
        fill(g, g.opp, 2);
        await g.play(ACTION, flynn);
        expect(sizes(g)).toEqual([1, 2]);
    });

    it('Honey Lemon: pay 2 ⬡ and each opponent discards; asked once', async () => {
        const g = await Game.start();
        fill(g, g.me, 1);
        fill(g, g.opp, 2);
        const asked = questions(g);
        const before = g.me.inkwell.filter((c: any) => c.ready).length;
        const lemon = await g.play('Honey Lemon - Chemical Genius');
        expect(sizes(g)).toEqual([1, 1]);
        expect(before - g.me.inkwell.filter((c: any) => c.ready).length).toBe(lemon.cost + 2);
        expect(asked.map(q => q.playerId)).toEqual([g.me.id, g.opp.id]);
    });

    it('Honey Lemon, declined or without the ink: nobody discards', async () => {
        const g = await Game.start();
        fill(g, g.opp, 2);
        const name = 'Honey Lemon - Chemical Genius';
        g.h.setInk(g.me.id, g.h.getCard(name)!.cost + 1);
        const asked = questions(g);
        await g.play(name);
        expect([g.opp.hand.length, asked.length]).toEqual([2, 0]);
        g.h.setInk(g.me.id, 20);
        declines(g, g.me);
        await g.play(name);
        expect([g.opp.hand.length, g.me.inkwell.filter((c: any) => c.ready).length]).toEqual([2, 20 - g.h.getCard(name)!.cost]);
    });

    it('Basil - Disguised Detective: inking, then 1 ⬡, makes the opponent discard', async () => {
        const g = await Game.start();
        g.board('Basil - Disguised Detective');
        const ink = g.hand(PLAIN);
        fill(g, g.me, 1);
        fill(g, g.opp, 2);
        await g.h.turnManager.resolveAction({ type: ActionType.InkCard, playerId: g.me.id, cardId: ink.instanceId } as any);
        await new Promise(resolve => setTimeout(resolve, 20)); // inking doesn't wait for what it triggers
        expect(sizes(g)).toEqual([1, 1]);
        expect(g.me.inkwell.filter((c: any) => !c.ready)).toHaveLength(1);
    });

    it.each(['Dr. Bushroot - Evil Botanist', 'Jasmine - Desert Warrior', 'Joshua Sweet - Field Surgeon'])('%s, challenged: the opponent discards', async name => {
        const g = await Game.start();
        const target = g.board(name, g.opp, { exerted: true });
        g.board(name, g.me); // the challenging player's own copy stays out of it
        fill(g, g.me, 2);
        fill(g, g.opp, 1);
        await g.challenge(g.board(PLAIN), target);
        expect(sizes(g)).toEqual([1, 1]);
    });
});

describe('Peter Pan - Created by the Vine', () => {
    it.each([['Diablo - Devoted Herald', 1], [PLAIN, 2]])('%s of yours is challenged: the challenging player keeps %i of 2 cards', async (name, left) => {
        const g = await Game.start();
        g.board('Peter Pan - Created by the Vine', g.opp);
        const target = g.board(name, g.opp, { exerted: true });
        fill(g, g.me, 2);
        fill(g, g.opp, 1);
        const flier = g.board(PLAIN);
        flier.parsedEffects = [...(flier.parsedEffects ?? []), { type: 'static', keyword: 'evasive', effects: [] }] as any;
        await g.challenge(flier, target);
        expect(sizes(g)).toEqual([left, 1]);
    });
});

describe('"Shift: Discard …" is a cost', () => {
    const SHIFTS: [string, string, string, string][] = [
        ['Diablo - Devoted Herald', 'Diablo - Obedient Raven', ACTION, ITEM],
        ["Ursula - Eric's Bride", 'Ursula - Vanessa', SONG, ACTION],
        ['Li Shang - Valorous General', "Li Shang - General's Son", PLAIN, ITEM],
        ['Olaf - Carrot Enthusiast', 'Olaf - Friendly Snowman', ITEM, PLAIN],
        ['Aladdin - Brave Rescuer', 'Aladdin - Street Rat', PLACE, ITEM],
    ];

    it.each(SHIFTS)('%s onto %s, with %s and not with %s', async (name, onto, pays, wrong) => {
        const g = await Game.start();
        g.h.setInk(g.me.id, 0);
        const under = g.board(onto);
        fill(g, g.me, 1, wrong);
        const card = g.hand(name);
        const shift = () => g.h.turnManager.resolveAction({
            type: ActionType.PlayCard, playerId: g.me.id, cardId: card.instanceId, shiftTargetId: under.instanceId } as any);
        expect(canDo(g, card, ActionType.PlayCard)).toEqual([]);
        expect(await shift()).toBe(false);
        expect([card.zone, under.zone, g.me.hand.length]).toEqual([ZoneType.Hand, ZoneType.Play, 2]);

        const [, chosen] = fill(g, g.me, 2, pays);
        g.prefer.add(chosen.instanceId);
        expect(canDo(g, card, ActionType.PlayCard)).toHaveLength(1);
        expect(await shift()).toBe(true);
        expect([card.zone, chosen.zone, g.me.hand.length]).toEqual([ZoneType.Play, ZoneType.Discard, 2]);
        expect(card.meta!.shiftedUnder).toBe(under);
    });

    it.each(['Flotsam - Ursula\'s "Baby"', 'Jetsam - Ursula\'s Spy'])('Flotsam & Jetsam onto %s for 2 cards; not for 1, nor for itself', async onto => {
        const g = await Game.start();
        g.h.setInk(g.me.id, 0);
        const under = g.board(onto);
        const card = g.hand('Flotsam & Jetsam - Entangling Eels');
        fill(g, g.me, 1);
        const shift = () => g.h.turnManager.resolveAction({
            type: ActionType.PlayCard, playerId: g.me.id, cardId: card.instanceId, shiftTargetId: under.instanceId } as any);
        expect(canDo(g, card, ActionType.PlayCard)).toEqual([]);
        expect(await shift()).toBe(false);
        fill(g, g.me, 2);
        expect(canDo(g, card, ActionType.PlayCard)).toHaveLength(1);
        expect(await shift()).toBe(true);
        expect([card.zone, g.me.hand.length, g.me.discard.length]).toEqual([ZoneType.Play, 1, 2]);
    });

    it('Kronk doesn\'t stop a cost', async () => {
        const g = await Game.start();
        g.board(KRONK);
        const under = g.board('Diablo - Obedient Raven');
        const action = g.hand(ACTION);
        await g.play('Diablo - Devoted Herald', undefined, { shiftOnto: under });
        expect(action.zone).toBe(ZoneType.Discard);
    });

    it('Characters named X and Y are shifted onto either, for ink as well', async () => {
        const g = await Game.start();
        const tod = g.board('Tod - Clever Fox');
        const both = await g.play('Tod & Copper - Best of Friends', undefined, { shiftOnto: tod });
        expect(both.meta!.shiftedUnder).toBe(tod);
        await expect(g.play('Tod & Copper - Best of Friends', undefined, { shiftOnto: g.board(PLAIN) })).rejects.toThrow();
    });
});

describe('"May" and "or banish"', () => {
    it('Lose the Way: discarding keeps the exerted character from readying', async () => {
        for (const discards of [true, false]) {
            const g = await Game.start();
            const target = g.board(PLAIN, g.opp);
            const other = g.board(PLAIN, g.opp, { exerted: true });
            fill(g, g.me, 1);
            if (!discards) declines(g, g.me);
            await g.play('Lose the Way', target);
            expect([target.ready, g.me.hand.length]).toEqual([false, discards ? 0 : 1]);
            await g.pass();
            expect([target.ready, other.ready]).toEqual([!discards, true]);
            await g.pass();
            await g.pass();
            expect(target.ready).toBe(true);
        }
    });

    it('Rapunzel - Tower Defender: may discard; only then a character returns', async () => {
        const name = 'Rapunzel - Tower Defender';
        const g = await Game.start();
        const target = g.board(PLAIN, g.opp);
        g.prefer.add(target.instanceId);
        await g.play(name);
        expect(target.zone).toBe(ZoneType.Play); // nothing to discard
        fill(g, g.me, 2);
        await g.play(name);
        expect([target.zone, g.me.hand.length]).toEqual([ZoneType.Hand, 1]);
        const second = g.board(PLAIN, g.opp);
        declines(g, g.me);
        await g.play(name);
        expect([second.zone, g.me.hand.length]).toEqual([ZoneType.Play, 1]);
    });

    it.each([['option_0', 1, ZoneType.Play], ['option_1', 2, ZoneType.Discard]])('Megara: %s', async (option, left, zone) => {
        const g = await Game.start();
        fill(g, g.me, 2);
        g.prefer.add(option);
        const megara = await g.play('Megara - Captivating Cynic');
        expect([g.me.hand.length, megara.zone]).toEqual([left, zone]);
    });

    it('Megara with an empty hand is banished', async () => {
        const g = await Game.start();
        expect((await g.play('Megara - Captivating Cynic')).zone).toBe(ZoneType.Discard);
    });

    it('Meeko: only while exerted, at the end of your turn', async () => {
        const g = await Game.start();
        const [ready, exerted] = [false, true].map(state => g.board('Meeko - Skittish Scrounger', g.me, { exerted: state }));
        fill(g, g.me, 1);
        g.prefer.add('option_1');
        await g.pass();
        expect([ready.zone, exerted.zone, g.me.hand.length]).toEqual([ZoneType.Play, ZoneType.Discard, 1]);
    });

    it('Containment Unit: at the start of your turn', async () => {
        const g = await Game.start();
        const unit = g.board('Containment Unit');
        fill(g, g.me, 1);
        await g.pass();
        expect([unit.zone, g.me.discard.length]).toEqual([ZoneType.Play, 0]);
        await g.pass();
        expect([unit.zone, g.me.discard.length]).toEqual([ZoneType.Play, 1]);
        g.prefer.add('option_1');
        await g.pass();
        await g.pass();
        expect(unit.zone).toBe(ZoneType.Discard);
    });

    it('Jasmine - Fearless Princess: discards for Challenger +3', async () => {
        const g = await Game.start();
        const jasmine = g.board('Jasmine - Fearless Princess');
        expect(canDo(g, jasmine, ActionType.UseAbility)).toEqual([]);
        await expect(g.use(jasmine)).rejects.toThrow();
        fill(g, g.me, 1);
        expect(canDo(g, jasmine, ActionType.UseAbility)).toHaveLength(1);
        await g.use(jasmine);
        expect(g.me.hand).toHaveLength(0);
        const target = g.board('Maui - Demigod', g.opp, { exerted: true });
        await g.challenge(jasmine, target);
        expect(target.damage).toBe(jasmine.baseStrength! + 3);
    });

    it('Shere Khan - Fierce and Furious: 1 damage to himself, which can banish him', async () => {
        const g = await Game.start();
        const khan = g.board('Shere Khan - Fierce and Furious', g.me, { exerted: true });
        await g.use(khan);
        expect([khan.damage, khan.ready]).toEqual([1, true]);
        await expect(g.quest(khan)).rejects.toThrow();
        const weak = g.board('Shere Khan - Fierce and Furious', g.me, { exerted: true, damage: khan.willpower! - 1 });
        await g.use(weak);
        expect(weak.zone).toBe(ZoneType.Discard);
    });
});

describe('Nothing of the discard is dropped', () => {
    it('Scar: draws the ¤ of an Ally, then discards 2 and banishes them', async () => {
        const g = await Game.start();
        g.board('Scar - Finally King', g.me, { exerted: true });
        const ally = g.board('LeFou - Bumbler');
        g.h.turnManager.recalculateEffects();
        const strength = ally.strength!; // +1 from Scar
        fill(g, g.me, 2);
        await g.pass();
        expect([ally.zone, g.me.hand.length, g.me.discard.length]).toEqual([ZoneType.Discard, strength, 3]);
    });

    it.each(['declined', 'without an Ally', 'ready'])('Scar, %s: nothing', async why => {
        const g = await Game.start();
        g.board('Scar - Finally King', g.me, { exerted: why !== 'ready' });
        const other = g.board(why === 'without an Ally' ? PLAIN : 'LeFou - Bumbler');
        if (why === 'declined') declines(g, g.me);
        fill(g, g.me, 2);
        await g.pass();
        expect([other.zone, g.me.hand.length]).toEqual([ZoneType.Play, 2]);
    });

    it('The Queen - Conceited Ruler: a Princess or Queen character card for a character card', async () => {
        const g = await Game.start();
        g.board('The Queen - Conceited Ruler');
        const back = g.add(g.me, PLAIN, ZoneType.Discard);
        g.prefer.add(back.instanceId);
        fill(g, g.me, 1, WEAK);
        await g.pass();
        await g.pass();
        expect(back.zone).toBe(ZoneType.Discard); // no Princess or Queen to discard
        const princess = g.hand('Jasmine - Fearless Princess');
        await g.pass();
        await g.pass();
        expect([princess.zone, back.zone]).toEqual([ZoneType.Discard, ZoneType.Hand]);
    });

    it('Stitch - Experiment 626: plays himself from the discard, exerted, for a card with ◉', async () => {
        const g = await Game.start();
        const stitch = g.hand('Stitch - Experiment 626');
        await discardCards(g.h.turnManager as any, g.me, [stitch]); // straight from hand, never played
        g.h.setInk(g.me.id, 0);
        g.me.deck.length = 0;
        for (let i = 0; i < 5; i++) g.add(g.me, 'Ursula - Power Hungry', ZoneType.Deck).inkwell = false;
        g.hand(PLAIN).inkwell = false;
        await g.pass();
        await g.pass();
        expect([stitch.zone, g.me.discard.length]).toEqual([ZoneType.Discard, 1]);
        const inkable = g.hand(PLAIN);
        inkable.inkwell = true;
        await g.pass();
        await g.pass();
        expect([inkable.zone, stitch.zone, stitch.ready]).toEqual([ZoneType.Discard, ZoneType.Play, false]);
    });

    it('Angel: once per turn, a card for 2 damage', async () => {
        const g = await Game.start();
        const angel = g.board('Angel - Experiment 624');
        const target = g.board(PLAIN, g.opp);
        g.prefer.add(target.instanceId);
        await expect(g.use(angel)).rejects.toThrow();
        fill(g, g.me, 2);
        await g.use(angel);
        expect([target.damage, g.me.hand.length]).toEqual([2, 1]);
        await expect(g.use(angel)).rejects.toThrow();
    });

    it('Kronk - Meat Hut Cook: 1 ⬡ to draw, then discard', async () => {
        const g = await Game.start();
        const cook = g.board('Kronk - Meat Hut Cook');
        await g.use(cook);
        expect([g.me.hand.length, g.me.discard.length, g.me.inkwell.filter((c: any) => !c.ready).length]).toEqual([0, 1, 1]);
    });

    it.each([[WEAK, 2], [PLACE, 2], [PLAIN, 0], [ITEM, 0]])('Sprout with %s in hand: %i damage', async (name, damage) => {
        const g = await Game.start();
        const target = g.board(PLAIN, g.opp);
        g.prefer.add(target.instanceId);
        const card = g.hand(name);
        await g.play('Sprout - Experiment 509');
        expect([target.damage, card.zone]).toEqual([damage, damage ? ZoneType.Discard : ZoneType.Hand]);
    });

    it('Syndrome\'s Remote: banish it when a Robot is banished, for a new hand of 2', async () => {
        const g = await Game.start();
        const remote = g.board("Syndrome's Remote");
        fill(g, g.me, 4);
        const [robot, other] = [g.board('Baymax - Low Battery', g.opp), g.board(PLAIN, g.opp)];
        await (g.h.turnManager as any).banishCard(g.opp, other);
        expect([remote.zone, g.me.hand.length]).toEqual([ZoneType.Play, 4]);
        await (g.h.turnManager as any).banishCard(g.opp, robot);
        expect([remote.zone, g.me.hand.length, g.me.discard.length]).toEqual([ZoneType.Discard, 2, 5]);
    });

    it('Violet Parr: for herself and another Hero character of yours, nobody else', async () => {
        const g = await Game.start();
        await g.play('Violet Parr - Super Resilient');
        expect(g.me.discard).toHaveLength(1);
        await g.play(PLAIN);
        expect(g.me.discard).toHaveLength(1);
        await g.play('Taran - Pig Keeper');
        expect(g.me.discard).toHaveLength(2);
        await g.pass();
        await g.play('Taran - Pig Keeper');
        expect(g.me.discard).toHaveLength(2);
    });

    it('Taran - Magically Armed: up to 2 cards of one player\'s discard to the bottom of their deck', async () => {
        const g = await Game.start();
        const theirs = [0, 1, 2].map(() => g.add(g.opp, PLAIN, ZoneType.Discard));
        g.add(g.me, PLAIN, ZoneType.Discard);
        theirs.slice(1).forEach(c => g.prefer.add(c.instanceId));
        await g.play('Taran - Magically Armed');
        expect([g.opp.discard, g.me.discard.length]).toEqual([[theirs[0]], 1]);
        expect(new Set(g.opp.deck.slice(0, 2))).toEqual(new Set(theirs.slice(1)));
        declines(g, g.me);
        await g.play('Taran - Magically Armed');
        expect(g.opp.discard).toHaveLength(1);
    });

    it.each([0, 1, 3])('Goofy, banished with %i cards under him: that many discards', async count => {
        const g = await Game.start();
        const goofy = g.board('Goofy - Ghost of Jacob Marley');
        for (let i = 0; i < count; i++) await putCardUnder(g.h.turnManager as any, goofy, g.me.deck[g.me.deck.length - 1]);
        fill(g, g.opp, 4);
        await (g.h.turnManager as any).banishCard(g.me, goofy);
        expect(g.opp.hand).toHaveLength(4 - count);
    });

    it.each([PLACE, ITEM, WEAK, PLAIN])('Maleficent - Vexed Partygoer returns a character, item or location with cost 3 or less: %s', async name => {
        const g = await Game.start();
        const target = g.board(name, g.opp);
        g.prefer.add(target.instanceId);
        const maleficent = g.board('Maleficent - Vexed Partygoer');
        maleficent.cost = 9;
        fill(g, g.me, 1);
        await g.quest(maleficent);
        expect(target.zone).toBe(target.cost <= 3 ? ZoneType.Hand : ZoneType.Play);
    });

    it('Twin Fire: a card for 2 damage to another character', async () => {
        const g = await Game.start();
        const [a, b] = [g.board(PLAIN, g.opp), g.board(PLAIN, g.opp)];
        g.prefer.add(a.instanceId);
        fill(g, g.me, 2);
        await g.play('Twin Fire');
        expect([a.damage, b.damage, g.me.hand.length]).toEqual([2, 2, 1]);
        declines(g, g.me);
        await g.play('Twin Fire');
        expect([a.damage + b.damage, g.me.hand.length]).toEqual([6, 1]);
    });
});
