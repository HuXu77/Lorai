import { beforeEach, describe, expect, it } from 'vitest';
import { CardInstance, ZoneType } from '../../engine/models';
import { putCardUnder } from '../../engine/effects/put-card-under';
import { Game } from './conditions/turn-history-game';

/**
 * "+1 ◊ for each …" gave a flat +1 on most cards, nothing on some, and the amounts of one-time
 * effects ("draw a card for each 1 lore lost this way") were a flat 1 as well.
 */

const PLAIN = 'Magic Broom - Lively Sweeper'; // Broom, 2 ¤, 4 ⛉, 1 ◊, no abilities
const ITEM = 'Dinglehopper';
const LOCATION = 'Pride Lands - Pride Rock';

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const stat = (card: CardInstance, name: 'strength' | 'willpower' | 'lore') => {
    g.h.turnManager.recalculateEffects();
    const written = (card as any)[name];
    expect(g.h.turnManager.abilitySystem.getModifiedStat(card, name), 'both ways to read a stat agree').toBe(Math.max(0, written));
    return written;
};
const under = (host: CardInstance) => putCardUnder(g.h.turnManager, host, g.me.deck[0]);

describe('"for each" on lasting effects', () => {
    // [card, stat, printed value, value once two of what it counts are there]
    it.each<[string, 'strength' | 'willpower' | 'lore', number, number, (card: CardInstance) => void]>([
        ['Tamatoa - So Shiny!', 'lore', 1, 3, () => { g.board(ITEM); g.board(ITEM); g.board(ITEM, g.opp); }],
        ['Tadashi Hamada - Baymax Inventor', 'willpower', 3, 5, () => { g.board(ITEM); g.board(ITEM); }],
        ['Jafar - Keeper of Secrets', 'strength', 0, 2, () => { g.hand(PLAIN); g.hand(PLAIN); g.hand(PLAIN, g.opp); }],
        ['Flynn Rider - His Own Biggest Fan', 'lore', 4, 2, () => { g.hand(PLAIN, g.opp); g.hand(PLAIN, g.opp); g.hand(PLAIN); }],
        ['Donald Duck - Not Again!', 'lore', 1, 3, card => { card.damage = 2; }],
        ['Robin Hood - Sneaky Sleuth', 'lore', 1, 3, () => {
            for (const damage of [1, 3, 0]) g.board(PLAIN, g.opp, { damage });
            g.board(PLAIN, g.me, { damage: 1 });
        }],
        ['Magic Broom - Brigade Commander', 'strength', 2, 6, () => { g.board(PLAIN); g.board(PLAIN); g.board(ITEM); }],
        ['Mr. Incredible - Super Strong', 'strength', 6, 10, () => { g.board(PLAIN); g.board(PLAIN); g.board(PLAIN, g.opp); }],
        ['Mickey Mouse - Stalwart Explorer', 'strength', 3, 5, () => { g.board(LOCATION); g.board(LOCATION); }],
        ['Genie - Magical Researcher', 'lore', 1, 3, card => { under(card); under(card); }],
        ['Scrooge\'s Counting House - Ebenezer\'s Office', 'willpower', 4, 6, card => { under(card); under(card); }],
        // Itself is Amethyst and Sapphire, so it starts at 2
        ['Winnie the Pooh & Piglet - Hunny Mages', 'lore', 2, 4, () => { g.board('Donald Duck - Not Again!'); g.board('Snow White - Fair-Hearted'); }],
        ['John Silver - Greedy Treasure Seeker', 'lore', 1, 3, () => { g.board(LOCATION); g.board(LOCATION); }],
    ])('%s: %s', (name, which, before, after, addTwo) => {
        const card = g.board(name);
        expect(stat(card, which)).toBe(before);
        addTwo(card);
        expect(stat(card, which)).toBe(after);
    });

    it('goes down again', async () => {
        const broom = g.board('Magic Broom - Brigade Commander');
        const other = g.board(PLAIN, g.me, { damage: 3 });
        expect(stat(broom, 'strength')).toBe(4);
        await g.challenge(other, g.board(PLAIN, g.opp, { exerted: true }));
        expect(other.zone).toBe(ZoneType.Discard);
        expect(stat(broom, 'strength')).toBe(2);
    });

    it('Snow White and John Silver gain Resist for each', async () => {
        const resist = (card: CardInstance) => g.h.turnManager.abilitySystem.getModifiedResist(card, g.me);
        const snow = g.board('Snow White - Fair-Hearted');
        const silver = g.board('John Silver - Greedy Treasure Seeker');
        expect([resist(snow), resist(silver)]).toEqual([0, 0]);
        g.board('Simba - Pride Protector');
        g.board('Arthur - King Victorious');
        g.board(LOCATION);
        g.board(LOCATION);
        const knights = g.me.play.filter((c: any) => c !== snow && c.subtypes?.includes('Knight')).length;
        expect([resist(snow), resist(silver)]).toEqual([knights, 2]);
    });
});

describe('locations', () => {
    it('White Agony Plains gives 1 lore for each character there', async () => {
        const plains = g.board('White Agony Plains - Golden Lagoon');
        for (const character of [g.board(PLAIN), g.board(PLAIN)]) await g.move(character, plains);
        g.board(PLAIN);
        expect(stat(plains, 'lore')).toBe(2);
        const before = g.me.lore;
        await g.pass();
        await g.pass();
        expect(g.me.lore - before).toBe(2);
    });

    it('Illuminary Tunnels counts your other locations, while you have a character there', async () => {
        const tunnels = g.board('Illuminary Tunnels - Linked Caverns');
        g.board(LOCATION);
        g.board(LOCATION);
        expect(stat(tunnels, 'lore')).toBe(1);
        await g.move(g.board(PLAIN), tunnels);
        expect(stat(tunnels, 'lore')).toBe(3);
    });

    it('Fix-It Felix gives your locations +2 ⛉, until he leaves', async () => {
        const mine = g.board(LOCATION);
        const theirs = g.board(LOCATION, g.opp);
        const felix = g.board('Fix-It Felix, Jr. - Niceland Steward', g.me, { damage: 4 });
        expect([stat(mine, 'willpower'), stat(theirs, 'willpower'), stat(felix, 'willpower')]).toEqual([9, 7, 5]);
        await g.challenge(felix, g.board(PLAIN, g.opp, { exerted: true }));
        expect(felix.zone).toBe(ZoneType.Discard);
        expect(stat(mine, 'willpower')).toBe(7);
    });
});

it('Li Shang gives +1 ◊ to your characters with 4 ¤ or more only', () => {
    const shang = g.board('Li Shang - Valorous General'); // 3 ¤
    const strong = g.board('Beast - Hardheaded'); // 4 ¤, 2 ◊
    const theirs = g.board('Beast - Hardheaded', g.opp);
    expect([shang, strong, theirs].map(c => stat(c, 'lore'))).toEqual([1, 3, 2]);
});

describe('amounts of one-time effects', () => {
    const drawn = async (act: () => Promise<any>) => {
        const before = g.me.deck.length;
        await act();
        return before - g.me.deck.length;
    };

    it.each([[5, 1], [0, 0]])('Ursula and Scrooge draw for the lore lost: opponent on %i', async (lore, cards) => {
        g.opp.lore = lore;
        expect(await drawn(() => g.play('Ursula - Power Hungry'))).toBe(cards);
        g.opp.lore = lore;
        const scrooge = g.board('Scrooge McDuck - Ebenezer Scrooge');
        expect(await drawn(() => g.quest(scrooge))).toBe(cards);
    });

    it.each([
        ['The Sword Released', 5, 1], ['The Sword Released', 0, 0],
        ['Flotilla - Coconut Armada', 5, 1], ['Flotilla - Coconut Armada', 0, 0],
    ])('%s: opponent on %i lore', async (name, lore, gained) => {
        const card = g.board(name);
        const character = g.board(PLAIN);
        if (card.type === 'Location') await g.move(character, card);
        await g.pass();
        g.opp.lore = lore;
        const before = g.me.lore;
        await g.pass();
        expect([g.opp.lore, g.me.lore - before]).toEqual([lore - gained, gained]);
    });

    it('Pack Tactics counts the damaged characters opponents have', async () => {
        for (const damage of [1, 2, 0]) g.board(PLAIN, g.opp, { damage });
        await g.play('Pack Tactics');
        expect(g.me.lore).toBe(2);
    });

    it('Light the Fuse deals 1 for each of your exerted characters, to any character', async () => {
        for (const exerted of [true, true, false]) g.board(PLAIN, g.me, { exerted });
        const target = g.board(PLAIN, g.opp);
        await g.play('Light the Fuse', target);
        expect(target.damage).toBe(2);
    });

    it('Ohana Means Family draws for the damage removed', async () => {
        const hurt = g.board(PLAIN, g.me, { damage: 3 });
        expect(await drawn(() => g.play('Ohana Means Family', hurt))).toBe(3);
        expect(hurt.damage).toBe(0);
    });

    it('Sword in the Stone looks at the damage on the chosen character', async () => {
        const sword = g.board('Sword in the Stone');
        const hurt = g.board(PLAIN, g.me, { damage: 3 });
        await g.use(sword, hurt);
        expect(stat(hurt, 'strength')).toBe(5);
        await g.pass();
        expect(stat(hurt, 'strength')).toBe(2);
    });

    it('Triton\'s Trident counts your hand', async () => {
        const target = g.board(PLAIN);
        const trident = g.board('Triton\'s Trident');
        for (let i = 0; i < 3; i++) g.hand(PLAIN);
        const cards = g.me.hand.length;
        await g.use(trident, target);
        expect(stat(target, 'strength')).toBe(2 + cards);
    });

    it('Ranger Team-Up adds the character\'s own ⛉', async () => {
        const target = g.board(PLAIN);
        await g.play('Ranger Team-Up', target);
        expect(stat(target, 'strength')).toBe(6);
        await g.pass();
        expect(stat(target, 'strength')).toBe(2);
    });
});

it('Mystical Rose gives Beast +2 ◊ this turn, and moves damage only with Belle in play', async () => {
    const beast = g.board('Beast - Hardheaded', g.me, { damage: 2 });
    const other = g.board(PLAIN);
    const theirs = g.board(PLAIN, g.opp);
    await g.use(g.board('Mystical Rose'), beast);
    expect([stat(beast, 'lore'), stat(other, 'lore'), beast.damage, theirs.damage]).toEqual([4, 1, 2, 0]);
    await g.pass();
    expect(stat(beast, 'lore')).toBe(2);
    await g.pass();
    g.board('Belle - Strange but Special');
    g.prefer = new Set([beast.instanceId, theirs.instanceId]);
    await g.use(g.board('Mystical Rose'));
    expect([stat(beast, 'lore'), beast.damage, theirs.damage]).toEqual([4, 0, 2]);
});
