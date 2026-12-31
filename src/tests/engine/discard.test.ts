import { describe, it, expect, vi, afterEach } from 'vitest';
import { Game } from './conditions/turn-history-game';
import { CardInstance, ZoneType } from '../../engine/models';
import { GameEvent } from '../../engine/abilities/events';

/** Roadmap 2.18: one way to discard (engine/effects/discard.ts), and the cards that change it. */

const PLAIN = 'Virana - Fang Chief'; // character, no abilities, cost 5
const WEAK = 'Stitch - New Dog'; // character, no abilities, cost 1
const ACTION = 'Mosquito Bite';
const ITEM = 'Pawpsicle';
const PLACE = 'Never Land - Mermaid Lagoon';
const KRONK = 'Kronk - Laid Back';
const MAGICA = 'Magica De Spell - Cruel Sorceress';
const SHERIFF = 'Sheriff of Nottingham - Corrupt Official';

const fill = (g: Game, player: any, count: number, name = PLAIN): CardInstance[] =>
    Array.from({ length: count }, () => g.hand(name, player));
const sizes = (g: Game) => [g.me.hand.length, g.opp.hand.length];

/** Who was asked to choose, and the cards discarded, with the discarding player's id. */
function watch(g: Game) {
    const asked: string[] = [];
    const discarded: any[] = [];
    const tm = g.h.turnManager as any;
    const [ask, emit] = [tm.requestChoice.bind(tm), tm.abilitySystem.emitEvent.bind(tm.abilitySystem)];
    tm.requestChoice = (request: any) => { asked.push(request.playerId); return ask(request); };
    tm.abilitySystem.emitEvent = (event: any, context: any) => {
        if (event === GameEvent.CARD_DISCARDED) discarded.push(context.card);
        return emit(event, context);
    };
    return { asked, discarded };
}

/** Answer yes/no questions with "no", and pick nothing where that is allowed. */
const decline = (g: Game) => {
    const answer = async (choice: any) => ({
        requestId: choice.id, playerId: choice.playerId, timestamp: 0,
        selectedIds: choice.type === 'yes_no' ? ['no'] : [],
    });
    for (const p of [g.me, g.opp]) g.h.turnManager.registerChoiceHandler(p.id, answer as any);
};

afterEach(() => { vi.restoreAllMocks(); });

describe('The player who discards chooses, and the discard is announced', () => {
    it.each([
        ['Entangling Magic', 1], // `discard`
        ['Sudden Chill', 1], // `opponent_discard_choice`
        ['You Have Forgotten Me', 2],
        ['Daisy Duck - Musketeer Spy', 1], // `opponent_choice_discard`
    ])('%s', async (name, count) => {
        const g = await Game.start();
        const theirs = fill(g, g.opp, 4);
        const chosen = theirs.slice(1, 1 + count); // neither the first card nor the last
        chosen.forEach(c => g.prefer.add(c.instanceId));
        const { asked, discarded } = watch(g);
        await g.play(name);
        expect(discarded).toEqual(chosen);
        expect(chosen.map(c => c.zone)).toEqual(chosen.map(() => ZoneType.Discard));
        expect(asked).toEqual([g.opp.id]); // one question, however many cards
        expect(sizes(g)).toEqual([0, 4 - count]);
    });

    it('The Sultan: "each Illumineer" is each opponent of whoever plays him', async () => {
        const g = await Game.start();
        const [, theirs] = [fill(g, g.me, 3), fill(g, g.opp, 3)[1]];
        g.prefer.add(theirs.instanceId);
        const { asked, discarded } = watch(g);
        await g.play('The Sultan - Spectral Ruler');
        expect(asked).toEqual([g.opp.id]);
        expect(discarded).toEqual([theirs]);
    });

    it('Baloo: each player, the active one first', async () => {
        const g = await Game.start();
        const [mine, theirs] = [fill(g, g.me, 3)[1], fill(g, g.opp, 3)[1]];
        ['option_1', mine.instanceId, theirs.instanceId].forEach(id => g.prefer.add(id));
        const { discarded } = watch(g);
        await g.play('Baloo - Carefree Bear');
        expect(discarded).toEqual([mine, theirs]);
    });

    it.each([[3, 1, [2, 1]], [1, 3, [1, 2]], [2, 2, [1, 1]]])(
        'Friar Tuck, hands of %i and %i: only the fullest hands', async (mine, theirs, left) => {
            const g = await Game.start();
            fill(g, g.me, mine);
            fill(g, g.opp, theirs);
            await g.play('Friar Tuck - Priest of Nottingham');
            expect(sizes(g)).toEqual(left);
        });

    it.each([['mode_0', 2], ['mode_1', 1]])('Lucifer: 2 cards or 1 action card (%s)', async (mode, count) => {
        const g = await Game.start();
        fill(g, g.opp, 3);
        const action = g.hand(ACTION, g.opp);
        g.prefer.add(mode);
        await g.play('Lucifer - Cunning Cat');
        expect(sizes(g)).toEqual([0, 4 - count]);
        expect(action.zone).toBe(count === 1 ? ZoneType.Discard : ZoneType.Hand);
    });

    it('"Whenever you discard a card" hears a discard that an opponent caused', async () => {
        const g = await Game.start();
        g.board(SHERIFF, g.opp);
        const mine = g.board(PLAIN);
        g.prefer.add(mine.instanceId).add('yes');
        fill(g, g.opp, 1);
        await g.play('Sudden Chill');
        expect(mine.damage).toBe(1);
    });

    it('A Whole New World announces every card', async () => {
        const g = await Game.start();
        const cards = [...fill(g, g.me, 2), ...fill(g, g.opp, 3)];
        const { discarded } = watch(g);
        await g.play('A Whole New World');
        expect(discarded).toEqual(cards);
        expect(sizes(g)).toEqual([7, 7]);
    });
});

describe('Kronk - Laid Back: "If an effect would cause you to discard, you don\'t discard"', () => {
    it.each(['Entangling Magic', 'Sudden Chill', 'You Have Forgotten Me', 'Bend to My Will', 'Daisy Duck - Musketeer Spy',
        'The Bare Necessities', 'Ursula - Deceiver', 'Lucifer - Cunning Cat'])('%s: nobody is asked', async name => {
        const g = await Game.start();
        g.board(KRONK, g.opp);
        [PLAIN, ACTION, ITEM, 'Let It Go'].forEach(card => g.hand(card, g.opp));
        const { asked, discarded } = watch(g);
        await g.play(name);
        expect(sizes(g)).toEqual([0, 4]);
        expect(discarded).toEqual([]);
        expect(asked).not.toContain(g.opp.id);
    });

    it('protects its player, not the other one', async () => {
        const g = await Game.start();
        g.board(KRONK);
        fill(g, g.me, 2);
        fill(g, g.opp, 2);
        await g.play('Sudden Chill');
        expect(sizes(g)).toEqual([2, 1]);
    });

    it('works on both players\' turns, and stops when he leaves play', async () => {
        const g = await Game.start();
        const kronk = g.board(KRONK);
        fill(g, g.me, 1);
        await g.play('Strike a Good Match'); // yours: "Draw 2 cards, then choose and discard a card"
        const held = g.me.hand.length;
        expect(held).toBe(3);
        await g.pass();
        await g.play('Sudden Chill');
        expect(g.me.hand.length).toBe(held);
        await (g.h.turnManager as any).banishCard(g.me, kronk);
        await g.play('Sudden Chill');
        expect(g.me.hand.length).toBe(held - 1);
    });

    it('the rest of the effect still happens: Strike a Good Match, A Whole New World', async () => {
        const g = await Game.start();
        g.board(KRONK);
        await g.play('Strike a Good Match');
        expect(g.me.hand).toHaveLength(2);
        await g.play('A Whole New World');
        expect(sizes(g)).toEqual([9, 7]);
    });

    it('does not count as having discarded', async () => {
        const g = await Game.start();
        g.board(KRONK);
        g.board(SHERIFF);
        const theirs = g.board(PLAIN, g.opp);
        await g.play('Strike a Good Match');
        expect(theirs.damage).toBe(0);
    });

    it('"discard a card TO …" is a cost, not an effect, so it is paid', async () => {
        const g = await Game.start();
        g.board(KRONK);
        fill(g, g.me, 2);
        await g.play('Giant Cobra - Ghostly Serpent');
        expect([g.me.hand.length, g.me.lore]).toEqual([1, 2]);
        await g.play('Doc - Bold Knight');
        expect(g.me.hand).toHaveLength(2);
        expect(g.me.discard).toHaveLength(2);
    });

    it('"If you do" after a prevented discard is not met: Hercules', async () => {
        const g = await Game.start();
        g.board(KRONK);
        g.add(g.me, PLAIN, ZoneType.Discard);
        fill(g, g.me, 2);
        await g.play('Hercules - Young Rescuer');
        expect([g.me.hand.length, g.me.discard.length]).toEqual([2, 1]);
    });
});

describe('Magica De Spell - Cruel Sorceress: the same, during opponents\' turns only', () => {
    it('an opponent\'s Sudden Chill does nothing; her player\'s own Strike a Good Match discards', async () => {
        const g = await Game.start();
        g.board(MAGICA);
        await g.play('Strike a Good Match');
        expect(g.me.hand).toHaveLength(1);
        await g.pass();
        await g.play('Sudden Chill');
        expect(g.me.hand).toHaveLength(1);
    });
});

describe('Cards that skipped their discard or their cost', () => {
    it('Doc: may discard the hand to draw 2', async () => {
        const g = await Game.start();
        const hand = fill(g, g.me, 3);
        await g.play('Doc - Bold Knight');
        expect(hand.map(c => c.zone)).toEqual(Array(3).fill(ZoneType.Discard));
        expect(g.me.hand).toHaveLength(2);
    });

    it('Doc, declined: nothing happens', async () => {
        const g = await Game.start();
        fill(g, g.me, 3);
        decline(g);
        await g.play('Doc - Bold Knight');
        expect(g.me.hand).toHaveLength(3);
    });

    it('You Broke My Smolder', async () => {
        const g = await Game.start();
        const hand = fill(g, g.me, 3);
        fill(g, g.opp, 1);
        await g.play('You Broke My Smolder');
        expect(hand.map(c => c.zone)).toEqual(Array(3).fill(ZoneType.Discard));
        expect(sizes(g)).toEqual([2, 1]);
    });

    it.each([['me', [3, 5]], ['opp', [2, 3]], ['both', [3, 3]], ['nobody', [2, 5]]])(
        'Beyond the Horizon, choosing %s', async (who, left) => {
            const g = await Game.start();
            fill(g, g.me, 2);
            fill(g, g.opp, 5);
            const ids = { me: [g.me.id], opp: [g.opp.id], both: [g.me.id, g.opp.id], nobody: [] }[who as 'me'];
            g.h.turnManager.registerChoiceHandler(g.me.id, async (choice: any) =>
                ({ requestId: choice.id, playerId: choice.playerId, selectedIds: ids, timestamp: 0 }) as any);
            await g.play('Beyond the Horizon');
            expect(sizes(g)).toEqual(left);
        });

    it('LeFou: banishes an item of yours, and can\'t be used without one', async () => {
        const g = await Game.start();
        g.opp.lore = 3;
        const lefou = g.board('LeFou - Cake Thief');
        g.board(ITEM, g.opp);
        await expect(g.use(lefou)).rejects.toThrow();
        const [, chosen] = [g.board(ITEM), g.board(ITEM)];
        g.prefer.add(chosen.instanceId);
        await g.use(lefou);
        expect([chosen.zone, g.me.play.length, g.me.lore, g.opp.lore]).toEqual([ZoneType.Discard, 2, 1, 2]);
    });

    it('Goldie O\'Gilt: a location card from any discard to the bottom of its player\'s deck, or no lore', async () => {
        const g = await Game.start();
        const [goldie, second] = [g.board("Goldie O'Gilt - Cunning Prospector"), g.board("Goldie O'Gilt - Cunning Prospector")];
        g.add(g.opp, PLAIN, ZoneType.Discard);
        await g.quest(goldie);
        const lore = goldie.lore!;
        expect(g.me.lore).toBe(lore);
        const place = g.add(g.opp, PLACE, ZoneType.Discard);
        await g.quest(second);
        expect(g.me.lore).toBe(2 * lore + 1);
        expect(g.opp.deck[0]).toBe(place);
    });

    it('Madam Mim: the discard is a cost', async () => {
        const g = await Game.start();
        const mim = g.board('Madam Mim - Truly Marvelous');
        await expect(g.use(mim)).rejects.toThrow();
        const [, chosen] = fill(g, g.me, 3);
        g.prefer.add(chosen.instanceId);
        await g.use(mim);
        expect([chosen.zone, g.me.hand.length, g.me.lore]).toEqual([ZoneType.Discard, 2, 1]);
    });

    it('The Wardrobe: an item card, nothing else', async () => {
        const g = await Game.start();
        const wardrobe = g.board('The Wardrobe - Perceptive Friend');
        fill(g, g.me, 2);
        await expect(g.use(wardrobe)).rejects.toThrow();
        const item = g.hand(ITEM);
        await g.use(wardrobe);
        expect([item.zone, g.me.hand.length]).toEqual([ZoneType.Discard, 4]);
    });

    it.each(['Triton - Discerning King', 'Mrs. Potts - Head Housekeeper', "Belle's Favorite Book",
        'Elsa - Fierce Protector', 'Rapunzel - Escaping the Tower'])('%s can\'t be used without paying a card', async name => {
        const g = await Game.start();
        g.board(PLAIN, g.opp);
        await expect(g.use(g.board(name))).rejects.toThrow();
    });

    it('Sapphire Chromicon is an item of yours itself', async () => {
        const g = await Game.start();
        const chromicon = g.board('Sapphire Chromicon');
        await g.use(chromicon);
        expect([chromicon.zone, g.me.lore]).toEqual([ZoneType.Discard, 2]);
    });

    it.each(['Maui - Whale', 'Shere Khan - Fierce and Furious'])('%s: readies, and can\'t quest after it', async name => {
        const g = await Game.start();
        const card = g.board(name, g.me, { exerted: true });
        await g.use(card);
        expect(card.ready).toBe(true);
        await expect(g.quest(card)).rejects.toThrow();
    });

    it('Monstro: readies, and can\'t quest after it', async () => {
        const g = await Game.start();
        const monstro = g.board('Monstro - Infamous Whale', g.me, { exerted: true });
        fill(g, g.me, 1);
        await g.use(monstro);
        expect([monstro.ready, g.me.hand.length]).toEqual([true, 0]);
        await expect(g.quest(monstro)).rejects.toThrow();
    });

    it('Hercules: discards the hand first, then returns a card', async () => {
        const g = await Game.start();
        fill(g, g.me, 3);
        await g.play('Hercules - Young Rescuer');
        expect([g.me.hand.length, g.me.discard.length]).toEqual([1, 2]);
    });

    it('Hercules, declined: nothing happens', async () => {
        const g = await Game.start();
        fill(g, g.me, 3);
        decline(g);
        await g.play('Hercules - Young Rescuer');
        expect([g.me.hand.length, g.me.discard.length]).toEqual([3, 0]);
    });
});

describe('"You may choose and discard a card to …"', () => {
    it('Calhoun: -3 ¤ until the start of your next turn', async () => {
        const g = await Game.start();
        const target = g.board(PLAIN, g.opp);
        g.prefer.add(target.instanceId);
        const strength = target.strength!;
        fill(g, g.me, 1);
        await g.play('Calhoun - Battle-Tested');
        expect([g.me.hand.length, target.strength]).toEqual([0, strength - 3]);
        await g.pass();
        expect(target.strength).toBe(strength - 3);
        await g.pass();
        expect(target.strength).toBe(strength);
    });

    it.each([
        ['Nana - Canine Caregiver', WEAK], ['Milo Thatch - Getting His Hands Dirty', PLAIN],
    ])('%s returns a character', async (name, target) => {
        const g = await Game.start();
        const theirs = g.board(target, g.opp);
        g.prefer.add(theirs.instanceId);
        fill(g, g.me, 1);
        await g.play(name);
        expect([g.me.hand.length, theirs.zone]).toEqual([0, ZoneType.Hand]);
    });

    it('Nana can\'t return one that costs more than 2', async () => {
        const g = await Game.start();
        const theirs = g.board(PLAIN, g.opp);
        fill(g, g.me, 1);
        await g.play('Nana - Canine Caregiver');
        expect(theirs.zone).toBe(ZoneType.Play);
    });

    it('David Xanatos: 2 damage, but not with an empty hand or when declined', async () => {
        const name = 'David Xanatos - Steel Clan Leader';
        const g = await Game.start();
        const theirs = g.board(PLAIN, g.opp);
        g.prefer.add(theirs.instanceId);
        await g.play(name);
        expect(theirs.damage).toBe(0);
        fill(g, g.me, 2);
        await g.play(name);
        expect([theirs.damage, g.me.hand.length]).toEqual([2, 1]);
        decline(g);
        await g.play(name);
        expect([theirs.damage, g.me.hand.length]).toEqual([2, 1]);
    });
});
