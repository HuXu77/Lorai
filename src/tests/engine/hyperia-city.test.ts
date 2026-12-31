import { beforeEach, describe, expect, it } from 'vitest';
import { getValidActions } from '../../engine/ai/valid-actions';
import { ActionType, ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/**
 * Cards of set 14, Hyperia City, that need nothing new from the engine, played. What the set still loses is
 * listed in hyperia-city-gaps.ts.
 */
const SINGER = 'Gazelle - Pop Diva'; // Singer 4
const SONG = 'Magnificent, Marvelous'; // cost 4: gain 2 lore, draw a card
const SMALL = 'Simba - Protective Cub'; // cost 2, 2 ¤
const BIG = 'Yax - Concert Goer'; // cost 7, 7 ¤, 9 ⛉
const PLAIN = 'Abuelita - Loving Grandmother'; // 3 ¤, 3 ⛉
const ITEM = 'Dinglehopper';
const LOCATION = 'Khan Stadium - State of the Art';
const SUPER = 'Go Go Tomago - Working Late';
const DETECTIVE = 'Clawhauser - Safety Officer';

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });

const abilities = () => g.h.turnManager.abilitySystem;
const stat = (card: any, name: 'strength' | 'willpower' | 'lore') => { g.h.turnManager.recalculateEffects(); return abilities().getModifiedStat(card, name) as number; };
const has = (card: any, keyword: string) => abilities().hasKeyword(card, keyword);
const discard = (name: string, count = 1, player = g.me) => Array.from({ length: count }, () => g.add(player, name, ZoneType.Discard));
const deckTop = (...names: string[]) => names.map(name => { // the first one is on top
    const card = g.add(g.me, name, ZoneType.Deck);
    g.me.deck.splice(g.me.deck.indexOf(card), 1);
    return card;
}).reverse().map(card => { g.me.deck.push(card); return card; }).reverse();
const emptyHand = () => { g.me.hand.splice(0); };

describe('"While …" and "for each …" bonuses', () => {
    type Row = [card: string, name: 'strength' | 'willpower' | 'lore', bonus: number, unmet: () => void, met: () => void];
    it.each<Row>([
        ['Max Goof - Music Lover', 'lore', 1, () => g.board(VANILLA), () => g.board(SINGER)],
        ['P.J. Pete - Devoted Fan', 'lore', 1, () => g.board(SINGER, g.opp), () => g.board(SINGER)],
        ['Goofy - Enthusiastic Tourist', 'strength', 3, () => g.board(VANILLA), () => g.board(SINGER)],
        ['Dante - Strange and Endearing', 'lore', 1, () => discard(VANILLA, 9), () => discard(VANILLA, 10)],
        ['Dante - Loyal Alebrije', 'lore', 2, () => discard(VANILLA, 9), () => discard(VANILLA, 10)],
        ["Pepita - Imelda's Right Hand", 'strength', 2, () => discard(VANILLA, 9), () => discard(VANILLA, 10)],
        ['Max Goof - Karaoke Star', 'lore', 3, () => { discard(SONG, 4); discard(VANILLA); }, () => discard(SONG, 5)],
        ['Héctor Rivera - Gone to Pieces', 'lore', 1, () => discard(VANILLA), () => discard(SONG)],
        ['Hiro Hamada - Pioneering Inventor', 'lore', 1, () => g.board(ITEM, g.opp), () => g.board(ITEM)],
        ['Raya - Determined Explorer', 'lore', 2, () => g.board(LOCATION, g.opp), () => { g.board(LOCATION); g.board(LOCATION); }],
        ['Powerline - Megastar', 'lore', 2, () => g.board(SINGER, g.opp), () => { g.board(SINGER); g.board(SINGER); }],
    ])('%s: %s +%i', async (name, key, bonus, unmet, met) => {
        const card: any = g.board(name);
        const printed = g.h.getCard(name)![key]!;
        unmet();
        expect(stat(card, key), 'unmet').toBe(printed);
        met();
        expect(stat(card, key), 'met').toBe(printed + bonus);
    });

    it.each<[string, string, () => void, () => void]>([
        ['Nick Wilde - Providing Backup', 'Support', () => g.board(VANILLA), () => g.board(DETECTIVE)],
        ['Héctor Rivera - Gone to Pieces', 'Evasive', () => discard(VANILLA), () => discard(SONG)],
    ])('%s gains %s', (name, keyword, unmet, met) => {
        const card = g.board(name);
        unmet();
        g.h.turnManager.recalculateEffects();
        expect(has(card, keyword)).toBe(false);
        met();
        g.h.turnManager.recalculateEffects();
        expect(has(card, keyword)).toBe(true);
    });

    it('Edgar Balthazar has Resist +2 only while undamaged', () => {
        const edgar = g.board('Edgar Balthazar - Long-Suffering Butler');
        expect(abilities().getModifiedResist(edgar, g.me)).toBe(2);
        edgar.damage = 1;
        expect(abilities().getModifiedResist(edgar, g.me)).toBe(0);
    });

    it('Khan Stadium strengthens only the characters there', async () => {
        const stadium = g.board(LOCATION);
        const [here, away] = [g.board(PLAIN), g.board(PLAIN)];
        await g.move(here, stadium);
        expect([stat(here, 'strength'), stat(away, 'strength')]).toEqual([5, 3]);
    });
});

describe('When played', () => {
    it('Goofy - Knows the Band draws only with a Singer in play', async () => {
        emptyHand();
        await g.play('Goofy - Knows the Band');
        expect(g.me.hand).toHaveLength(0);
        g.board(SINGER);
        await g.play('Goofy - Knows the Band');
        expect(g.me.hand).toHaveLength(1);
    });

    it('Judy Hopps - Always Vigilant banishes 5 ¤ or more, and only after another character', async () => {
        const big = g.board(BIG, g.opp);
        const small = g.board(SMALL, g.opp);
        await g.play('Judy Hopps - Always Vigilant', big);
        expect(big.zone).toBe(ZoneType.Play);
        await g.play('Judy Hopps - Always Vigilant', big);
        expect([big.zone, small.zone]).toEqual([ZoneType.Discard, ZoneType.Play]);
    });

    it('Judy Hopps - Day Camp Instructor adds an exerted card to the inkwell only after another character', async () => {
        const ink = g.me.inkwell.length;
        await g.play('Judy Hopps - Day Camp Instructor');
        expect(g.me.inkwell).toHaveLength(ink);
        await g.play('Judy Hopps - Day Camp Instructor');
        expect(g.me.inkwell).toHaveLength(ink + 1);
        expect(g.me.inkwell[ink].ready).toBe(false);
    });

    it('Elisa Maza makes the opponent discard a non-character card, with another Detective', async () => {
        g.opp.hand.splice(0);
        const song = g.hand(SONG, g.opp);
        g.hand(VANILLA, g.opp);
        await g.play('Elisa Maza - Hardworking Detective');
        expect(g.opp.hand).toHaveLength(2);
        await g.play('Elisa Maza - Hardworking Detective');
        expect([song.zone, g.opp.hand.length]).toEqual([ZoneType.Discard, 1]);
    });

    it('Miguel Rivera - Accomplished Musician returns a character card, not another', async () => {
        emptyHand();
        const [song, character] = [...discard(SONG), ...discard(VANILLA)];
        await g.play('Miguel Rivera - Accomplished Musician');
        expect([song.zone, character.zone]).toEqual([ZoneType.Discard, ZoneType.Hand]);
    });

    it('Fred - Assembling the Team takes a Super character or an item, not another card', async () => {
        emptyHand();
        const [other, hero] = deckTop(VANILLA, SUPER, VANILLA, VANILLA);
        g.prefer.add(other.instanceId).add(hero.instanceId);
        await g.play('Fred - Assembling the Team');
        expect(g.me.hand.map((c: any) => c.fullName)).toEqual([SUPER]);
    });

    it("Owen Burnett returns a card with cost 2 or less, and doesn't have to", async () => {
        const [small, big] = [g.board(SMALL, g.opp), g.board(BIG, g.opp)];
        g.answer = choice => choice.options?.some((o: any) => o.id === small.instanceId) ? [] : undefined;
        await g.play("Owen Burnett - Xanatos's Assistant");
        expect(small.zone).toBe(ZoneType.Play);
        g.answer = undefined;
        await g.play("Owen Burnett - Xanatos's Assistant", small);
        expect([small.zone, big.zone]).toEqual([ZoneType.Hand, ZoneType.Play]);
    });

    it('Horace damages only a damaged opposing character', async () => {
        const [hurt, healthy] = [g.board(PLAIN, g.opp, { damage: 1 }), g.board(PLAIN, g.opp)];
        await g.play('Horace - Clumsy Clod');
        expect([hurt.damage, healthy.damage]).toEqual([2, 0]);
    });

    it('Tramp exerts a character with 1 ¤ or less, or gains Rush', async () => {
        const [weak, strong] = [g.board('Fru Fru - VIP Guest', g.opp), g.board(BIG, g.opp)];
        const exerting = await g.play('Tramp - Quick on His Feet', weak);
        expect([weak.ready, strong.ready, has(exerting, 'Rush')]).toEqual([false, true, false]);
        g.answer = choice => {
            const rush = choice.options?.find((o: any) => /Rush/.test(o.display ?? o.text ?? o.label ?? ''));
            return rush && [rush.id];
        };
        const rushing = await g.play('Tramp - Quick on His Feet');
        expect(has(rushing, 'Rush')).toBe(true);
    });

    it("Tía Victoria keeps a character from readying at its player's next turn only", async () => {
        const target = g.board(PLAIN, g.opp, { exerted: true });
        const other = g.board(PLAIN, g.opp, { exerted: true });
        await g.play('Tía Victoria - Disapproving Ancestor', target);
        await g.pass();
        expect([target.ready, other.ready]).toEqual([false, true]);
        await g.pass();
        await g.pass();
        expect(target.ready).toBe(true);
    });

    it('Toulouse stops opposing actions for one turn', async () => {
        await g.play('Toulouse - Rough and Tumble');
        await g.pass();
        await expect(g.play('Creative Inspiration')).rejects.toThrow();
        const [singer] = [g.board(BIG, g.opp), g.hand(SONG, g.opp)];
        const singing = () => getValidActions(g.h.turnManager, g.opp.id).some(a => a.type === ActionType.SingSong);
        expect([singer.ready, singing()], 'singing is not offered either').toEqual([true, false]);
        await g.pass();
        await g.pass();
        expect(singing()).toBe(true);
        await g.play('Creative Inspiration');
    });

    it('Max Goof - Karaoke Star draws 2 only if a song is discarded', async () => {
        emptyHand();
        g.hand(VANILLA);
        await g.play('Max Goof - Karaoke Star');
        expect(g.me.hand).toHaveLength(1);
        const song = g.hand(SONG);
        await g.play('Max Goof - Karaoke Star', song);
        expect([song.zone, g.me.hand.length]).toEqual([ZoneType.Discard, 3]);
    });

    it.each(['Rebecca Cunningham - Savvy Manager', 'Tiana - Restauranteur'])('%s discards only after drawing', async name => {
        emptyHand();
        const kept = g.hand(VANILLA);
        g.answer = choice => /draw/i.test(JSON.stringify(choice.prompt ?? '')) ? ['no'] : undefined;
        await g.play(name);
        expect([kept.zone, g.me.hand.length]).toEqual([ZoneType.Hand, 1]);
        g.answer = undefined;
        await g.play(name, kept);
        expect([kept.zone, g.me.hand.length]).toEqual([ZoneType.Discard, 1]);
    });

    it('Shere Khan - Khan Industries CEO lets a character challenge a ready one, this turn', async () => {
        const [attacker, target] = [g.board(BIG), g.board(PLAIN, g.opp)];
        await expect(g.challenge(attacker, target)).rejects.toThrow();
        await g.play('Shere Khan - Khan Industries CEO', attacker);
        await g.challenge(attacker, target);
        expect(target.zone).toBe(ZoneType.Discard);
    });

    it('Donald Duck gives Rush for the turn', async () => {
        const target = g.board(PLAIN);
        await g.play('Donald Duck - Taxi Driver', target);
        expect(has(target, 'Rush')).toBe(true);
        await g.pass();
        expect(has(target, 'Rush')).toBe(false);
    });

    it('Dante - Enthusiastic Stray adds 2 ¤ to a challenge this turn', async () => {
        const [first, second] = [g.board(PLAIN), g.board(PLAIN)];
        const targets = [g.board(BIG, g.opp, { exerted: true }), g.board(BIG, g.opp, { exerted: true })];
        await g.play('Dante - Enthusiastic Stray', first);
        await g.challenge(first, targets[0]);
        await g.challenge(second, targets[1]);
        expect(targets.map(t => t.damage)).toEqual([5, 3]);
    });

    it("Peter Pan's Shadow may exert an opposing character", async () => {
        const target = g.board(PLAIN, g.opp);
        g.answer = choice => choice.options?.some((o: any) => o.id === target.instanceId) ? [] : undefined;
        await g.play("Peter Pan's Shadow - Elusive Prankster");
        expect(target.ready).toBe(true);
        g.answer = undefined;
        await g.play("Peter Pan's Shadow - Elusive Prankster", target);
        expect(target.ready).toBe(false);
    });

    it('Priya Mangal may give -2 ¤', async () => {
        const target = g.board(PLAIN, g.opp);
        g.answer = () => [];
        await g.play('Priya Mangal - Immovable Fan');
        expect(stat(target, 'strength')).toBe(3);
        g.answer = undefined;
        await g.play('Priya Mangal - Immovable Fan', target);
        expect(stat(target, 'strength')).toBe(1);
    });

    it('Fred - Big Stomper may banish a location', async () => {
        const place = g.board(LOCATION, g.opp);
        g.answer = () => [];
        await g.play('Fred - Big Stomper');
        expect(place.zone).toBe(ZoneType.Play);
        g.answer = undefined;
        await g.play('Fred - Big Stomper', place);
        expect(place.zone).toBe(ZoneType.Discard);
    });

    it('Cinderella - Homespun Dressmaker leaves the card on top or puts it on the bottom', async () => {
        const pick = (where: RegExp) => (choice: any) => {
            const option = choice.options?.find((o: any) => where.test(`${o.id} ${o.display ?? ''}`));
            return option && [option.id];
        };
        const [card] = deckTop(SUPER);
        g.answer = pick(/top/i);
        await g.play('Cinderella - Homespun Dressmaker');
        expect(g.me.deck.at(-1)).toBe(card);
        g.answer = pick(/bottom/i);
        await g.play('Cinderella - Homespun Dressmaker');
        expect(g.me.deck[0]).toBe(card);
    });
});

describe('Whenever …', () => {
    it('Miguel Rivera - Promising Musician gains lore for his own songs only', async () => {
        const [miguel, other] = [g.board('Miguel Rivera - Promising Musician'), g.board(SINGER)];
        await g.play('Another Tale to Spin', undefined, { singer: other });
        expect(g.me.lore).toBe(0);
        await g.play('Another Tale to Spin', undefined, { singer: miguel });
        expect(g.me.lore).toBe(1);
    });

    it('Powerline returns a Singer from the discard once a turn', async () => {
        emptyHand();
        g.board('Powerline - Megastar');
        const [plain, first, second] = [...discard(PLAIN), ...discard(SINGER, 2)];
        g.prefer.add(plain.instanceId).add(first.instanceId);
        await g.play('Another Tale to Spin');
        expect([plain.zone, first.zone]).toEqual([ZoneType.Discard, ZoneType.Hand]);
        await g.play('Another Tale to Spin');
        expect(second.zone).toBe(ZoneType.Discard);
    });

    it.each([['Mr. Manchas - Service with a Smile', BIG, ITEM], ['Honey Lemon - Endlessly Curious', ITEM, BIG]])(
        '%s makes the next %s cheaper, once', async (name, cheaper, same) => {
            await g.quest(g.board(name));
            const [a, b] = [g.hand(cheaper), g.hand(same)];
            const printed = g.h.getCard(cheaper)!.cost;
            expect([g.cost(a), g.cost(b)]).toEqual([printed - 1, g.h.getCard(same)!.cost]);
            await g.play(cheaper);
            expect(g.cost(a)).toBe(printed);
        });

    it('Belle - Exceptional Writer: the next action costs 2 less when she exerts', async () => {
        const belle = g.board('Belle - Exceptional Writer');
        const action = g.hand('Creative Inspiration');
        expect(g.cost(action)).toBe(7);
        await g.quest(belle);
        expect(g.cost(action)).toBe(5);
    });

    it('Nick Wilde - Toy Drive Officer draws after two characters, not one', async () => {
        g.board('Nick Wilde - Toy Drive Officer');
        emptyHand();
        await g.play(PLAIN);
        await g.pass();
        expect(g.me.hand).toHaveLength(0);
        await g.pass();
        emptyHand();
        await g.play(PLAIN);
        await g.play(PLAIN);
        await g.pass();
        expect(g.me.hand).toHaveLength(1);
    });

    it('Goofy - Dancing Superstar gives +1 ◊ to other Singers, this turn', async () => {
        const [goofy, singer, plain] = [g.board('Goofy - Dancing Superstar'), g.board(SINGER), g.board(PLAIN)];
        await g.quest(goofy);
        expect([stat(goofy, 'lore'), stat(singer, 'lore'), stat(plain, 'lore')]).toEqual([2, 2, 2]);
        await g.pass();
        expect(stat(singer, 'lore')).toBe(1);
    });

    it('Sir Ector draws when he banishes on his own turn', async () => {
        const ector = g.board('Sir Ector - Blustery Knight');
        const [tough, weak] = [g.board(BIG, g.opp, { exerted: true }), g.board(PLAIN, g.opp, { exerted: true })];
        emptyHand();
        await g.challenge(ector, weak);
        expect(g.me.hand).toHaveLength(1);
        const second = g.board('Sir Ector - Blustery Knight');
        await g.challenge(second, tough);
        expect(g.me.hand).toHaveLength(1);
    });

    it('Lester the Possum costs the opponent 2 lore when challenged and banished', async () => {
        g.board('Lester the Possum - Park Mascot', g.me, { exerted: true });
        g.board('Lester the Possum - Park Mascot', g.me, { exerted: true });
        const [weak, strong] = [g.board(SMALL, g.opp), g.board(BIG, g.opp)];
        g.opp.lore = 5;
        await g.pass();
        await g.challenge(weak, g.me.play[0]);
        expect(g.opp.lore).toBe(5);
        await g.challenge(strong, g.me.play[1]);
        expect(g.opp.lore).toBe(3);
    });

    it('Institute of Technology returns an item when a Super character quests there, once a turn', async () => {
        const lab = g.board("Institute of Technology - Honey Lemon's Lab");
        const [hero, second, plain] = [g.board(SUPER), g.board(SUPER), g.board(PLAIN)];
        for (const card of [hero, second, plain]) await g.move(card, lab);
        discard(VANILLA);
        const items = discard(ITEM, 2);
        const back = () => items.filter(c => c.zone === ZoneType.Hand).length;
        await g.quest(plain);
        expect(back()).toBe(0);
        await g.quest(hero);
        expect(back()).toBe(1);
        await g.quest(second);
        expect(back()).toBe(1);
    });

    it("Merlin's Shop and Smithy draws and gives lore for the first character that moves there", async () => {
        const shop = g.board("Merlin's Shop and Smithy - Magical Market");
        emptyHand();
        await g.move(g.board(PLAIN), shop);
        expect([g.me.lore, g.me.hand.length]).toEqual([1, 1]);
        await g.move(g.board(PLAIN), shop);
        expect([g.me.lore, g.me.hand.length]).toEqual([1, 1]);
    });

    it.each(['Lexington - Fearless Flier', 'Brooklyn - Full Throttle', 'Demona - Imperious Spellcaster'])(
        "%s can't ready with 3 or more cards in hand", async name => {
            for (const [cards, ready] of [[2, false], [1, true]] as const) { // plus the card drawn after readying
                g = await Game.start();
                const gargoyle = g.board(name, g.me, { exerted: true });
                emptyHand();
                for (let i = 0; i < cards + 1; i++) g.hand(VANILLA);
                await g.pass();
                await g.pass();
                expect(gargoyle.ready, `${cards + 1} cards in hand`).toBe(ready);
            }
        });
});

it('Mickey Mouse - Best in Town is Adventurous: he must quest before the turn ends, and can\'t challenge', async () => {
    const mickey = g.board('Mickey Mouse - Best in Town');
    const target = g.board(PLAIN, g.opp, { exerted: true });
    await expect(g.challenge(mickey, target)).rejects.toThrow();
    await g.pass();
    expect(g.active).toBe(g.me);
    await g.quest(mickey);
    await g.pass();
    expect(g.active).toBe(g.opp);
});

describe('Actions and items', () => {
    it("Mim's Malice moves damage to an opposing character", async () => {
        const [from, to] = [g.board(BIG, g.me, { damage: 4 }), g.board(BIG, g.opp)];
        g.answer = choice => {
            const ids = (choice.options ?? []).map((o: any) => o.id);
            return ids.includes(from.instanceId) ? [from.instanceId] : ids.includes(to.instanceId) ? [to.instanceId] : undefined;
        };
        await g.play("Mim's Malice");
        expect([from.damage, to.damage]).toEqual([1, 3]);
    });

    it('Never Gonna Let You Cry returns up to 2 characters with cost 2 or less', async () => {
        emptyHand();
        const [big, a, b] = [...discard(BIG), ...discard(SMALL, 2)];
        g.answer = choice => {
            const ids = (choice.options ?? []).filter((o: any) => o.valid !== false).map((o: any) => o.id);
            return ids.includes(a.instanceId) ? ids.slice(0, choice.max) : undefined;
        };
        await g.play('Never Gonna Let You Cry');
        expect([big, a, b].map(c => c.zone)).toEqual([ZoneType.Discard, ZoneType.Hand, ZoneType.Hand]);
    });

    it('Intimidation Tactics banishes 2 ¤ or less only', async () => {
        const [big, small] = [g.board(BIG, g.opp), g.board(SMALL, g.opp)];
        g.prefer.add(big.instanceId);
        await g.play('Intimidation Tactics');
        expect([big.zone, small.zone]).toEqual([ZoneType.Play, ZoneType.Discard]);
    });

    it("Belle's City Guide gives lore only after an action", async () => {
        await g.use(g.board("Belle's City Guide"));
        expect(g.me.lore).toBe(0);
        await g.play('Creative Inspiration');
        await g.use(g.board("Belle's City Guide"));
        expect(g.me.lore).toBe(1);
    });

    it('The Torn Corner draws only with 10 cards in the discard', async () => {
        emptyHand();
        await g.use(g.board('The Torn Corner'));
        expect(g.me.hand).toHaveLength(0);
        discard(VANILLA, 10);
        await g.use(g.board('The Torn Corner'));
        expect(g.me.hand).toHaveLength(1);
    });

    it('Rivera Family Photo puts 2 cards into the discard, or gives lore with 10 there', async () => {
        const choose = (text: RegExp) => (choice: any) => {
            const option = choice.options?.find((o: any) => text.test(JSON.stringify(o)));
            return option && [option.id];
        };
        g.answer = choose(/top 2 cards/);
        await g.use(g.board('Rivera Family Photo'));
        expect([g.me.discard.length, g.me.lore]).toEqual([2, 0]);
        g.answer = choose(/gain 1 lore/i);
        await g.use(g.board('Rivera Family Photo'));
        expect(g.me.lore).toBe(0);
        discard(VANILLA, 8);
        await g.use(g.board('Rivera Family Photo'));
        expect(g.me.lore).toBe(1);
    });

    it('Upgraded Chem Purse needs another item to banish, and finds an item', async () => {
        const purse = g.board('Upgraded Chem Purse');
        await expect(g.use(purse)).rejects.toThrow();
        const other = g.board(ITEM);
        emptyHand();
        deckTop(VANILLA, 'Pirate Plane', VANILLA, VANILLA);
        await g.use(purse);
        expect(other.zone).toBe(ZoneType.Discard);
        expect(g.me.hand.map((c: any) => c.fullName)).toEqual(['Pirate Plane']);
    });

    it('Pirate Plane gives Alert this turn', async () => {
        const target = g.board(PLAIN);
        await g.use(g.board('Pirate Plane'), target);
        expect(has(target, 'Alert')).toBe(true);
        await g.pass();
        expect(has(target, 'Alert')).toBe(false);
    });

    it('Demona pays a card to give a Gargoyle Rush and Evasive until her next turn', async () => {
        const demona = g.board('Demona - Imperious Spellcaster');
        const plain = g.board(PLAIN);
        emptyHand();
        await expect(g.use(demona)).rejects.toThrow();
        const cost = g.hand(VANILLA);
        g.prefer.add(plain.instanceId);
        await g.use(demona);
        expect(cost.zone).toBe(ZoneType.Discard);
        expect([has(demona, 'Rush'), has(demona, 'Evasive'), has(plain, 'Evasive')]).toEqual([true, true, false]);
        await g.pass();
        expect(has(demona, 'Evasive')).toBe(true);
        await g.pass();
        expect(has(demona, 'Evasive')).toBe(false);
    });

    it('Khan Industries protects the characters there from challenges, and no others', async () => {
        const place = g.board('Khan Industries - Greenway Landmark');
        const [here, away] = [g.board(PLAIN), g.board(PLAIN)];
        await g.move(here, place);
        here.ready = away.ready = false;
        await g.pass();
        await expect(g.challenge(g.board(BIG, g.opp), here)).rejects.toThrow();
        await g.challenge(g.board(BIG, g.opp), away);
        expect(away.zone).toBe(ZoneType.Discard);
    });

    it('Brooklyn pays 6 ⬡ for 1 lore', async () => {
        const brooklyn = g.board('Brooklyn - Full Throttle');
        await g.use(brooklyn);
        expect(g.me.lore).toBe(1);
        expect(g.me.inkwell.filter((c: any) => !c.ready)).toHaveLength(6);
    });

    it('Hyperia City Express: its first ability moves a character for free', async () => {
        const [place, mover] = [g.board(LOCATION), g.board(PLAIN)];
        g.prefer.add(mover.instanceId);
        await g.use(g.board('Hyperia City Express'));
        expect(mover.locationId).toBe(place.instanceId);
        expect(g.me.inkwell.every((c: any) => c.ready)).toBe(true);
    });

    it('Héctor Rivera - Street Musician: the top card goes to the discard, if you like', async () => {
        const deck = g.me.deck.length;
        g.answer = () => ['no'];
        await g.play('Héctor Rivera - Street Musician');
        expect(g.me.deck.length).toBe(deck);
        g.answer = () => ['yes'];
        const top = g.add(g.me, PLAIN, ZoneType.Deck);
        await g.play('Héctor Rivera - Street Musician');
        expect(top.zone).toBe(ZoneType.Discard);
    });

    it.each([[true, 'stops'], [false, 'does not stop']])('Mr. Big, all ink exerted: %s, %s a challenge in the next turn', async exerted => {
        g.board('Mr. Big - Distribution Magnate');
        const [target, challenger] = [g.board(PLAIN), g.board(BIG, g.opp)];
        target.ready = false;
        g.me.inkwell.forEach((ink: any) => { ink.ready = !exerted; });
        await g.pass();
        if (exerted) await expect(g.challenge(challenger, target)).rejects.toThrow();
        else {
            await g.challenge(challenger, target);
            expect(target.zone).toBe(ZoneType.Discard);
        }
    });
});
