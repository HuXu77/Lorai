import { describe, it, expect } from 'vitest';
import { Game, VANILLA } from './conditions/turn-history-game';
import { ActionType, ZoneType } from '../../engine/models';

/** Task 2.23a: "put … into your inkwell" was parsed to effect types nothing carried out. */

const FRAGILE = 'Mickey Mouse - Brave Little Tailor'; // 5 strength: banishes any of the characters below

describe('"When this character is banished, you may put this card into your inkwell facedown and exerted"', () => {
    const CARDS = [
        'Gramma Tala - Storyteller', 'James - Role Model', 'Rufus - Orphanage Cat', 'Iduna - Caring Mother',
        'Ludwig Von Drake - All-Around Expert', 'Ichabod Crane - Scared Out of His Mind',
        'Ellie Fredricksen - Adventure Partner',
    ];

    it.each(CARDS)('%s goes to its owner\'s inkwell, exerted', async (name) => {
        const g = await Game.start();
        const card = g.board(name, g.opp, { exerted: true, damage: 1 });
        await g.challenge(g.board(FRAGILE), card);
        expect(card.zone).toBe(ZoneType.Inkwell);
        expect(card.ready).toBe(false);
        expect(g.opp.inkwell).toContain(card);
    });

    it('stays in the discard when they say no', async () => {
        const g = await Game.start();
        g.prefer.add('no');
        const card = g.board('James - Role Model', g.opp, { exerted: true, damage: 1 });
        await g.challenge(g.board(FRAGILE), card);
        expect(card.zone).toBe(ZoneType.Discard);
    });

    it('does nothing when another character is banished', async () => {
        const g = await Game.start();
        const james = g.board('James - Role Model', g.opp);
        const other = g.board('Tinker Bell - Peter Pan\'s Ally', g.opp, { exerted: true });
        await g.challenge(g.board(FRAGILE), other);
        expect(other.zone).toBe(ZoneType.Discard);
        expect(james.zone).toBe(ZoneType.Play);
    });
});

describe('"you may put that card into your inkwell"', () => {
    const PUPPY = 'Patch - Intimidating Pup';

    it('Pepper: one of your Puppy characters', async () => {
        const g = await Game.start();
        g.board('Pepper - Quick-Thinking Puppy', g.opp);
        const puppy = g.board(PUPPY, g.opp, { exerted: true });
        await g.challenge(g.board(FRAGILE), puppy);
        expect(puppy.zone).toBe(ZoneType.Inkwell);
        expect(puppy.ready).toBe(false);
    });

    it('Pepper: not another character, nor an opponent\'s Puppy, nor when declined', async () => {
        for (const [name, pepperOwner, answer] of [
            ['Tinker Bell - Peter Pan\'s Ally', 'opp', 'yes'], [PUPPY, 'me', 'yes'], [PUPPY, 'opp', 'no'],
        ] as const) {
            const g = await Game.start();
            g.prefer.add(answer);
            g.board('Pepper - Quick-Thinking Puppy', g[pepperOwner]);
            const card = g.board(name, g.opp, { exerted: true });
            await g.challenge(g.board(FRAGILE), card);
            expect(card.zone).toBe(ZoneType.Discard);
        }
    });

    it('Triton: one of your locations, not a character', async () => {
        const g = await Game.start();
        g.board('Triton - Young Prince', g.opp);
        const location = g.board('Never Land - Mermaid Lagoon', g.opp, { damage: 3 });
        const character = g.board('Tinker Bell - Peter Pan\'s Ally', g.opp, { exerted: true });
        await g.challenge(g.board(FRAGILE), location);
        await g.challenge(g.board(FRAGILE), character);
        expect(location.zone).toBe(ZoneType.Inkwell);
        expect(location.ready).toBe(false);
        expect(character.zone).toBe(ZoneType.Discard);
    });
});

describe('Actions that go to the inkwell instead of the discard', () => {
    it.each(['Tentacle Swipe', 'Sandblast'])('%s damages each opposing character, then is ready ink', async (name) => {
        const g = await Game.start();
        const [mine, one, two] = [g.board(VANILLA), g.board(VANILLA, g.opp), g.board(VANILLA, g.opp)];
        const action = await g.play(name);
        expect([mine.damage, one.damage, two.damage]).toEqual([0, 1, 1]);
        expect(action.zone).toBe(ZoneType.Inkwell);
        expect(action.ready).toBe(true);
        expect(g.me.discard).not.toContain(action);
    });

    it('Sudden Power gains its player 2 lore', async () => {
        const g = await Game.start();
        const action = await g.play('Sudden Power');
        expect([g.me.lore, g.opp.lore]).toEqual([2, 0]);
        expect(action.zone).toBe(ZoneType.Inkwell);
    });
});

describe('Jafar\'s items', () => {
    it('Giant Hourglass deals 1 damage to each opposing character', async () => {
        const g = await Game.start();
        const [mine, theirs] = [g.board(VANILLA), g.board(VANILLA, g.opp)];
        await g.use(g.board('Giant Hourglass'));
        expect([mine.damage, theirs.damage]).toEqual([0, 1]);
    });

    it('Mechanical Snake is banished for 2 lore', async () => {
        const g = await Game.start();
        const snake = g.board('Mechanical Snake');
        await g.use(snake);
        expect([g.me.lore, g.opp.lore]).toEqual([2, 0]);
        expect(snake.zone).toBe(ZoneType.Discard);
    });
});

describe('A character card from your discard', () => {
    it('Great Stone Dragon: only a character card, only from your own discard', async () => {
        const g = await Game.start();
        const [item, theirs] = [g.add(g.me, 'Lantern', ZoneType.Discard), g.add(g.opp, VANILLA, ZoneType.Discard)];
        const dragon = g.board('Great Stone Dragon');
        const mine = g.add(g.me, VANILLA, ZoneType.Discard);
        g.prefer = new Set([item.instanceId, theirs.instanceId]);
        await g.use(dragon);
        expect([item.zone, theirs.zone]).toEqual([ZoneType.Discard, ZoneType.Discard]);
        expect(mine.zone).toBe(ZoneType.Inkwell);
        expect(mine.ready).toBe(false);
        expect(dragon.ready).toBe(false);
    });

    it('Rolly: when he is played, if you like', async () => {
        for (const [answer, zone] of [['yes', ZoneType.Inkwell], ['no', ZoneType.Discard]] as const) {
            const g = await Game.start();
            g.prefer.add(answer);
            const card = g.add(g.me, VANILLA, ZoneType.Discard);
            const rolly = await g.play('Rolly - Chubby Puppy');
            expect(card.zone).toBe(zone);
            expect(rolly.zone).toBe(ZoneType.Play);
        }
    });
});

describe('"Look at the top 3 cards … reveal … and play it for free"', () => {
    async function withTopCards(names: string[]) {
        const g = await Game.start();
        const cards = names.map(name => g.add(g.me, name, ZoneType.Deck)); // the last is on top
        return { g, cards };
    }

    it('Down in New Orleans plays the chosen card and puts the rest on the bottom', async () => {
        const { g, cards: [deep, item, top] } = await withTopCards([VANILLA, 'Lantern', VANILLA]);
        g.h.setInk(g.me.id, 6);
        g.prefer.add(item.instanceId);
        await g.play('Down in New Orleans');
        expect(item.zone).toBe(ZoneType.Play);
        expect(g.me.inkwell.filter((c: any) => c.ready)).toHaveLength(0); // the song's 6, nothing more
        expect([deep.zone, top.zone]).toEqual([ZoneType.Deck, ZoneType.Deck]);
        expect(new Set(g.me.deck.slice(0, 2))).toEqual(new Set([deep, top]));
    });

    it('cannot play an action, or a card that costs 7', async () => {
        const { g, cards } = await withTopCards(['Friends on the Other Side', 'Maleficent - Monstrous Dragon', 'Dragon Fire']);
        g.prefer = new Set(cards.map(c => c.instanceId));
        await g.play('Down in New Orleans');
        expect(cards.map(c => c.zone)).toEqual([ZoneType.Deck, ZoneType.Deck, ZoneType.Deck]);
        expect(new Set(g.me.deck.slice(0, 3))).toEqual(new Set(cards));
    });

    it('Closet Door Portal also goes to the inkwell exerted, whether or not a card was played', async () => {
        for (const choose of [true, false]) {
            const { g, cards: [character] } = await withTopCards(['Tinker Bell - Peter Pan\'s Ally', 'Dragon Fire', 'Dragon Fire']);
            if (choose) g.prefer.add(character.instanceId);
            else character.cost = 7;
            const portal = g.board('Closet Door Portal');
            await g.use(portal);
            expect(character.zone).toBe(choose ? ZoneType.Play : ZoneType.Deck);
            expect(portal.zone).toBe(ZoneType.Inkwell);
            expect(portal.ready).toBe(false);
        }
    });
});
