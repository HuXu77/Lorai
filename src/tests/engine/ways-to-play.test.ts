import { beforeEach, describe, expect, it } from 'vitest';
import { Game, VANILLA } from './conditions/turn-history-game';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';
import { getValidActions } from '../../engine/ai/valid-actions';

/** Playing a card because an effect says so: for its cost, by shifting it or by singing it. */

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const STITCH = 'Stitch - New Dog', ROCK_STAR = 'Stitch - Rock Star'; // 6, Shift 4
const FRIENDS = 'Friends on the Other Side'; // a song with cost 3
const discard = (name: string) => g.add(g.me, name, ZoneType.Discard);
const top = (name: string) => g.add(g.me, name, ZoneType.Deck);
const readyInk = () => g.me.inkwell.filter((c: any) => c.ready).length;
const setReadyInk = (n: number) => g.me.inkwell.forEach((c: any, i: number) => { c.ready = i < n; });
const under = (card: CardInstance) => card.meta?.shiftedUnder;
const offered = (card: CardInstance) => g.asked.some(c => c.options?.some((o: any) => o.id === card.instanceId && o.valid !== false));
const wayAsked = () => g.asked.find(c => c.id.startsWith('way_to_play'));

describe('Metamorphosis shifts a character from the discard for free', () => {
    it('onto the character you choose; a character with nothing to go on can\'t be chosen', async () => {
        const [dog, other] = [g.board(STITCH), g.board(STITCH, g.me, { damage: 1 })];
        const [star, plain] = [discard(ROCK_STAR), discard(VANILLA)];
        g.answer = c => c.id.startsWith('way_to_play') ? [other.instanceId] : undefined;
        const ink = readyInk();
        await g.play('Metamorphosis');
        expect(offered(plain)).toBe(false);
        expect(under(star)).toBe(other);
        expect([star.damage, star.ready, dog.zone]).toEqual([1, true, ZoneType.Play]);
        expect(ink - readyInk()).toBe(3);
        expect(g.me.discard).not.toContain(star);
    });

    it('does nothing if there is no character to shift onto', async () => {
        const star = discard(ROCK_STAR);
        await g.play('Metamorphosis');
        expect(star.zone).toBe(ZoneType.Discard);
    });

    it('ignores a Shift cost paid with cards', async () => {
        const target = g.board('Diablo - Faithful Pet');
        const diablo = discard('Diablo - Devoted Herald'); // Shift: Discard an action card
        await g.play('Metamorphosis');
        expect(under(diablo)).toBe(target);
    });
});

describe('Syndrome - Out for Revenge: "play or shift … for free"', () => {
    for (const shifting of [true, false]) {
        it(shifting ? 'shifts the Robot' : 'plays the Robot', async () => {
            const v8 = g.board('Omnidroid - V.8');
            const v10 = discard('Omnidroid - V.10');
            const ink = readyInk();
            g.answer = c => c.id.startsWith('way_to_play') ? [shifting ? v8.instanceId : 'play'] : undefined;
            await g.quest(g.board('Syndrome - Out for Revenge'));
            expect(wayAsked().options).toHaveLength(2);
            expect(v10.zone).toBe(ZoneType.Play);
            expect(under(v10)).toBe(shifting ? v8 : undefined);
            expect(readyInk()).toBe(ink);
        });
    }
});

describe('Kristoff\'s Lute plays the top card as if it were in your hand', () => {
    it('so it can be shifted, for the Shift cost', async () => {
        const dog = g.board(STITCH);
        const star = top(ROCK_STAR);
        setReadyInk(6); // 2 for the Lute: 4 are enough for Shift, not for playing it
        await g.use(g.board("Kristoff's Lute"));
        expect(under(star)).toBe(dog);
        expect(readyInk()).toBe(0);
    });

    it('and a song can be sung', async () => {
        const singer = g.board('Stitch - Carefree Surfer');
        top(FRIENDS);
        setReadyInk(2);
        const hand = g.me.hand.length;
        await g.use(g.board("Kristoff's Lute"));
        expect(singer.ready).toBe(false);
        expect(g.me.hand.length).toBe(hand + 2);
    });

    it('but not by a character who can\'t sing alone', async () => {
        const meilin = g.board('Meilin Lee - Lead Vocalist');
        top(FRIENDS);
        setReadyInk(2);
        await g.use(g.board("Kristoff's Lute"));
        expect(g.h.turnManager.getSingingValue(meilin)).toBeGreaterThanOrEqual(3);
        expect(meilin.ready).toBe(true);
    });
});

it('The Black Cauldron: a character under it can be shifted when only that is affordable', async () => {
    const cauldron = g.board('The Black Cauldron');
    const dog = g.board(STITCH);
    const star = discard(ROCK_STAR);
    const useAbility = async (abilityIndex: number) => {
        cauldron.ready = true;
        await g.h.turnManager.resolveAction({ type: ActionType.UseAbility, playerId: g.me.id, cardId: cauldron.instanceId, abilityIndex });
    };
    await useAbility(0);
    setReadyInk(5);
    await useAbility(1);
    expect(under(star)).toBe(dog);
});

it('"play for free" without "shift" doesn\'t offer Shift (rule 6.1.7)', async () => {
    g.board(STITCH);
    const pete = g.board('Woody & Buzz Lightyear - Best Buddies');
    g.hand(STITCH);
    await g.quest(pete);
    expect(wayAsked()).toBeUndefined();
});

describe('singing goes by the printed cost of the song', () => {
    const canSing = (song: CardInstance, singer: CardInstance) => getValidActions(g.h.turnManager, g.me.id)
        .some(a => a.type === ActionType.SingSong && a.cardId === song.instanceId && a.singerId === singer.instanceId);

    it('a discount doesn\'t let a smaller character sing', async () => {
        const small = g.board(STITCH), big = g.board('Omnidroid - V.9');
        await g.use(g.board('Starlight Vial')); // the next action costs 2 less
        const song = g.hand(FRIENDS);
        expect(g.cost(song)).toBe(1);
        expect([canSing(song, small), canSing(song, big)]).toEqual([false, true]);
        await expect(g.play(FRIENDS, undefined, { singer: small })).rejects.toThrow();
        expect(small.ready).toBe(true);
        await g.play(FRIENDS, undefined, { singer: big });
    });

    it('nor does an increase stop one that is big enough', async () => {
        const singer = g.board('Omnidroid - V.9');
        singer.cost = 3;
        const original = g.h.turnManager.abilitySystem.getModifiedCost.bind(g.h.turnManager.abilitySystem);
        g.h.turnManager.abilitySystem.getModifiedCost = (card: any, player: any) => original(card, player) + 2;
        await g.play(FRIENDS, undefined, { singer });
        expect(singer.ready).toBe(false);
    });
});

describe('a target sent with an action card answers its first choice only', () => {
    it('Pouncing Practice: -2 ¤ for one character, Evasive for another', async () => {
        const mine = g.board(ROCK_STAR), theirs = g.board(ROCK_STAR, g.opp);
        const card = g.hand('Pouncing Practice');
        g.prefer.add(mine.instanceId);
        await g.h.turnManager.resolveAction({ type: ActionType.PlayCard, playerId: g.me.id, cardId: card.instanceId, targetId: theirs.instanceId });
        const { abilitySystem } = g.h.turnManager;
        expect([theirs, mine].map(c => abilitySystem.getModifiedStat(c, 'strength'))).toEqual([1, 3]);
        expect([theirs, mine].map(c => abilitySystem.getModifiedKeywords(c, g.me).includes('Evasive'))).toEqual([false, true]);
    });

    it('Undermine: a character named as the target isn\'t the opponent who discards', async () => {
        const [mine, card] = [g.board(STITCH), g.hand(VANILLA, g.opp)];
        await g.play('Undermine', mine);
        expect(card.zone).toBe(ZoneType.Discard);
        expect(g.h.turnManager.abilitySystem.getModifiedStat(mine, 'strength')).toBe(4);
    });

    it('Vicious Betrayal: "they" is still the one chosen', async () => {
        const theirs = g.board('Syndrome - Evil Inventor', g.opp);
        await g.play('Vicious Betrayal', theirs);
        expect(g.h.turnManager.abilitySystem.getModifiedStat(theirs, 'strength')).toBe(7);
    });
});

it('"until the start of your next turn" ends after your cards ready (rule 3.2.1)', async () => {
    const stitch = g.board(ROCK_STAR);
    await g.play('Stand Out', stitch); // +3 ¤
    await g.pass();
    const strength = () => g.h.turnManager.abilitySystem.getModifiedStat(stitch, 'strength');
    const seen: number[] = [];
    let ready = false;
    Object.defineProperty(stitch, 'ready', { get: () => ready, set: value => { seen.push(strength()); ready = value; } });
    await g.pass();
    expect(seen[0]).toBe(6);
    expect(strength()).toBe(3);
});
