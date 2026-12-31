import { beforeEach, describe, expect, it } from 'vitest';
import { CardInstance, ZoneType } from '../../engine/models';
import { Game } from './conditions/turn-history-game';

/** Effects that move characters to a location. Every card is played. */

const PLAIN = 'Magic Broom - Lively Sweeper'; // 2 ¤, 4 ⛉, no abilities
const PLACE = 'Never Land - Mermaid Lagoon'; // 1 ◊, no abilities
const HYPERIA = 'Khan Stadium - State of the Art';

let g: Game;
beforeEach(async () => { g = await Game.start(); });

/** Answer yes to questions, and these cards to everything else, as many of them as are offered. */
const pick = (...cards: CardInstance[]) => {
    g.answer = choice => {
        const offered = (choice.options ?? []).map((o: any) => o.id);
        const ids = cards.map(card => card.instanceId).filter(id => offered.includes(id)).slice(0, choice.max ?? 1);
        return ids.length > 0 ? ids : offered.includes('yes') ? ['yes'] : undefined;
    };
};
const decline = () => { g.answer = choice => (choice.options ?? []).some((o: any) => o.id === 'no') ? ['no'] : []; };
const at = (...cards: CardInstance[]) => cards.map(card => card.locationId);
const offered = (name: string) => g.asked.some(choice => (choice.options ?? []).some((o: any) => o.card?.fullName === name));

describe('one character', () => {
    it("Arthur - Merlin's Assistant moves when played, which gets an ink drop once", async () => {
        const place = g.board(PLACE);
        g.board(PLACE, g.opp);
        decline();
        const arthur = await g.play("Arthur - Merlin's Assistant");
        expect(at(arthur)).toEqual([undefined]);
        expect(g.asked[0].options).toHaveLength(1); // not the opponent's
        pick(place);
        const other = await g.play("Arthur - Merlin's Assistant");
        expect(at(other)).toEqual([place.instanceId]);
        expect(g.me.inkDrops).toBe(1);
    });

    it('Chief Bogo - Police Commissioner moves only to a Hyperia City location', async () => {
        const [hyperia, place] = [g.board(HYPERIA), g.board(PLACE)];
        const bogo = g.board('Chief Bogo - Police Commissioner');
        pick(place, hyperia);
        await g.quest(bogo);
        expect(at(bogo)).toEqual([hyperia.instanceId]);
        expect(offered(PLACE)).toBe(false);
    });

    it('Chief Bogo may stay', async () => {
        g.board(HYPERIA);
        const bogo = g.board('Chief Bogo - Police Commissioner');
        decline();
        await g.quest(bogo);
        expect(at(bogo)).toEqual([undefined]);
    });

    it('Colonel Hathi - On the March may move when he quests', async () => {
        const place = g.board(PLACE);
        const hathi = g.board('Colonel Hathi - On the March');
        pick(place);
        await g.quest(hathi);
        expect(at(hathi)).toEqual([place.instanceId]);
    });

    it('Jim Hawkins - Space Traveler moves to the location that was played, not to another', async () => {
        g.board(HYPERIA);
        const jim = g.board('Jim Hawkins - Space Traveler');
        pick();
        const place = await g.play(PLACE);
        expect(at(jim)).toEqual([place.instanceId]);
    });

    it.each(['Hyperia City Express', 'Magic Carpet - Flying Rug'])('%s moves a character of yours', async name => {
        const place = g.board(PLACE);
        const [mover, mine] = [g.board(name), g.board(PLAIN)];
        g.board(PLAIN, g.opp);
        pick(mine, place);
        await g.use(mover);
        expect(at(mine)).toEqual([place.instanceId]);
        expect(g.asked[0].options.every((o: any) => o.card.ownerId === g.me.id)).toBe(true);
        expect(mover.ready).toBe(false);
    });

    it('Transport Pod, at the start of your turn', async () => {
        const place = g.board(PLACE);
        g.board('Transport Pod');
        const mine = g.board(PLAIN);
        decline();
        await g.pass(); await g.pass();
        expect(at(mine)).toEqual([undefined]);
        pick(mine, place);
        await g.pass(); await g.pass();
        expect(at(mine)).toEqual([place.instanceId]);
    });
});

describe('HeiHei - At the Crosswalk', () => {
    const use = (heihei: CardInstance) => g.use(heihei).then(() => true, () => false);

    it('moves to another location once a turn, for 1 lore', async () => {
        const [from, to] = [g.board(PLACE), g.board(HYPERIA)];
        const heihei = g.board('HeiHei - At the Crosswalk');
        expect(await use(heihei)).toBe(false); // he is at no location
        await g.move(heihei, from);
        const lore = g.me.lore;
        expect(await use(heihei)).toBe(true);
        expect([at(heihei), g.me.lore]).toEqual([[to.instanceId], lore + 1]);
        expect(await use(heihei)).toBe(false);
        await g.pass(); await g.pass();
        const next = g.me.lore;
        expect(await use(heihei)).toBe(true);
        expect([at(heihei), g.me.lore]).toEqual([[from.instanceId], next + 1]);
    });

    it('gains nothing without another location', async () => {
        const place = g.board(PLACE);
        const heihei = g.board('HeiHei - At the Crosswalk');
        await g.move(heihei, place);
        const lore = g.me.lore;
        await use(heihei);
        expect([at(heihei), g.me.lore]).toEqual([[place.instanceId], lore]);
    });
});

it("Carl's House - Flying High moves a character from there for 1 lore", async () => {
    const [house, place] = [g.board("Carl's House - Flying High"), g.board(PLACE)];
    const [here, elsewhere] = [g.board(PLAIN), g.board(PLAIN)];
    here.locationId = house.instanceId;
    pick(elsewhere, here, place);
    await g.use(house);
    expect(at(here, elsewhere)).toEqual([place.instanceId, undefined]);
    expect(g.me.lore).toBe(1);
});

describe('a character and another one', () => {
    const CARDS: [string, (card: CardInstance) => number][] = [
        ['Roxanne - Concert Lover', card => g.h.turnManager.abilitySystem.getModifiedStat(card, 'lore') - card.baseLore!],
        ['Tuk Tuk - Lively Partner', card => (card.strength! - card.baseStrength!) / 2],
    ];

    it.each(CARDS)('%s: both move, and only the other one gets the bonus this turn', async (name, bonus) => {
        const place = g.board(PLACE);
        const [other, third] = [g.board(PLAIN), g.board(PLAIN)];
        pick(other, place);
        const played = await g.play(name);
        expect(at(played, other, third)).toEqual([place.instanceId, place.instanceId, undefined]);
        expect([played, other, third].map(bonus)).toEqual([0, 1, 0]);
        expect(g.asked.filter(choice => choice.options?.some((o: any) => o.id === other.instanceId))).toHaveLength(1);
        await g.pass();
        expect(bonus(other)).toBe(0);
    });

    it.each(CARDS)('%s: nobody gets it if nobody moves', async (name, bonus) => {
        g.board(PLACE);
        const other = g.board(PLAIN);
        decline();
        const played = await g.play(name);
        expect(at(played, other)).toEqual([undefined, undefined]);
        expect(bonus(other)).toBe(0);
    });

    it('Russell - Junior Wilderness Explorer, when he quests', async () => {
        const place = g.board(PLACE);
        const [russell, other] = [g.board('Russell - Junior Wilderness Explorer'), g.board(PLAIN)];
        pick(other, place);
        await g.quest(russell);
        expect(at(russell, other)).toEqual([place.instanceId, place.instanceId]);
    });

    it('Carl Fredricksen - On the Move, to the location that was played, alone if you like', async () => {
        g.board(HYPERIA);
        const [carl, other] = [g.board('Carl Fredricksen - On the Move'), g.board(PLAIN)];
        pick(other);
        const place = await g.play(PLACE);
        expect(at(carl, other)).toEqual([place.instanceId, place.instanceId]);
        g.answer = choice => choice.options?.some((o: any) => o.id === other.instanceId) ? [] : undefined;
        const next = await g.play(PLACE);
        expect(at(carl, other)).toEqual([next.instanceId, place.instanceId]);
    });

    it('Goofy - Set for Adventure draws only if another character follows him', async () => {
        const place = g.board(PLACE);
        const [goofy, other] = [g.board('Goofy - Set for Adventure'), g.board(PLAIN)];
        pick(other);
        await g.move(goofy, place);
        expect(at(other)).toEqual([place.instanceId]);
        expect(g.me.hand).toHaveLength(1);
    });
});

describe('several characters', () => {
    it('Moana - Kakamora Leader: any number, and 1 lore for each that moved', async () => {
        const place = g.board(PLACE);
        const [a, b, c] = [g.board(PLAIN), g.board(PLAIN), g.board(PLAIN)];
        g.board(PLAIN, g.opp);
        pick(a, b, place);
        await g.play('Moana - Kakamora Leader');
        expect(at(a, b, c)).toEqual([place.instanceId, place.instanceId, undefined]);
        expect(g.me.lore).toBe(2);
    });

    it('Moana gains nothing if nobody moves', async () => {
        g.board(PLACE);
        decline();
        await g.play('Moana - Kakamora Leader');
        expect(g.me.lore).toBe(0);
    });

    it.each(['Voyage', "The Game's Afoot!"])('%s: up to 2, to the same location', async name => {
        const place = g.board(PLACE);
        g.board(HYPERIA);
        const [a, b, c] = [g.board(PLAIN), g.board(PLAIN), g.board(PLAIN)];
        pick(a, b, c, place);
        await g.play(name);
        expect(at(a, b, c)).toEqual([place.instanceId, place.instanceId, undefined]);
    });

    it("The Game's Afoot! gives that location Resist +2 until the start of your next turn", async () => {
        const [place, other] = [g.board(PLACE), g.board(HYPERIA)];
        const mine = g.board(PLAIN);
        const attacker = g.board(PLAIN, g.opp); // 2 ¤
        pick(mine, place);
        await g.play("The Game's Afoot!");
        const resist = () => [place, other, mine].map(card => g.h.turnManager.abilitySystem.getModifiedResist(card, g.me));
        expect(resist()).toEqual([2, 0, 0]);
        await g.pass();
        await g.challenge(attacker, place);
        expect(place.damage).toBe(0);
        await g.pass();
        expect(resist()).toEqual([0, 0, 0]);
    });
});

describe('songs', () => {
    it('I Will Find My Way: only a character of yours, which may move', async () => {
        const place = g.board(PLACE);
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        pick(theirs, mine, place);
        await g.play('I Will Find My Way');
        expect([mine.strength, theirs.strength]).toEqual([4, 2]);
        expect(at(mine)).toEqual([place.instanceId]);
        await g.pass();
        expect(mine.strength).toBe(2);
    });

    it('I Will Find My Way: it need not move', async () => {
        g.board(PLACE);
        const mine = g.board(PLAIN);
        g.answer = choice => choice.type === 'target_location' ? [] : undefined;
        await g.play('I Will Find My Way', mine);
        expect([mine.strength, mine.locationId]).toEqual([4, undefined]);
    });

    it("Touch the Sky draws that location's ◊", async () => {
        const place = g.board('Agrabah - Marketplace');
        const mine = g.board(PLAIN);
        pick(mine, place);
        await g.play('Touch the Sky');
        expect(at(mine)).toEqual([place.instanceId]);
        expect(g.me.hand).toHaveLength(place.lore!);
    });

    it('Touch the Sky draws nothing without a location', async () => {
        g.board(PLAIN);
        await g.play('Touch the Sky');
        expect(g.me.hand).toHaveLength(0);
    });

    describe('People Gonna Come Here', () => {
        const SINGER = 'Maleficent - Monstrous Dragon'; // cost 9
        it.each([ZoneType.Hand, ZoneType.Discard])('plays a location from the %s, and its singer moves there', async zone => {
            const place = g.add(g.me, PLACE, zone);
            const [singer, other] = [g.board(SINGER), g.board(PLAIN)];
            pick(place);
            await g.play('People Gonna Come Here', undefined, { singer });
            expect(place.zone).toBe(ZoneType.Play);
            expect(at(singer, other)).toEqual([place.instanceId, undefined]);
        });
        it('moves nobody if you say no, or paid for it', async () => {
            const [singer, first, second] = [g.board(SINGER), g.hand(PLACE), g.hand(PLACE)];
            await g.play('People Gonna Come Here');
            expect([first, second].map(card => card.zone)).toContain(ZoneType.Play);
            expect(at(singer)).toEqual([undefined]);
            g.answer = choice => choice.options?.some((o: any) => o.id === 'no') ? ['no'] : undefined;
            await g.play('People Gonna Come Here', undefined, { singer });
            expect([first, second].map(card => card.zone)).toEqual([ZoneType.Play, ZoneType.Play]);
            expect(at(singer)).toEqual([undefined]);
        });
    });
});

it('a move by an effect sets off "whenever a character moves here"', async () => {
    const shop = g.board("Merlin's Shop and Smithy - Magical Market");
    const mine = g.board(PLAIN);
    pick(mine, shop);
    await g.play('Voyage');
    expect(at(mine)).toEqual([shop.instanceId]);
    expect([g.me.lore, g.me.hand.length]).toEqual([1, 1]);
});
