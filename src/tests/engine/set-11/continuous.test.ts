import { beforeEach, describe, expect, it } from 'vitest';
import type { CardInstance } from '../../../engine/models';
import { ActionType } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';
import * as t from '../set-13/helpers';

/** Set 11: what is true while a card is in play, what a card costs, and cards under a character. */
const { BIG, EVASIVE, HUNNY, ITEM, PLACE, PLAIN, SONG, Deck, Discard, Inkwell, Play, canChallenge, decline, deckTop, keywords, offered, pick, resist, stat } = t;
const LILO = 'Lilo - Making a Wish';
const DARKWING = 'Darkwing Duck - Darkwolf Dog'; // Rush
const QUEEN = 'The Queen - Regal Monarch';
const FIRE = 'Fire the Cannons!'; // 2 damage to chosen character

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });
const act = (type: ActionType, card: CardInstance) => g.h.turnManager.resolveAction({ type, playerId: g.active.id, cardId: card.instanceId } as any);
const spent = () => g.me.inkwell.filter((c: any) => !c.ready).length;
const choosable = (...cards: CardInstance[]) => cards.map(card => g.asked.some(c => offered(c).includes(card.instanceId)));
const around = async () => { await g.pass(); await g.pass(); };

describe('while', () => {
    const lore = (c: CardInstance) => stat(g, c, 'lore');
    const strength = (c: CardInstance) => stat(g, c, 'strength');
    const words = (c: CardInstance) => keywords(g, c);
    const cards = (n: number) => () => { while (g.me.hand.length < n) g.hand(PLAIN); };
    const rows: [name: string, when: string, arrange: (self: CardInstance) => unknown, value: (c: CardInstance) => unknown, expected: unknown][] = [
        ['Lilo - Snow Artist', 'Stitch', () => g.board('Stitch - New Dog'), lore, 2],
        ['Lilo - Snow Artist', 'their Stitch', () => g.board('Stitch - New Dog', g.opp), lore, 1],
        ['Stitch - High Badness Level', 'Lilo', () => g.board(LILO), words, ['challenger']],
        ['Stitch - High Badness Level', 'their Lilo', () => g.board(LILO, g.opp), words, []],
        ['Tinker Bell - Snowflake Collector', '3 cards', cards(3), c => [words(c), lore(c)], [[], 1]],
        ['Tinker Bell - Snowflake Collector', '4 cards', cards(4), c => [words(c), lore(c)], [['evasive'], 1]],
        ['Tinker Bell - Snowflake Collector', '7 cards', cards(7), c => [words(c), lore(c)], [['evasive'], 4]],
        ['Agnarr - King of Arendelle', 'a Queen', () => g.board(QUEEN), strength, 5],
        ['Agnarr - King of Arendelle', 'their Queen', () => g.board(QUEEN, g.opp), strength, 3],
        ['Nani - No Worries', 'no damage', () => 0, lore, 2],
        ['Nani - No Worries', 'damage', c => { c.damage = 1; }, lore, 1],
        ['Gigi - Best in Snow', 'no damage', () => 0, strength, 4],
        ['Gigi - Best in Snow', 'damage', c => { c.damage = 1; }, strength, 2],
        ['Hercules - Spectral Demigod', 'nothing under', () => 0, strength, 0],
        ['Hercules - Spectral Demigod', 'a card under', c => g.use(c), strength, 3],
        ['Kanga - Peaceful Gatherer', 'nothing under', () => 0, lore, 2],
        ['Kanga - Peaceful Gatherer', 'a card under', c => g.use(c), lore, 3],
        ['Scrooge McDuck - Ghostly Ebenezer', 'nothing under', () => 0, c => [strength(c), stat(g, c, 'willpower')], [3, 3]],
        ['Scrooge McDuck - Ghostly Ebenezer', 'two cards under', async c => { await g.use(c); await around(); await g.use(c); }, c => [strength(c), stat(g, c, 'willpower')], [5, 5]],
    ];
    it.each(rows)('%s: %s', async (name, _, arrange, value, expected) => {
        const card = g.board(name);
        await arrange(card);
        expect(value(card)).toEqual(expected);
    });

    it.each(['Chief Powhatan - Protective Leader', 'Percy - Pupsicle'])("%s can't challenge, but quests", async name => {
        const [card, target] = [g.board(name), g.board(HUNNY, g.opp, { exerted: true })];
        expect(await canChallenge(g, card, target)).toBe(false);
        await g.quest(card);
        expect([target.damage, g.me.lore]).toEqual([0, card.lore]);
    });

    it('Stitch - High Badness Level: +3 ¤ while challenging', async () => {
        const [stitch, target] = [g.board('Stitch - High Badness Level'), g.board(BIG, g.opp, { exerted: true })];
        g.board(LILO);
        await g.challenge(stitch, target);
        expect(target.damage).toBe(6);
    });

    it.each([
        ['Honker Muddlefoot - Timid Genius', () => [g.board(DARKWING), g.board(PLAIN), g.board(DARKWING, g.opp)]],
        ['Fat Cat - Criminal Businessman', () => [g.board(PLACE), g.board(PLAIN), g.board(PLACE, g.opp)]],
        ['Launchpad - Hideout Defender', () => [g.board(PLACE), g.board(PLAIN), g.board(PLACE, g.opp)]],
    ])('%s: Resist +1 for one kind of yours', async (name, scene) => {
        const cards = scene();
        g.board(name);
        expect(cards.map(c => resist(g, c))).toEqual([1, 0, 0]);
        cards[0].ready = false;
        await g.pass();
        await g.challenge(g.board(HUNNY, g.opp), cards[0]);
        expect(cards[0].damage).toBe(1);
    });

    it.each([['an Evasive character here', true], ['one without', false], ['one elsewhere', false]])('Game Preserve - Protected Land: %s', async (where, evasive) => {
        const place = g.board('Game Preserve - Protected Land');
        const character = g.board(where === 'one without' ? PLAIN : EVASIVE);
        if (where !== 'one elsewhere') await g.move(character, place);
        expect(keywords(g, place)).toEqual(evasive ? ['evasive'] : []);
        await g.pass();
        expect(await canChallenge(g, g.board(PLAIN, g.opp), place)).toBe(!evasive);
        expect(await canChallenge(g, g.board(EVASIVE, g.opp), place)).toBe(true);
    });
});

describe('Elisa Maza - Transformed Gargoyle', () => {
    it.each([['mine', 3, 6], ['theirs', 1, 6]])("%s: ¤ can't go below the printed value", async (whose, low, raised) => {
        g.board('Elisa Maza - Transformed Gargoyle', whose === 'mine' ? g.opp : g.me);
        const target = g.board(PLAIN, g.opp);
        pick(g, target);
        await g.play('Simba - Playful Pouncer');
        expect(stat(g, target, 'strength')).toBe(low);
        pick(g, target);
        await g.play('Force of a Great Typhoon');
        expect(stat(g, target, 'strength')).toBe(raised);
    });

    it.each([[2, true], [3, false]])('with %i cards in hand she readies: %s', async (count, ready) => {
        const [elisa, other] = [g.board('Elisa Maza - Transformed Gargoyle', g.me, { exerted: true }), g.board(PLAIN, g.me, { exerted: true })];
        for (let i = 0; i < count; i++) g.hand(PLAIN);
        await around();
        expect([elisa.ready, other.ready]).toEqual([ready, true]);
    });

    it('nor does an effect ready her', async () => {
        const elisa = g.board('Elisa Maza - Transformed Gargoyle', g.me, { exerted: true });
        for (let i = 0; i < 3; i++) g.hand(PLAIN);
        pick(g, elisa);
        await g.play("Goofy - Marley's Clumsy Spirit");
        expect(elisa.ready).toBe(false);
    });
});

describe('John Smith - Undaunted Protector', () => {
    it.each([['an action', FIRE], ['an ability', 'Mushu - Sneaky Dragon']])('opponents must choose him for %s', async (_, name) => {
        const [smith, other, own] = [g.board('John Smith - Undaunted Protector', g.opp), g.board(PLAIN, g.opp), g.board(PLAIN)];
        pick(g, own, other, smith);
        await g.play(name);
        expect([smith, other, own].map(c => c.damage)).toEqual([2, 0, 0]);
        expect(choosable(smith, other, own)).toEqual([true, false, false]);
    });

    it('not you, and not where he cannot be chosen', async () => {
        const [smith, other, theirs] = [g.board('John Smith - Undaunted Protector'), g.board(PLAIN), g.board(PLAIN, g.opp, { damage: 1 })];
        pick(g, other);
        await g.play(FIRE);
        expect([smith.damage, other.damage]).toEqual([0, 2]);
        await g.pass();
        pick(g, theirs);
        await g.play('Nala - Romping in the Snow'); // chosen character of yours
        expect(keywords(g, theirs)).toEqual(['evasive']);
    });

    it.each([[3, [Play, Discard, Discard]], [1, [Discard, Discard, Play]]])('"up to 2" with 2 ¤ or less, he has %i', async (strength, left) => {
        const smith = g.board('John Smith - Undaunted Protector', g.opp);
        smith.baseStrength = strength;
        const weak = [g.board(HUNNY, g.opp), g.board(HUNNY, g.opp)];
        pick(g, ...weak, smith);
        await g.play('Grab Your Bow');
        expect([smith, ...weak].map(c => c.zone)).toEqual(left);
    });

    it('"up to 2" may still be none', async () => {
        const smith = g.board('John Smith - Undaunted Protector', g.opp);
        smith.baseStrength = 1;
        const weak = g.board(HUNNY, g.opp);
        pick(g, weak);
        await g.play('Grab Your Bow');
        expect([smith.zone, weak.zone]).toEqual([Play, Play]);
    });
});

describe('what it costs', () => {
    const tui = (n: number, name: string, zone = Play) => () => { for (let i = 0; i < n; i++) zone === Play ? g.board(name) : g.add(g.me, name, zone); };
    it.each([
        ['Jumba Jookiba - Prolific Inventor', 8, 5, tui(3, PLAIN), () => g.board(PLAIN, g.opp)],
        ['Olaf - Snowman of Action', 9, 7, tui(2, FIRE, Discard), () => { g.add(g.me, PLAIN, Discard); g.add(g.opp, FIRE, Discard); }],
        ['Vixey - Forest Friend', 3, 2, tui(1, 'Tod - All Alone'), () => g.board('Tod - All Alone', g.opp)],
        ['Blue Smoke', 1, 0, tui(1, DARKWING), () => g.board(DARKWING, g.opp)],
    ])('%s: %i ⬡, or %i', async (name, full, less, arrange, irrelevant) => {
        irrelevant();
        expect(g.cost(g.hand(name))).toBe(full);
        arrange();
        expect(g.cost(g.hand(name))).toBe(less);
        await g.play(name);
        expect(spent()).toBe(less);
    });

    it.each([['mine', 0], ['theirs', 2], ['none', 2]])('Pudge - Controls the Weather, Lilo %s: %i ⬡', async (whose, cost) => {
        if (whose !== 'none') g.board(LILO, whose === 'mine' ? g.me : g.opp);
        await g.play('Pudge - Controls the Weather');
        expect(spent()).toBe(cost);
    });

    it.each([
        ['Akood et Emuti', 3, 2, PLAIN, ITEM],
        ['Elsa - Concerned Sister', 3, 2, 'Game Preserve - Protected Land', PLAIN],
    ])('%s: the next one this turn for 2 ⬡ less', async (name, own, off, kind, other) => {
        await g.play(name);
        expect(spent()).toBe(own);
        const full = [g.h.getCard(other)!.cost, g.h.getCard(kind)!.cost];
        await g.play(other);
        expect(spent()).toBe(own + full[0]);
        await g.play(kind);
        expect(spent()).toBe(own + full[0] + full[1] - off);
        expect(g.cost(g.hand(kind))).toBe(full[1]);
    });

    it('Akood et Emuti draws a card, and its discount ends with the turn', async () => {
        await g.play('Akood et Emuti');
        expect([g.me.hand.length, g.cost(g.hand(PLAIN))]).toEqual([1, 2]);
        await around();
        expect(g.cost(g.hand(PLAIN))).toBe(4);
    });
});

describe('a card put under or into the inkwell', () => {
    it.each([true, false])('Jiminy Cricket - Ghost of Christmas Past: inks a card from your discard: %s', async yes => {
        const [jiminy, other] = [g.board('Jiminy Cricket - Ghost of Christmas Past'), g.board('Kanga - Peaceful Gatherer')];
        const [card, theirs] = [g.add(g.me, SONG, Discard), g.add(g.opp, SONG, Discard)];
        pick(g, card);
        await g.use(other);
        expect(card.zone).toBe(Discard);
        if (!yes) decline(g);
        await g.use(jiminy);
        expect([card.zone, theirs.zone]).toEqual([yes ? Inkwell : Discard, Discard]);
        if (yes) expect([card.ready, ...choosable(theirs)]).toEqual([false, false]);
    });

    it('Tamatoa - Seeker of Shine: +1 ◊ this turn for each card put under one of yours', async () => {
        const [tamatoa, kanga] = [g.board('Tamatoa - Seeker of Shine'), g.board('Kanga - Peaceful Gatherer')];
        const lore = [stat(g, tamatoa, 'lore')];
        for (const card of [kanga, tamatoa]) { await g.use(card); lore.push(stat(g, tamatoa, 'lore')); }
        await g.pass();
        lore.push(stat(g, tamatoa, 'lore'));
        await g.use(g.board('Kanga - Peaceful Gatherer', g.opp));
        lore.push(stat(g, tamatoa, 'lore'));
        expect(lore).toEqual([1, 2, 3, 1, 1]);
    });

    it('Moana - Curious Explorer: you can ink from your discard, once a turn as usual', async () => {
        const [first, second, song] = [PLAIN, PLAIN, FIRE].map(name => g.add(g.me, name, Discard));
        await act(ActionType.InkCard, first);
        expect(first.zone).toBe(Discard);
        const moana = g.board('Moana - Curious Explorer');
        await act(ActionType.InkCard, song); // no inkwell symbol
        await act(ActionType.InkCard, first);
        await act(ActionType.InkCard, second);
        expect([song, first, second, moana].map(c => c.zone)).toEqual([Discard, Inkwell, Discard, Play]);
        expect([first.ready, g.me.discard.includes(first)]).toEqual([true, false]);
    });

    it.each(['top', 'bottom'])('Chief Tui - Weaving a Tale: %s, once during your turn', async place => {
        g.board('Chief Tui - Weaving a Tale');
        const [card] = deckTop(g, g.me, ITEM);
        g.answer = choice => offered(choice).includes('yes') ? ['yes'] : offered(choice).filter(id => id.includes(place)).slice(0, 1);
        await act(ActionType.InkCard, g.hand(PLAIN));
        expect([t.top(g.me) === card, g.me.deck[0] === card]).toEqual([place === 'top', place === 'bottom']);
        expect(g.asked.length).toBeGreaterThan(0);
        g.asked = [];
        const [, next] = deckTop(g, g.me, PLAIN, ITEM); // the first goes under Jiminy Cricket
        pick(g, g.add(g.me, SONG, Discard));
        await g.use(g.board('Jiminy Cricket - Ghost of Christmas Past')); // a second card this turn
        expect([t.top(g.me) === next, g.asked.some(c => offered(c).some(id => id.includes('top')))]).toEqual([true, false]);
        await g.pass();
        g.asked = [];
        await act(ActionType.InkCard, g.hand(PLAIN, g.opp));
        expect([g.asked.length, next.zone]).toEqual([0, Deck]);
    });
});
