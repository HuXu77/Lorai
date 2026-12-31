import { describe, it, expect, vi, afterEach } from 'vitest';
import { Game } from './conditions/turn-history-game';
import { CardInstance, ZoneType } from '../../engine/models';
import { GameEvent } from '../../engine/abilities/events';

/** Task 2.23a: discarding a whole hand, and discarding at random. */

const PLAIN = 'Virana - Fang Chief'; // no abilities, 5/5
const WEAK = 'Stitch - New Dog'; // no abilities, 2/2
const BIG = 'Maui - Demigod'; // no abilities, 8/8
const ACTION = 'Mosquito Bite';

const fill = (g: Game, player: any, count: number, name = PLAIN): CardInstance[] =>
    Array.from({ length: count }, () => g.hand(name, player));
const sizes = (g: Game) => [g.me.hand.length, g.opp.hand.length];
const zones = (cards: CardInstance[]) => cards.map(c => c.zone);
const countEvents = (g: Game) => {
    const seen: any[] = [];
    const system = g.h.turnManager.abilitySystem as any;
    const emit = system.emitEvent.bind(system);
    system.emitEvent = (event: any, context: any) => {
        if (event === GameEvent.CARD_DISCARDED) seen.push(context.card);
        return emit(event, context);
    };
    return seen;
};

afterEach(() => { vi.restoreAllMocks(); });

describe('Discarding a hand', () => {
    it('Bend to My Will: each opponent, not you, with one discard event per card', async () => {
        const g = await Game.start();
        fill(g, g.me, 2);
        const theirs = fill(g, g.opp, 3);
        const events = countEvents(g);
        await g.play('Bend to My Will');
        expect(sizes(g)).toEqual([2, 0]);
        expect(zones(theirs)).toEqual(Array(3).fill(ZoneType.Discard));
        expect(events).toEqual(theirs);
    });

    it('Shere Khan: your own hand', async () => {
        const g = await Game.start();
        fill(g, g.me, 2);
        fill(g, g.opp, 2);
        await g.play('Shere Khan - Infamous Tiger');
        expect(sizes(g)).toEqual([0, 2]);
    });

    it('Belle: the hand of the player who challenges her, and nobody\'s when another character is challenged', async () => {
        const g = await Game.start();
        const [belle, other] = [
            g.board('Belle - Hidden Archer', g.opp, { exerted: true }), g.board(BIG, g.opp, { exerted: true })];
        fill(g, g.me, 2);
        fill(g, g.opp, 2);
        await g.challenge(g.board(PLAIN), other);
        expect(sizes(g)).toEqual([2, 2]);
        await g.challenge(g.board(PLAIN), belle);
        expect(sizes(g)).toEqual([0, 2]);
    });
});

describe('Discarding at random', () => {
    it.each([[0, 1], [0.999, 0]])('Dangerous Plan draws 2, then discards one of your cards (random %f)', async (random) => {
        const g = await Game.start();
        fill(g, g.me, 1);
        fill(g, g.opp, 2);
        vi.spyOn(Math, 'random').mockReturnValue(random as number);
        const events = countEvents(g);
        await g.play('Dangerous Plan');
        expect(sizes(g)).toEqual([2, 2]);
        expect(events).toHaveLength(1);
    });

    it('any card can be the one discarded, not only the last', async () => {
        const discarded = new Set<number>();
        for (const random of [0, 0.4, 0.999]) {
            const g = await Game.start();
            const basil = g.board('Basil - Undercover Detective');
            const theirs = fill(g, g.opp, 3);
            const spy = vi.spyOn(Math, 'random').mockReturnValue(random);
            await g.quest(basil);
            spy.mockRestore();
            expect(sizes(g)).toEqual([0, 2]);
            discarded.add(theirs.findIndex(c => c.zone === ZoneType.Discard));
        }
        expect(discarded.size).toBeGreaterThan(1);
    });

    it.each(['mine', 'theirs'])('We Don\'t Talk About Bruno: the owner of the returned character discards (%s)', async (whose) => {
        const g = await Game.start();
        const mine = whose === 'mine';
        const [chosen, other] = [g.board(BIG, mine ? g.me : g.opp), g.board(BIG, g.opp)];
        fill(g, g.me, 2);
        fill(g, g.opp, 2);
        await g.play('We Don\'t Talk About Bruno', chosen);
        expect(sizes(g)).toEqual([2, 2]); // one returned, one discarded
        expect(chosen.zone).not.toBe(ZoneType.Play);
        expect(other.zone).toBe(ZoneType.Play); // only one character is returned
        expect((mine ? g.me : g.opp).discard.filter((c: any) => c.name !== 'We Don\'t Talk About Bruno')).toHaveLength(1);
    });

    it('Lady Tremaine: returns a damaged character, then each opponent discards', async () => {
        const g = await Game.start();
        const lady = g.board('Lady Tremaine - Bitterly Jealous');
        const [hurt, unhurt] = [g.board(BIG, g.me, { damage: 1 }), g.board(BIG, g.opp)];
        fill(g, g.opp, 2);
        g.prefer.add(unhurt.instanceId);
        await g.use(lady, hurt);
        expect([hurt.zone, unhurt.zone]).toEqual([ZoneType.Hand, ZoneType.Play]);
        expect(sizes(g)).toEqual([1, 1]);
    });

    it('Yzma: the owner of the character banished in a challenge takes it back and discards', async () => {
        const g = await Game.start();
        g.board('Yzma - Above It All');
        const victim = g.board(WEAK, g.opp, { exerted: true });
        fill(g, g.me, 2);
        fill(g, g.opp, 2);
        await g.challenge(g.board(BIG), victim);
        expect(victim.zone === ZoneType.Play).toBe(false);
        expect(sizes(g)).toEqual([2, 2]);
        expect(g.opp.discard).toHaveLength(1);
    });
});

describe('The Headless Horseman', () => {
    it.each([[ACTION, 4], [PLAIN, 0]])('each player draws 3 and discards 3; %s in hand', async (name, perPlayerDamage) => {
        const g = await Game.start();
        g.me.deck.length = 0;
        g.opp.deck.length = 0;
        for (let i = 0; i < 5; i++) { g.add(g.me, PLAIN, ZoneType.Deck); g.add(g.opp, PLAIN, ZoneType.Deck); }
        for (let i = 0; i < 3; i++) g.add(g.me, name as string, ZoneType.Deck);
        for (let i = 0; i < 3; i++) g.add(g.opp, PLAIN, ZoneType.Deck);
        const [mine, target] = [g.board(BIG), g.board(BIG, g.opp)];
        g.prefer.add(mine.instanceId);
        target.willpower = target.baseWillpower = 20;
        await g.play('The Headless Horseman - Cursed Rider');
        expect(sizes(g)).toEqual([0, 0]);
        const actions = [...g.me.discard, ...g.opp.discard].filter((c: any) => c.type === 'Action').length;
        expect(actions > 0).toBe(perPlayerDamage as number > 0);
        expect([mine.damage, target.damage]).toEqual([0, 2 * actions]);
    });
});
