import { describe, expect, it } from 'vitest';
import { Game } from '../conditions/turn-history-game';

/**
 * "During an opponent's turn, when/whenever …". `me` always has the turn, so a card on `opp`'s board
 * sees an opponent's turn and the same card on my board sees its own.
 */
const BANISH = 'Dragon Fire'; // banish chosen character
const ALLY = 'Pumbaa - Friendly Warthog'; // Ally, 3 ¤ 5 ⛉
const PLAIN = 'Mickey Mouse - True Friend'; // Hero
const ILLUSION = 'Abu - Cheeky Phantasm'; // Ally, Illusion
const FLOODBORN = 'Li Shang - Valiant Leader';

describe('"During an opponent\'s turn, whenever one of your … characters is banished"', () => {
    it.each([
        { card: 'Hades - Lord of the Dead', victim: PLAIN, lore: 2 },
        { card: 'Vinnie - Green Pigeon', victim: PLAIN, lore: 1 },
        { card: 'Tramp - Dapper Rascal', victim: PLAIN, hand: 1 },
        { card: 'Tramp - Dapper Rascal', victim: 'itself', hand: 1 },
        { card: 'Scar - Created by the Vine', victim: FLOODBORN, wrong: PLAIN, hand: 1 },
        { card: 'Rex - Protective Dinosaur', victim: 'itself', wrong: PLAIN, lore: 1 },
        { card: 'Hades - Lord of the Dead', victim: null, wrong: 'itself' },
        { card: 'Vinnie - Green Pigeon', victim: null, wrong: 'itself' },
    ])('$card: $victim, not $wrong', async ({ card, victim, wrong, lore = 0, hand = 0 }) => {
        const run = async (owner: 'me' | 'opp', name: string, victimOwner = owner) => {
            const g = await Game.start();
            const source = g.board(card, g[owner]);
            const target = name === 'itself' ? source : g.board(name, g[victimOwner]);
            const before = { lore: g[owner].lore, hand: g[owner].hand.length };
            await g.play(BANISH, target);
            expect(g[victimOwner].discard).toContain(target);
            return [g[owner].lore - before.lore, g[owner].hand.length - before.hand];
        };
        if (victim) {
            expect(await run('opp', victim), 'on an opponent\'s turn').toEqual([lore, hand]);
            expect(await run('me', victim), 'on its owner\'s turn').toEqual([0, 0]);
        }
        if (victim && victim !== 'itself') expect(await run('opp', victim, 'me'), 'not their character').toEqual([0, 0]);
        if (wrong) expect(await run('opp', wrong), 'the wrong card').toEqual([0, 0]);
    });

    it('stops once the card itself has left play', async () => {
        const g = await Game.start();
        const hades = g.board('Hades - Lord of the Dead', g.opp);
        const other = g.board(PLAIN, g.opp);
        await g.play(BANISH, hades);
        await g.play(BANISH, other);
        expect(g.opp.lore).toBe(0);
    });

    it('fires once for each character, in a challenge too', async () => {
        const g = await Game.start();
        g.board('Hades - Lord of the Dead', g.opp);
        const [a, b] = [g.board(PLAIN, g.opp, { exerted: true }), g.board(PLAIN, g.opp)];
        await g.challenge(g.board('Mickey Mouse - Brave Little Tailor'), a);
        expect(g.opp.lore).toBe(2);
        await g.play(BANISH, b);
        expect(g.opp.lore).toBe(4);
    });

    it('Jafar - Newly Crowned returns that Illusion', async () => {
        for (const [owner, name, back] of [['opp', ILLUSION, true], ['me', ILLUSION, false], ['opp', PLAIN, false]] as const) {
            const g = await Game.start();
            g.board('Jafar - Newly Crowned', g[owner]);
            const target = g.board(name, g[owner]);
            await g.play(BANISH, target);
            expect(g[owner].hand.includes(target), `${owner} ${name}`).toBe(back);
            expect(g[owner].discard.includes(target)).toBe(!back);
        }
    });

    it.each([
        ['The Vine - Towering Stalk', FLOODBORN, 1],
        ['Bagheera - Guardian Jaguar', 'itself', 2],
    ])('%s damages each opposing character', async (card, victim, amount) => {
        for (const [owner, name, dealt] of [['opp', victim, amount], ['me', victim, 0], ['opp', PLAIN, 0]] as const) {
            const g = await Game.start();
            const source = g.board(card, g[owner]);
            const target = name === 'itself' ? source : g.board(name, g[owner]);
            const mine = [g.board(ALLY, g[owner])];
            const opposing = [g.board(ALLY, g[owner === 'me' ? 'opp' : 'me']), g.board(PLAIN, g[owner === 'me' ? 'opp' : 'me'])];
            await g.play(BANISH, target);
            expect(opposing.map(c => c.damage), `${owner} ${name}`).toEqual([dealt, dealt]);
            expect(mine[0].damage).toBe(0);
        }
    });
});

describe('other events on an opponent\'s turn', () => {
    it('Maid Marian - Badminton Ace answers damage to an Ally', async () => {
        for (const [owner, name, dealt] of [['opp', ALLY, 1], ['me', ALLY, 0], ['opp', PLAIN, 0]] as const) {
            const g = await Game.start();
            const foe = owner === 'opp' ? 'me' : 'opp';
            g.board('Maid Marian - Badminton Ace', g[owner]);
            const target = g.board(name, g[owner]);
            const opposing = g.board(ALLY, g[foe]);
            g.prefer.add(opposing.instanceId);
            await g.play('Fire the Cannons!', target);
            expect(target.damage).toBe(2);
            expect(opposing.damage, `${owner} ${name}`).toBe(dealt);
        }
    });

    it('Snow White - Merry as the Morning returns only when banished in a challenge', async () => {
        const g = await Game.start();
        const snow = g.board('Snow White - Merry as the Morning', g.opp, { exerted: true });
        await g.challenge(g.board('Mickey Mouse - Brave Little Tailor'), snow);
        expect(g.opp.hand).toContain(snow);
        expect(g.opp.discard).not.toContain(snow);

        const effect = await Game.start();
        const banished = effect.board('Snow White - Merry as the Morning', effect.opp);
        await effect.play(BANISH, banished);
        expect(effect.opp.discard).toContain(banished);

        // Her own turn: she challenges and loses.
        const own = await Game.start();
        const attacker = own.board('Snow White - Merry as the Morning');
        await own.challenge(attacker, own.board(ILLUSION, own.opp, { exerted: true }));
        expect(own.me.discard).toContain(attacker);
    });

    it('Hundred Acre Island - Pooh\'s Home counts characters banished while there', async () => {
        for (const [owner, here, lore] of [['opp', true, 1], ['opp', false, 0], ['me', true, 0]] as const) {
            const g = await Game.start();
            const island = g.board('Hundred Acre Island - Pooh\'s Home', g[owner]);
            const target = g.board(PLAIN, g[owner]);
            if (here) target.locationId = island.instanceId;
            await g.play(BANISH, target);
            expect(g[owner].lore, `${owner} here=${here}`).toBe(lore);
        }
    });

    it('Tadashi Hamada puts the top card of the deck and himself into the inkwell', async () => {
        for (const [owner, inked] of [['opp', 1], ['me', 0]] as const) {
            const g = await Game.start();
            const tadashi = g.board('Tadashi Hamada - Gifted Roboticist', g[owner]);
            const top = g[owner].deck[g[owner].deck.length - 1];
            await g.play(BANISH, tadashi);
            expect(g[owner].inkwell.filter((c: any) => c === top)).toHaveLength(inked);
            if (inked) expect(top.ready).toBe(true);
            expect(g[owner].inkwell.includes(tadashi)).toBe(!!inked);
            expect(g[owner].discard.includes(tadashi)).toBe(!inked);
        }
    });

    it('Donald Duck - Fred Honeywell draws a card for each card that was under them', async () => {
        for (const [owner, under, drawn] of [['opp', 2, 2], ['opp', 0, 0], ['me', 2, 0]] as const) {
            const g = await Game.start();
            g.board('Donald Duck - Fred Honeywell', g[owner]);
            const target = g.board(PLAIN, g[owner]);
            target.meta = { ...target.meta, cardsUnder: g[owner].deck.splice(0, under) } as any;
            const before = g[owner].hand.length;
            await g.play(BANISH, target);
            expect(g[owner].hand.length - before, `${owner} ${under} under`).toBe(drawn);
        }
    });

    it('Emerald Chromicon may return a character', async () => {
        for (const [owner, returned] of [['opp', true], ['me', false]] as const) {
            const g = await Game.start();
            g.board('Emerald Chromicon', g[owner]);
            const target = g.board(PLAIN, g[owner]);
            const bystander = g.board(ALLY);
            g.prefer.add(bystander.instanceId);
            await g.play(BANISH, target);
            expect(g.me.hand.includes(bystander), owner).toBe(returned);
        }
    });
});
