import { describe, it, expect } from 'vitest';
import { Game } from './conditions/turn-history-game';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';

/** Task 2.23a: damage counters, "can't quest", "can't be challenged", and what a character gains when chosen. */

const PLAIN = 'Virana - Fang Chief'; // no abilities, 5/5
const WEAK = 'Stitch - New Dog'; // no abilities, 2/2
const BIG = 'Maui - Demigod'; // no abilities, 8/8
const EVASIVE = 'Peter Pan - Never Landing';

const act = (g: Game, type: ActionType, card: CardInstance, target?: CardInstance): Promise<boolean> =>
    g.h.turnManager.resolveAction({ type, playerId: g.active.id, cardId: card.instanceId, targetId: target?.instanceId } as any);
const challenge = (g: Game, attacker: CardInstance, target: CardInstance) => act(g, ActionType.Challenge, attacker, target);
const resist = (g: Game, card: CardInstance) => {
    card.parsedEffects = [{ type: 'static', keyword: 'resist', value: 3, effects: [{ type: 'resist', amount: 3 }] }] as any;
    g.h.turnManager.recalculateEffects();
    expect(card.meta?.resist).toBe(3);
};

describe('"Put 1 damage counter on …"', () => {
    it('is not dealing damage: Resist does not reduce it', async () => {
        const g = await Game.start();
        const target = g.board(BIG, g.opp);
        resist(g, target);
        await g.play('Mosquito Bite', target);
        expect(target.damage).toBe(1);
    });

    it('can be lethal', async () => {
        const g = await Game.start();
        const target = g.board(WEAK, g.opp, { damage: 1 });
        await g.play('Mosquito Bite', target);
        expect(target.zone).toBe(ZoneType.Discard);
    });

    it.each([['yes', 1], ['no', 0]])('Dormouse: "you may" (%s)', async (answer, damage) => {
        const g = await Game.start();
        const target = g.board(BIG, g.opp);
        g.answer = () => answer === 'yes' ? [target.instanceId] : []; // declined by choosing nobody
        await g.play('Dormouse - Easily Agitated');
        expect(target.damage).toBe(damage);
    });

    it('Alice: each other character, of both players, but not herself', async () => {
        const g = await Game.start();
        const [alice, mine, theirs, weak] = [
            g.board('Alice - Clumsy as Can Be'), g.board(BIG), g.board(BIG, g.opp), g.board(WEAK, g.opp, { damage: 1 })];
        await g.quest(alice);
        expect([alice.damage, mine.damage, theirs.damage]).toEqual([0, 1, 1]);
        expect(weak.zone).toBe(ZoneType.Discard);
    });

    it('Malicious, Mean, and Scary: each opposing character', async () => {
        const g = await Game.start();
        const [mine, theirs] = [g.board(BIG), g.board(BIG, g.opp)];
        resist(g, theirs);
        await g.play('Malicious, Mean, and Scary');
        expect([mine.damage, theirs.damage]).toEqual([0, 1]);
    });

    it('Queen of Hearts: whenever another character is played', async () => {
        const g = await Game.start();
        const queen = g.board('Queen of Hearts - Unpredictable Bully');
        const played = await g.play(BIG);
        expect([queen.damage, played.damage]).toEqual([0, 1]);
    });

    it('Potion of Malice: then only damaged opposing characters gain Reckless', async () => {
        const g = await Game.start();
        const potion = g.board('Potion of Malice');
        const [mine, hurt, unhurt] = [g.board(BIG, g.me, { damage: 1 }), g.board(BIG, g.opp), g.board(BIG, g.opp)];
        await g.use(potion, hurt);
        expect([hurt.damage, unhurt.damage]).toEqual([1, 0]);
        potion.ready = true;
        const abilityIndex = potion.parsedEffects!.findIndex((e: any) => /Reckless/.test(e.rawText));
        await g.h.turnManager.resolveAction({
            type: ActionType.UseAbility, playerId: g.me.id, cardId: potion.instanceId, abilityIndex } as any);
        expect([mine, hurt, unhurt].map(c => !!c.keywords?.includes('Reckless'))).toEqual([false, true, false]);
        expect(potion.zone).toBe(ZoneType.Discard);
    });
});

describe('Bellwether, when challenged and banished', () => {
    it('puts a counter on each opposing character', async () => {
        const g = await Game.start();
        const bellwether = g.board('Bellwether - Master Manipulator', g.opp, { exerted: true });
        const [attacker, other, friend] = [g.board(BIG), g.board(BIG), g.board(BIG, g.opp)];
        await g.challenge(attacker, bellwether);
        expect(bellwether.zone).toBe(ZoneType.Discard);
        expect([other.damage, friend.damage]).toEqual([1, 0]);
    });

    it('but not when she is the one challenging, nor when another character is banished', async () => {
        const g = await Game.start();
        const bellwether = g.board('Bellwether - Master Manipulator');
        const [target, other, friend] = [g.board(BIG, g.opp, { exerted: true }), g.board(BIG, g.opp), g.board(WEAK, g.me, { exerted: true })];
        await g.challenge(bellwether, target);
        expect(bellwether.zone).toBe(ZoneType.Discard);
        expect(other.damage).toBe(0);

        const h = await Game.start();
        h.board('Bellwether - Master Manipulator', h.opp);
        const [victim, mine] = [h.board(WEAK, h.opp, { exerted: true }), h.board(BIG)];
        await h.challenge(h.board(BIG), victim);
        expect(victim.zone).toBe(ZoneType.Discard);
        expect(mine.damage).toBe(0);
        expect(friend.zone).toBe(ZoneType.Play);
    });
});

describe('"They can\'t quest for the rest of this turn"', () => {
    it.each([['On Your Feet! Now!', 1], ['Don\'t Let the Frostbite Bite', 0], ['Nothing We Won\'t Do', 0]])(
        '%s readies your characters, which then cannot quest until your next turn', async (name, damage) => {
            const g = await Game.start();
            const [mine, theirs] = [g.board(BIG, g.me, { exerted: true }), g.board(BIG, g.opp, { exerted: true })];
            await g.play(name as string);
            expect([mine.ready, theirs.ready]).toEqual([true, false]);
            expect([mine.damage, theirs.damage]).toEqual([damage, 0]);
            expect(await act(g, ActionType.Quest, mine)).toBe(false);
            expect(g.me.lore).toBe(0);
            await g.pass();
            await g.pass();
            expect(await act(g, ActionType.Quest, mine)).toBe(true);
        });
});

describe('"Can\'t be challenged until the start of your next turn"', () => {
    it('Safe and Sound protects one character of yours, for one turn', async () => {
        const g = await Game.start();
        const [safe, other, theirs, also] = [
            g.board(BIG, g.me, { exerted: true }), g.board(BIG, g.me, { exerted: true }), g.board(PLAIN, g.opp), g.board(PLAIN, g.opp)];
        await g.play('Safe and Sound', safe);
        await g.pass();
        expect(await challenge(g, theirs, safe)).toBe(false);
        expect(await challenge(g, theirs, other)).toBe(true);
        await g.pass();
        await g.pass();
        safe.ready = false;
        expect(await challenge(g, also, safe)).toBe(true);
    });

    it('Kanga protects another character, never herself', async () => {
        const g = await Game.start();
        const [kanga, other, theirs] = [
            g.board('Kanga - Nurturing Mother'), g.board(BIG, g.me, { exerted: true }), g.board(PLAIN, g.opp)];
        g.prefer = new Set([kanga.instanceId, theirs.instanceId]);
        await g.quest(kanga);
        await g.pass();
        expect(await challenge(g, theirs, other)).toBe(false);
        expect(await challenge(g, theirs, kanga)).toBe(true);
    });
});

describe('Chosen character gains …', () => {
    it('Angus: Alert, to challenge a character with Evasive this turn', async () => {
        for (const alert of [true, false]) {
            const g = await Game.start();
            const [mine, target] = [g.board(PLAIN), g.board(EVASIVE, g.opp, { exerted: true })];
            if (alert) await g.play('Angus - Mighty Horse', mine);
            expect(await challenge(g, mine, target)).toBe(alert);
        }
    });

    it('Arthur: Challenger +2, Resist +2 and challenging ready characters, all for the same character', async () => {
        const g = await Game.start();
        const [chosen, other, ready] = [g.board(PLAIN), g.board(PLAIN), g.board(BIG, g.opp)];
        ready.strength = ready.baseStrength = 4;
        await g.play('Arthur - King Victorious', chosen);
        expect(await challenge(g, other, ready)).toBe(false);
        expect(await challenge(g, chosen, ready)).toBe(true);
        expect([chosen.damage, ready.damage]).toEqual([4 - 2, 5 + 2]);
        await g.pass();
        expect(chosen.meta?.resist ?? 0).toBe(0);
    });

    it.each([['yes', ZoneType.Hand], ['no', ZoneType.Discard]])(
        'Bruno: the chosen character may return to hand when banished in a challenge (%s)', async (answer, zone) => {
            const g = await Game.start();
            const [chosen, other, target] = [g.board(WEAK), g.board(WEAK), g.board(BIG, g.opp, { exerted: true })];
            await g.play('Bruno Madrigal - Out of the Shadows', chosen);
            g.prefer.add(answer as string);
            await g.challenge(chosen, target);
            await g.challenge(other, target);
            expect([chosen.zone, other.zone]).toEqual([zone, ZoneType.Discard]);
        });

    it('Bruno: only this turn', async () => {
        const g = await Game.start();
        const [chosen, attacker] = [g.board(WEAK, g.me, { exerted: true }), g.board(BIG, g.opp)];
        await g.play('Bruno Madrigal - Out of the Shadows', chosen);
        await g.pass();
        await g.challenge(attacker, chosen);
        expect(chosen.zone).toBe(ZoneType.Discard);
    });
});

describe('Stitch - Rock Star', () => {
    const CHEAP = 'Stitch - New Dog', EXPENSIVE = PLAIN;

    it('exerts the character played to draw a card', async () => {
        const g = await Game.start();
        g.board('Stitch - Rock Star');
        const played = await g.play(CHEAP);
        expect([played.ready, g.me.hand.length]).toEqual([false, 1]);
    });

    it('does nothing when declined, or for a character that costs 3 or more', async () => {
        const g = await Game.start();
        g.board('Stitch - Rock Star');
        expect((await g.play(EXPENSIVE)).ready).toBe(true);
        g.prefer.add('no');
        expect((await g.play(CHEAP)).ready).toBe(true);
        expect(g.me.hand).toHaveLength(0);
    });

    it('does nothing for a character that is exerted already, or one an opponent plays', async () => {
        const g = await Game.start();
        g.board('Stitch - Rock Star');
        const exerted = await g.play('Sleepy - Nodding Off'); // costs 2, enters play exerted
        expect([exerted.ready, g.me.hand.length]).toEqual([false, 0]);
        await g.pass();
        const [mine, theirs] = [g.me.hand.length, g.opp.hand.length];
        expect((await g.play(CHEAP)).ready).toBe(true);
        expect([g.me.hand.length, g.opp.hand.length]).toEqual([mine, theirs]);
    });
});

describe('Prince Phillip - Swordsman of the Realm', () => {
    it.each([[1, true], [0, false]])('challenging a character with %i damage readies him: %s', async (damage, ready) => {
        const g = await Game.start();
        const phillip = g.board('Prince Phillip - Swordsman of the Realm');
        phillip.willpower = phillip.baseWillpower = 20;
        await g.challenge(phillip, g.board(BIG, g.opp, { exerted: true, damage }));
        expect(phillip.ready).toBe(ready);
    });

    it('not when another of your characters challenges one', async () => {
        const g = await Game.start();
        const phillip = g.board('Prince Phillip - Swordsman of the Realm', g.me, { exerted: true });
        await g.challenge(g.board(BIG), g.board(BIG, g.opp, { exerted: true, damage: 1 }));
        expect(phillip.ready).toBe(false);
    });
});
