import { beforeEach, describe, expect, it } from 'vitest';
import { ZoneType } from '../../engine/models';
import { inkDrops } from '../../engine/effects/ink-drops';
import { parseToAbilityDefinition } from '../../engine/ability-parser';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Hyperia City cards that give ink drops, played. */
const KRONK = 'Kronk - Right-Hand Man'; // 6 ¤, 6 ⛉, no abilities
const FLOUNDER = 'Flounder - Voice of Reason'; // 2 ¤, 2 ⛉, no abilities
const SONG = 'Friends on the Other Side'; // "Draw 2 cards."
const ITEM = 'Dinglehopper';

let g: Game;
beforeEach(async () => { g = await Game.start(); });
const drops = () => [inkDrops(g.me), inkDrops(g.opp)];
const yes = (choice: any) => choice.options.some((o: any) => o.id === 'yes') ? ['yes'] : undefined;

describe('"Get N ink drops" on an action', () => {
    it('Higitus Figitus: 3', async () => {
        await g.play('Higitus Figitus');
        expect(drops()).toEqual([3, 0]);
    });

    it('Higitus Figitus gives them when it is sung', async () => {
        await g.play('Higitus Figitus', undefined, { singer: g.board(VANILLA) });
        expect(drops()).toEqual([3, 0]);
        expect(g.me.inkwell.every((card: any) => card.ready)).toBe(true);
    });

    it('A Dark Age No More: also inks the top card, exerted', async () => {
        const top = g.me.deck[g.me.deck.length - 1];
        await g.play('A Dark Age No More');
        expect(drops()).toEqual([1, 0]);
        expect(top).toMatchObject({ zone: ZoneType.Inkwell, ready: false });
    });

    it('Ink Explosion: also deals 4 damage', async () => {
        const target = g.board(VANILLA, g.opp);
        await g.play('Ink Explosion', target);
        expect(target.damage).toBe(4);
        expect(drops()).toEqual([1, 0]);
    });

    it('Ink Explosion: without a character to damage', async () => {
        await g.play('Ink Explosion');
        expect(drops()).toEqual([1, 0]);
    });

    it('Khan Transport Delivery: also draws a card', async () => {
        await g.play('Khan Transport Delivery');
        expect(g.me.hand).toHaveLength(1);
        expect(drops()).toEqual([1, 0]);
    });
});

describe('after a trigger', () => {
    it('Merlin - Profoundly Curious: when played, not when he quests', async () => {
        const merlin = await g.play('Merlin - Profoundly Curious');
        expect(drops()).toEqual([1, 0]);
        await g.pass();
        await g.pass();
        const hand = g.me.hand.length;
        await g.quest(merlin);
        expect(g.me.hand).toHaveLength(hand + 1);
        expect(drops()).toEqual([1, 0]);
    });

    it('Archimedes - Messenger Owl: when banished in a challenge only', async () => {
        await g.challenge(g.board('Archimedes - Messenger Owl'), g.board(KRONK, g.opp, { exerted: true }));
        expect(drops()).toEqual([1, 0]);
        await g.play('Dragon Fire', g.board('Archimedes - Messenger Owl')); // "Banish chosen character."
        expect(drops()).toEqual([1, 0]);
    });

    it('Tadashi Hamada - Making Waves: 2 when banished in any way', async () => {
        await g.play('Dragon Fire', g.board('Tadashi Hamada - Making Waves', g.opp));
        expect(drops()).toEqual([0, 2]);
        await g.challenge(g.board('Tadashi Hamada - Making Waves'), g.board(KRONK, g.opp, { exerted: true }));
        expect(drops()).toEqual([2, 2]);
    });

    it('Go Go Tomago - Extreme Tester: when she is challenged, not another character', async () => {
        const goGo = g.board('Go Go Tomago - Extreme Tester', g.opp, { exerted: true });
        const other = g.board(KRONK, g.opp, { exerted: true });
        await g.challenge(g.board(VANILLA), other);
        expect(drops()).toEqual([0, 0]);
        await g.challenge(g.board(FLOUNDER), goGo);
        expect(drops()).toEqual([0, 1]);
    });

    it('Meilin Lee - Ecstatic Fan: the first song each turn, not the opponent\'s', async () => {
        g.board('Meilin Lee - Ecstatic Fan');
        await g.play(ITEM);
        expect(drops()).toEqual([0, 0]);
        await g.play(SONG);
        await g.play(SONG);
        expect(drops()).toEqual([1, 0]);
        await g.pass();
        await g.play(SONG);
        expect(drops()).toEqual([1, 0]);
        await g.pass();
        await g.play(SONG);
        expect(drops()).toEqual([2, 0]);
    });

    it('Sir Pellinore: when he banishes in a challenge on your turn, not on the opponent\'s', async () => {
        const sir = 'Sir Pellinore - Tougher Than He Looks';
        await g.challenge(g.board(sir), g.board(FLOUNDER, g.opp, { exerted: true }));
        expect(drops()).toEqual([1, 0]);
        const defender = g.board(sir, g.me, { exerted: true });
        await g.pass();
        defender.ready = false;
        const attacker = g.board(FLOUNDER, g.opp, { damage: 1 });
        await g.challenge(attacker, defender);
        expect(attacker.zone).toBe(ZoneType.Discard);
        expect(drops()).toEqual([1, 0]);
    });

    it('Arthur - Jousting Knight: also draws a card', async () => {
        await g.challenge(g.board('Arthur - Jousting Knight'), g.board(FLOUNDER, g.opp, { exerted: true }));
        expect(g.me.hand).toHaveLength(1);
        expect(drops()).toEqual([1, 0]);
    });

    it('Shere Khan - Khan Industries CEO: once, when another character of yours banishes in a challenge', async () => {
        const khan = g.board('Shere Khan - Khan Industries CEO');
        const victims = [1, 2, 3].map(() => g.board(FLOUNDER, g.opp, { exerted: true }));
        await g.challenge(khan, victims[0]);
        expect(drops()).toEqual([0, 0]);
        g.board('Shere Khan - Khan Industries CEO');
        await g.challenge(g.board(VANILLA), victims[1]);
        expect(drops()).toEqual([1, 0]);
        await g.challenge(g.board(VANILLA), victims[2]);
        expect(drops()).toEqual([1, 0]);
    });

    it('Central Station: the first character that moves there each turn', async () => {
        const station = g.board('Central Station - Transportation Hub');
        const elsewhere = g.board('The Wall - Border Fortress');
        await g.move(g.board(VANILLA), elsewhere);
        expect(drops()).toEqual([0, 0]);
        await g.move(g.board(VANILLA), station);
        await g.move(g.board(VANILLA), station);
        expect(drops()).toEqual([1, 0]);
    });

    it('Fred - Awesome Boss: for himself, shifted too, and for another Super character', async () => {
        const fred = await g.play('Fred - Awesome Boss');
        expect(drops()).toEqual([1, 0]);
        await g.play('Go Go Tomago - Extreme Tester');
        expect(drops()).toEqual([2, 0]);
        await g.play(FLOUNDER);
        expect(drops()).toEqual([2, 0]);
        await g.play('Fred - Awesome Boss', undefined, { shiftOnto: fred });
        expect(drops()).toEqual([3, 0]);
    });

    it('Kit Cloudkicker - Sure Shot: one of two modes', async () => {
        const target = g.board(VANILLA, g.opp);
        const isModes = (choice: any) => choice.options.some((o: any) => /ink drop/.test(o.display));
        let mode = 0;
        g.answer = choice => isModes(choice) ? [choice.options[mode].id] : undefined;
        await g.quest(g.board('Kit Cloudkicker - Sure Shot'));
        expect(g.asked.filter(isModes)).toHaveLength(1);
        expect(drops()).toEqual([1, 0]);
        expect(target.damage).toBe(0);
        mode = 1;
        g.prefer.add(target.instanceId);
        await g.quest(g.board('Kit Cloudkicker - Sure Shot'));
        expect(drops()).toEqual([1, 0]);
        expect(target.damage).toBe(1);
    });
});

describe('with a condition or a price that was already understood', () => {
    it('Merlin - Bauble Expert: only with Arthur in play', async () => {
        await g.play('Merlin - Bauble Expert');
        expect(drops()).toEqual([0, 0]);
        g.board('Arthur - Jousting Knight');
        await g.play('Merlin - Bauble Expert');
        expect(drops()).toEqual([1, 0]);
    });

    it('Merlin - Ink Drop Tinkerer: 1, or 2 if shifted', async () => {
        const merlin = await g.play('Merlin - Ink Drop Tinkerer');
        expect(drops()).toEqual([1, 0]);
        await g.play('Merlin - Ink Drop Tinkerer', undefined, { shiftOnto: merlin });
        expect(drops()).toEqual([3, 0]);
    });

    it('Baymax - Lab Assistant: only with 2 items', async () => {
        g.board(ITEM);
        await g.play('Baymax - Lab Assistant');
        expect(drops()).toEqual([0, 0]);
        g.board(ITEM);
        await g.play('Baymax - Lab Assistant');
        expect(drops()).toEqual([2, 0]);
    });

    it('Inkcaster Skates: only after a character quested this turn', async () => {
        const [early, late] = [g.board('Inkcaster Skates'), g.board('Inkcaster Skates')];
        await g.use(early);
        expect(drops()).toEqual([0, 0]);
        await g.quest(g.board(FLOUNDER));
        await g.use(late);
        expect(drops()).toEqual([1, 0]);
        expect(late.ready).toBe(false);
    });

    it('Marie - Caught in the Act: only if an opposing character took damage this turn', async () => {
        await g.quest(g.board('Marie - Caught in the Act'));
        expect(drops()).toEqual([0, 0]);
        await g.challenge(g.board(FLOUNDER), g.board(KRONK, g.opp, { exerted: true }));
        await g.quest(g.board('Marie - Caught in the Act'));
        expect(drops()).toEqual([1, 0]);
    });

    it('Arthur - Novice Blacksmith: for 1 ⬡, if you want', async () => {
        const ready = () => g.me.inkwell.filter((card: any) => card.ready).length;
        const { cost } = g.h.getCard('Arthur - Novice Blacksmith')!;
        g.answer = choice => yes(choice) && ['no'];
        await g.play('Arthur - Novice Blacksmith');
        expect([ready(), ...drops()]).toEqual([30 - cost, 0, 0]);
        g.answer = yes;
        await g.play('Arthur - Novice Blacksmith');
        expect([ready(), ...drops()]).toEqual([30 - 2 * cost - 1, 1, 0]);
    });

    it('Honey Lemon - Ingenious Researcher: only if an item was returned', async () => {
        const honey = 'Honey Lemon - Ingenious Researcher';
        await g.quest(g.board(honey));
        expect(drops()).toEqual([0, 0]);
        const item = g.add(g.me, ITEM, ZoneType.Discard);
        g.answer = choice => yes(choice) ? ['no'] : [];
        await g.quest(g.board(honey));
        expect(item.zone).toBe(ZoneType.Discard);
        expect(drops()).toEqual([0, 0]);
        g.answer = yes;
        await g.quest(g.board(honey));
        expect(item.zone).toBe(ZoneType.Hand);
        expect(drops()).toEqual([1, 0]);
    });

    it('Shere Khan - Opportunistic Tycoon: only if the opponent does not discard', async () => {
        const khan = 'Shere Khan - Opportunistic Tycoon';
        await g.play(khan);
        expect(drops()).toEqual([1, 0]);
        const mine = g.hand(VANILLA), theirs = g.hand(VANILLA, g.opp);
        g.answer = choice => yes(choice) ? ['no'] : [];
        await g.play(khan);
        expect(theirs.zone).toBe(ZoneType.Hand);
        expect(drops()).toEqual([2, 0]);
        g.answer = yes;
        await g.play(khan);
        const offers = g.asked.filter(choice => !/How do you want to pay/.test(choice.prompt));
        expect(offers.every(choice => choice.playerId === g.opp.id)).toBe(true);
        expect([theirs.zone, mine.zone]).toEqual([ZoneType.Discard, ZoneType.Hand]);
        expect(drops()).toEqual([2, 0]);
    });

    it('Arthur - Merlin\'s Assistant: the first time he moves to a location in a turn, not another character', async () => {
        const [station, hub] = [g.board('The Wall - Border Fortress'), g.board('The Wall - Border Fortress')];
        const arthur = g.board('Arthur - Merlin\'s Assistant');
        await g.move(g.board(VANILLA), station);
        expect(drops()).toEqual([0, 0]);
        await g.move(arthur, station);
        await g.move(arthur, hub);
        expect(drops()).toEqual([1, 0]);
    });
});

it('a text that is only partly understood gives no ink drops either', () => {
    const parse = (text: string) => JSON.stringify(parseToAbilityDefinition(
        { ...g.h.getCard('Pushing Boundaries'), parsedEffects: undefined, abilities: [], fullText: text, fullTextSections: [text] } as any));
    expect(parse('Draw a card. Get 1 ink drop.')).toContain('get_ink_drops');
    expect(parse('Chosen character juggles. Get 1 ink drop.')).not.toContain('get_ink_drops');
});
