import { beforeEach, describe, expect, it, vi } from 'vitest';
import { executeResolveEffect } from '../../../engine/effects/resolve';
import { CardInstance, ZoneType } from '../../../engine/models';
import { Game, VANILLA } from './turn-history-game';

/**
 * Activated abilities check the conditions stored in the pre-gate formats, and their effects are one
 * resolution: a later effect sees what an earlier one chose or revealed.
 */
let g: Game;
beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    g = await Game.start();
});

const handSize = () => g.me.hand.length;
const inDiscard = (card: CardInstance) => g.me.discard.includes(card);
/** Choose these cards whenever a choice offers them. */
const choose = (...cards: CardInstance[]) => cards.forEach(c => g.prefer.add(c.instanceId));

describe('an unmet condition: the cost is paid and nothing happens', () => {
    it("Sleepy's Flute: a song played this turn", async () => {
        const unmet = g.board("Sleepy's Flute");
        await g.use(unmet);
        expect(unmet.ready).toBe(false);
        expect(g.me.lore).toBe(0);

        const met = g.board("Sleepy's Flute");
        await g.play('Friends on the Other Side');
        await g.use(met);
        expect(g.me.lore).toBe(1);
    });

    it('Peg: 3 other characters, not counting herself', async () => {
        const peg = g.board('Peg - Natural Performer');
        g.board(VANILLA);
        g.board(VANILLA);
        g.board("Sleepy's Flute"); // not a character
        await g.use(peg);
        expect(peg.ready).toBe(false);
        expect(handSize()).toBe(0);

        const another = g.board('Peg - Natural Performer'); // the first Peg is now the third other
        await g.use(another);
        expect(handSize()).toBe(1);
    });

    it('Yzma: fewer than 3 cards in hand', async () => {
        for (let i = 0; i < 3; i++) g.hand(VANILLA);
        const yzma = g.board('Yzma - Conniving Chemist');
        await g.use(yzma);
        expect(yzma.ready).toBe(false);
        expect(handSize()).toBe(3);

        g.me.hand.pop();
        await g.use(g.board('Yzma - Conniving Chemist'));
        expect(handSize()).toBe(3);
    });

    it("Beast's Mirror: no cards in hand", async () => {
        const held = g.hand(VANILLA);
        await g.use(g.board("Beast's Mirror"));
        expect(g.me.hand).toEqual([held]);

        g.me.hand.pop();
        await g.use(g.board("Beast's Mirror"));
        expect(handSize()).toBe(1);
    });

    it('an unknown condition refuses the ability or effect that carries it', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const source = g.board(VANILLA);
        const lore = { type: 'gain_lore', amount: 1, target: { type: 'self_player' } };
        const condition = { type: 'moon_is_full' };
        const resolve = (ability: any) => executeResolveEffect(g.h.turnManager, g.me, { type: 'activated', ...ability }, source);
        await resolve({ condition, effects: [lore] });
        await resolve({ effects: [{ ...lore, condition }] });
        expect(g.me.lore).toBe(0);
        await resolve({ effects: [lore] });
        expect(g.me.lore).toBe(1);
    });
});

describe('each effect has its own condition', () => {
    const lamp = async (...names: string[]) => {
        const small = g.board('Lilo - Making a Wish', g.opp);
        choose(small);
        for (const name of names) g.board(name);
        const item = g.board('The Lamp');
        await g.use(item);
        expect(inDiscard(item)).toBe(true);
        return { drew: handSize(), returned: g.opp.hand.includes(small) };
    };

    it('The Lamp: neither Jafar nor Genie', async () => {
        expect(await lamp()).toEqual({ drew: 0, returned: false });
    });
    it('The Lamp: only Jafar', async () => {
        expect(await lamp('Jafar - Wicked Sorcerer')).toEqual({ drew: 2, returned: false });
    });
    it('The Lamp: only Genie', async () => {
        expect(await lamp('Genie - On the Job')).toEqual({ drew: 0, returned: true });
    });
    it('The Lamp: both', async () => {
        expect(await lamp('Jafar - Wicked Sorcerer', 'Genie - On the Job')).toEqual({ drew: 2, returned: true });
    });

    it('Mystical Rose: moves damage only with a Belle in play', async () => {
        const hurt = g.board(VANILLA, g.me, { damage: 3 });
        const enemy = g.board(VANILLA, g.opp);
        choose(hurt, enemy);
        const unmet = g.board('Mystical Rose');
        await g.use(unmet);
        expect(inDiscard(unmet)).toBe(true);
        expect([hurt.damage, enemy.damage]).toEqual([3, 0]);

        g.board('Belle - Strange but Special');
        await g.use(g.board('Mystical Rose'));
        expect([hurt.damage, enemy.damage]).toEqual([0, 3]); // two separate choices
    });
});

describe('later effects see what earlier ones did', () => {
    const reveal = async (book: string, name: string) => {
        const card = g.add(g.me, name, ZoneType.Deck);
        const size = g.me.deck.length;
        await g.use(g.board(book));
        if (g.me.hand.includes(card)) return 'hand';
        expect(g.me.deck).toHaveLength(size);
        return g.me.deck[0] === card ? 'bottom' : 'elsewhere';
    };

    it('Big Book of Hunny: a Hunny card goes to hand, anything else to the bottom', async () => {
        expect(await reveal('Big Book of Hunny', VANILLA)).toBe('bottom');
        expect(await reveal('Big Book of Hunny', 'Rabbit - Hunny Paladin')).toBe('hand');
    });

    it('My Adventure Book: a non-character or a Kevin goes to hand, anything else to the bottom', async () => {
        expect(await reveal('My Adventure Book', VANILLA)).toBe('bottom');
        expect(await reveal('My Adventure Book', 'The Lamp')).toBe('hand');
        expect(await reveal('My Adventure Book', 'Kevin - Flightless Bird')).toBe('hand');
    });

    it.each(['Gold Coin', 'Shield of Virtue', 'The Sword of Shan-Yu'])("%s: the character it readied can't quest, others can", async name => {
        g.board(VANILLA); // The Sword of Shan-Yu: exerted to pay for it
        const readied = g.board(VANILLA, g.me, { exerted: true });
        const other = g.board(VANILLA);
        choose(readied);
        await g.use(g.board(name));
        expect(readied.ready).toBe(true);
        await expect(g.quest(readied)).rejects.toThrow();
        await g.quest(other);
    });

    it("Kristoff's Lute: plays the card it revealed", async () => {
        const card = g.add(g.me, VANILLA, ZoneType.Deck);
        await g.use(g.board("Kristoff's Lute"));
        expect(g.me.play).toContain(card);
    });

    it('Poisoned Apple: banishes a chosen Princess, exerts anyone else', async () => {
        const plain = g.board(VANILLA, g.opp);
        choose(plain);
        await g.use(g.board('Poisoned Apple'));
        expect(g.opp.play).toContain(plain);
        expect(plain.ready).toBe(false);

        g.prefer.clear();
        const princess = g.board('Belle - Strange but Special', g.opp);
        choose(princess);
        await g.use(g.board('Poisoned Apple'));
        expect(g.opp.discard).toContain(princess);
        expect(g.opp.play).toContain(plain);
    });
});

it('an effect that says "chosen" chooses again rather than reusing the previous choice', async () => {
    const first = g.board(VANILLA, g.opp);
    const second = g.board(VANILLA, g.opp);
    const asked = vi.spyOn(g.h.turnManager as any, 'requestChoice');
    const damage = { type: 'damage', amount: 1, target: { type: 'chosen_character' } };
    choose(first);
    const picks = [first, second];
    g.h.turnManager.registerChoiceHandler(g.me.id, async (choice: any) => ({
        requestId: choice.id, playerId: choice.playerId, selectedIds: [picks.shift()!.instanceId], timestamp: Date.now(),
    }) as any);
    await executeResolveEffect(g.h.turnManager, g.me, { type: 'activated', effects: [damage, damage] }, g.board(VANILLA));
    expect(asked).toHaveBeenCalledTimes(2);
    expect([first.damage, second.damage]).toEqual([1, 1]);
});
