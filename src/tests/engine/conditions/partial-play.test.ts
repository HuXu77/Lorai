import { describe, it, expect, beforeEach } from 'vitest';
import { ZoneType } from '../../../engine/models';
import { Game } from './turn-history-game';

/** Real cards, real actions: a clause governing part of an ability changes only that part. */
let g: Game;
beforeEach(async () => { g = await Game.start(); });

const FIVE = 'Winnie the Pooh - Hunny Wizard'; // 5/5, no abilities
const FOUR = 'Elsa - Queen Regent'; // 4/4, no abilities
const WEAK = 'Lilo - Making a Wish'; // cost 1, 1/1, no abilities
const CHEAP = 'Stitch - New Dog'; // cost 1, 2/2, no abilities
const TEN = 'Goofy - Knight for a Day'; // 10/10
const TOY = 'Woody - Waiting for a Friend'; // no abilities
const DETECTIVE = 'Basil - Perceptive Investigator'; // no abilities
const DARKWING = 'Darkwing Duck - Darkwolf Dog';

const strength = (card: any) => g.h.turnManager.abilitySystem.getModifiedStat(card, 'strength');
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('"X. If C, Y instead"', () => {
    const loreAtEndOfTurn = async (...board: string[]) => {
        g.board('Maximus - Team Champion');
        board.forEach(name => g.board(name));
        const before = g.me.lore;
        await g.pass();
        await settle();
        return g.me.lore - before;
    };
    it('Maximus - Team Champion: nothing without a 5 ¤ character', async () => {
        g.board(TEN, g.opp);
        expect(await loreAtEndOfTurn(FOUR)).toBe(0);
    });
    it('Maximus - Team Champion: 2 lore with a 5 ¤ character', async () => {
        expect(await loreAtEndOfTurn(FIVE)).toBe(2);
    });
    it('Maximus - Team Champion: 5 lore, not 7, with a 10 ¤ character', async () => {
        expect(await loreAtEndOfTurn(FIVE, TEN)).toBe(5);
    });

    it("Darkwing's Gas Device: -1 ¤, or -2 with your own Darkwing Duck in play", async () => {
        const target = g.board(FIVE, g.opp);
        g.board(DARKWING, g.opp);
        await g.use(g.board("Darkwing's Gas Device"), target);
        expect(strength(target)).toBe(4);

        const second = g.board(FIVE, g.opp);
        g.board(DARKWING);
        await g.use(g.board("Darkwing's Gas Device"), second);
        expect(strength(second)).toBe(3);
    });

    it('Helga Sinclair: 1 damage, or 2 once two cards went to your discard this turn', async () => {
        const target = g.board(FIVE, g.opp);
        g.prefer.add(target.instanceId);
        await g.play('Tangle');
        await g.quest(g.board('Helga Sinclair - Prepared for Anything'));
        expect(target.damage).toBe(1);

        await g.play('Tangle');
        await g.quest(g.board('Helga Sinclair - Prepared for Anything'));
        expect(target.damage).toBe(3);

        // Last turn's cards no longer count.
        await g.pass();
        await g.pass();
        await g.quest(g.board('Helga Sinclair - Prepared for Anything'));
        expect(target.damage).toBe(4);
    });
});

describe('"If C, X. Otherwise, Y"', () => {
    it('Pluto - Clever Cluefinder: one item to the top of the deck, or to hand with a Detective', async () => {
        const [first, second, third] = ['Dinglehopper', 'Dinglehopper', 'Dinglehopper']
            .map(name => g.add(g.me, name, ZoneType.Discard));
        g.prefer.add(first.instanceId);
        await g.use(g.board('Pluto - Clever Cluefinder'));
        expect(g.me.deck[g.me.deck.length - 1]).toBe(first); // the end of the array is the top
        expect(g.me.hand).toEqual([]);
        expect(g.me.discard).toEqual([second, third]);

        g.board(DETECTIVE);
        g.prefer.add(second.instanceId);
        await g.use(g.board('Pluto - Clever Cluefinder'));
        expect(g.me.hand).toEqual([second]);
        expect(g.me.discard).toEqual([third]);
        expect(g.me.deck[g.me.deck.length - 1]).toBe(first);
    });

    it('Beast - Tragic Hero: draws undamaged, gets +4 ¤ damaged', async () => {
        const healthy = g.board('Beast - Tragic Hero');
        await g.pass();
        const before = g.me.hand.length;
        await g.pass();
        await settle();
        expect(g.me.hand.length - before).toBe(2); // the turn's draw and Beast's
        expect(strength(healthy)).toBe(3);

        healthy.damage = 1;
        await g.pass();
        const later = g.me.hand.length;
        await g.pass();
        await settle();
        expect(g.me.hand.length - later).toBe(1);
        expect(strength(healthy)).toBe(7);
    });
});

describe('"X. If C, Y" adds Y to X', () => {
    const LUISA = 'Luisa Madrigal - Confident Climber';
    const climb = async (luisaDamage: number) => {
        const luisa = g.board(LUISA, g.me, { damage: luisaDamage });
        const friend = g.board(FIVE, g.me, { damage: 2 });
        const enemy = g.board(TEN, g.opp);
        g.prefer.add(friend.instanceId).add(enemy.instanceId);
        await g.use(luisa);
        return [luisa.damage, friend.damage, enemy.damage];
    };
    it('Luisa Madrigal: with fewer than 3 damage she only takes the 1', async () => {
        expect(await climb(1)).toEqual([2, 1, 0]);
    });
    it('Luisa Madrigal: the damage just moved counts, then all of it moves on', async () => {
        expect(await climb(2)).toEqual([0, 1, 3]);
    });

    it('Snowball Fight: the discard always happens, the lore only with an Evasive character', async () => {
        g.hand(WEAK, g.opp);
        g.hand(WEAK, g.opp);
        await g.play('Snowball Fight');
        expect([g.opp.hand.length, g.me.lore]).toEqual([1, 0]);
        g.board('Goofy - Daredevil');
        await g.play('Snowball Fight');
        expect([g.opp.hand.length, g.me.lore]).toEqual([0, 1]);
    });

    it('Salvage Operation: returns one item; lore only with a 4 ⛉ character', async () => {
        const items = [1, 2, 3].map(() => g.add(g.me, 'Dinglehopper', ZoneType.Discard));
        g.board(WEAK);
        await g.play('Salvage Operation');
        expect([g.me.hand.length, g.me.lore]).toEqual([1, 0]);
        g.board(FOUR);
        await g.play('Salvage Operation');
        expect([g.me.hand.length, g.me.lore]).toEqual([2, 1]);
        expect(items.filter(i => g.me.discard.includes(i))).toHaveLength(1);
    });
});

describe('"Choose one. If C, choose both instead"', () => {
    const play = async (name: string, inDiscard: string, inHand: string, mode: string) => {
        const discarded = g.add(g.me, inDiscard, ZoneType.Discard);
        const held = g.hand(inHand);
        g.prefer.add(mode).add(discarded.instanceId).add(held.instanceId);
        await g.play(name);
        return { returned: g.me.hand.includes(discarded), played: !g.me.hand.includes(held) };
    };
    const CASES = [
        ['Woody - Helping a Friend', WEAK, CHEAP],
        ['Buzz Lightyear - Providing Cover', 'Healing Glow', 'Tangle'],
    ];
    it.each(CASES)('%s: only the chosen mode without another Toy', async (name, inDiscard, inHand) => {
        g.board(TOY, g.opp);
        expect(await play(name, inDiscard, inHand, 'option_0')).toEqual({ returned: true, played: false });
    });
    it.each(CASES)('%s: the other mode can be chosen', async (name, inDiscard, inHand) => {
        expect(await play(name, inDiscard, inHand, 'option_1')).toEqual({ returned: false, played: true });
    });
    it.each(CASES)('%s: both with another Toy in play', async (name, inDiscard, inHand) => {
        g.board(TOY);
        g.h.turnManager.registerChoiceHandler(g.me.id, choice => {
            if ((choice as any).type === 'modal_choice') throw new Error('nothing to choose between');
            return (g as any).choose(choice);
        });
        expect(await play(name, inDiscard, inHand, 'none')).toEqual({ returned: true, played: true });
    });
    it('Woody only offers characters with cost 2 or less, and declining returns nothing', async () => {
        const cheap = g.add(g.me, WEAK, ZoneType.Discard);
        const dear = g.add(g.me, TEN, ZoneType.Discard);
        let offered: string[] = [];
        g.h.turnManager.registerChoiceHandler(g.me.id, async (choice: any) => {
            if (choice.type === 'modal_choice') return (g as any).choose(choice);
            offered = choice.options.map((o: any) => o.id);
            expect(choice.min).toBe(0);
            return { requestId: choice.id, playerId: choice.playerId, selectedIds: [], timestamp: 0 } as any;
        });
        g.prefer.add('option_0');
        await g.play('Woody - Helping a Friend');
        expect(offered).toEqual([cheap.instanceId]);
        expect(g.me.discard).toEqual([cheap, dear]);
    });
});

describe('moving damage names its own source and destination', () => {
    it('Nero - Fearsome Crocodile moves his own damage', async () => {
        const nero = g.board('Nero - Fearsome Crocodile', g.me, { damage: 2 });
        const friend = g.board(FIVE, g.me, { damage: 2 });
        const enemy = g.board(TEN, g.opp);
        await g.use(nero);
        expect([nero.damage, friend.damage, enemy.damage]).toEqual([1, 2, 1]);
    });
});
