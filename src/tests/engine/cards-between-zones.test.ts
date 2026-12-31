import { beforeEach, describe, expect, it } from 'vitest';
import { getValidActions } from '../../engine/ai/valid-actions';
import { ActionType, ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Cards that move cards between deck, hand, discard, inkwell and play, played. */
const SONG = 'Magnificent, Marvelous'; // cost 4
const SHORT_SONG = 'You Can Fly!'; // cost 2
const SINGER = 'Gazelle - Pop Diva'; // Singer 4
const LOCATION = 'Khan Stadium - State of the Art';

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });

const discard = (name: string, count = 1, player = g.me) => Array.from({ length: count }, () => g.add(player, name, ZoneType.Discard));
const names = (cards: any[]) => cards.map(card => card.fullName);
/** Put these on the deck; the first one is on top. */
const deckTop = (player: any, ...cards: string[]) => cards.map(name => {
    const card = g.add(player, name, ZoneType.Deck);
    player.deck.splice(player.deck.indexOf(card), 1);
    return card;
}).reverse().map(card => { player.deck.push(card); return card; }).reverse();
const top = (player = g.me) => player.deck[player.deck.length - 1];

describe('an action goes into the discard once it is over', () => {
    it.each([[9, 2], [10, 3]])('Everyone Knows Juanita with %i cards in the discard: draw %i', async (cards, drawn) => {
        discard(VANILLA, cards);
        const song = await g.play('Everyone Knows Juanita');
        expect(g.me.hand).toHaveLength(drawn);
        expect([song.zone, g.me.discard.length, g.me.resolving]).toEqual([ZoneType.Discard, cards + 1, []]);
    });

    it('sung, too', async () => {
        discard(VANILLA, 9);
        await g.play('Everyone Knows Juanita', undefined, { singer: g.board('Yax - Concert Goer') });
        expect([g.me.hand.length, g.me.discard.length]).toEqual([2, 10]);
    });
});

describe('from the hand into the inkwell', () => {
    it.each(['Tipo - Growing Son', 'Daisy Duck - Savvy Investor'])('%s: exerted, if you want', async name => {
        const [first, second] = [g.hand(VANILLA), g.hand(SONG)];
        const ink = g.me.inkwell.length;
        g.prefer.add(second.instanceId);
        await g.play(name);
        expect([second.zone, second.ready, first.zone, g.me.inkwell.length]).toEqual([ZoneType.Inkwell, false, ZoneType.Hand, ink + 1]);
        g.answer = () => [];
        await g.play(name);
        expect(first.zone).toBe(ZoneType.Hand);
    });

    it('Winnie the Pooh and Fishbone Quill: ready', async () => {
        const [a, b] = [g.hand(SONG), g.hand(SONG)];
        g.prefer.add(a.instanceId);
        await g.quest(g.board('Winnie the Pooh - Having a Think'));
        expect([a.zone, a.ready, b.zone]).toEqual([ZoneType.Inkwell, true, ZoneType.Hand]);
        await g.use(g.board('Fishbone Quill'));
        expect([b.zone, b.ready]).toEqual([ZoneType.Inkwell, true]);
    });

    it('HeiHei - Expanded Consciousness: the whole hand, exerted', async () => {
        const hand = [g.hand(SONG), g.hand(VANILLA), g.hand(SONG)];
        await g.play('HeiHei - Expanded Consciousness');
        expect(hand.map(card => [card.zone, card.ready])).toEqual(hand.map(() => [ZoneType.Inkwell, false]));
        expect(g.me.hand).toEqual([]);
    });
});

const SMALL = 'Simba - Protective Cub'; // cost 2, 2 ¤
const PLAIN = 'Abuelita - Loving Grandmother'; // cost 3, 3 ¤
const ITEM = 'Dinglehopper';
const PHOTO = 'Rivera Family Photo';

const abilities = () => g.h.turnManager.abilitySystem;
const lore = (card: any) => { g.h.turnManager.recalculateEffects(); return abilities().getModifiedStat(card, 'lore') as number; };
const strength = (card: any) => { g.h.turnManager.recalculateEffects(); return abilities().getModifiedStat(card, 'strength') as number; };
const zones = (...cards: any[]) => cards.map(card => card.zone);
const { Hand, Deck, Discard, Inkwell, Play } = ZoneType;
/** Answers in the order of the questions: ids or cards; 'yes' and 'no' for a yes/no. The last one repeats. */
const answers = (...given: (any[] | string)[]) => {
    g.answer = () => {
        const next = given.length > 1 ? given.shift()! : given[0];
        return typeof next === 'string' ? [next] : next.map((one: any) => one.instanceId ?? one);
    };
};
const offered = (choice = g.asked[g.asked.length - 1]) => choice.options.filter((o: any) => o.valid !== false).map((o: any) => o.id);

describe('looking at the top of the deck', () => {
    it('Priscilla: one into the hand, the other into the inkwell, exerted, if you want', async () => {
        const [a, b] = deckTop(g.me, SONG, SMALL);
        const priscilla = await g.play('Priscilla - Efficient Clerk');
        expect(priscilla.ready).toBe(false);
        priscilla.ready = true; priscilla.turnPlayed = -1;
        answers('yes', [b]);
        await g.quest(priscilla);
        expect([...zones(a, b), a.ready]).toEqual([Inkwell, Hand, false]);
    });

    it('Priscilla: declined, nothing moves', async () => {
        const [a, b] = deckTop(g.me, SONG, SMALL);
        answers('no');
        await g.quest(g.board('Priscilla - Efficient Clerk'));
        expect(zones(a, b)).toEqual([Deck, Deck]);
        expect(top()).toBe(a);
    });

    it.each(['top', 'bottom'])('Cinderella: the other one on the %s', async place => {
        g.board('Cinderella - Unintentional Icon');
        const [a, b] = deckTop(g.me, SONG, SMALL);
        g.answer = choice => {
            const ids = choice.options?.map((o: any) => o.id) ?? [];
            if (ids.includes(b.instanceId) && ids.includes(a.instanceId)) return [b.instanceId];
            return ids.find((id: string) => id.includes(place)) ? [ids.find((id: string) => id.includes(place))] : ids.includes(a.instanceId) ? [] : undefined;
        };
        await g.pass();
        expect([...zones(a, b), b.ready]).toEqual([Deck, Inkwell, false]);
        expect(place === 'top' ? top() : g.me.deck[0]).toBe(a);
    });

    it('Everything Else Is Obsolete: inkwell, top and bottom', async () => {
        const [a, b, c] = deckTop(g.me, SONG, SMALL, PLAIN);
        answers([c], [b]);
        await g.play('Everything Else Is Obsolete');
        expect([...zones(a, b, c), c.ready]).toEqual([Deck, Deck, Inkwell, false]);
        expect([top(), g.me.deck[0]]).toEqual([b, a]);
    });

    it('Héctor: on a quest, and only on the first song each turn', async () => {
        const hector = g.board('Héctor Rivera - Worldwide Sensation');
        const [a, b, c] = deckTop(g.me, SMALL, SONG, PLAIN);
        g.answer = choice => choice.type === 'choose_card_from_zone' ? [b.instanceId] : undefined;
        await g.quest(hector);
        expect(zones(a, b, c)).toEqual([Discard, Hand, Discard]);
        expect(g.asked[0].options.filter((o: any) => o.valid).map((o: any) => o.id)).toEqual([b.instanceId]);
        g.answer = undefined;
        for (const looks of [1, 0]) {
            hector.ready = true;
            const deck = g.me.deck.length;
            await g.play('You Can Fly!', undefined, { singer: hector });
            expect(deck - g.me.deck.length, 'cards that left the deck').toBe(looks * 3);
        }
    });

    it('Duchess: the top card on the top or the bottom', async () => {
        const [a] = deckTop(g.me, SONG);
        g.answer = choice => [choice.options.map((o: any) => o.id).find((id: string) => /bottom/.test(id)) ?? choice.options[0].id];
        await g.quest(g.board('Duchess - Cosmopolitan Cat'));
        expect(g.asked).toHaveLength(1);
        expect(g.me.deck[0]).toBe(a);
    });

    it('Duchess: +1 ◊ with the highest cost, or tied for it', () => {
        const duchess = g.board('Duchess - Cosmopolitan Cat'); // cost 1
        expect(lore(duchess)).toBe(2);
        g.board(PLAIN, g.opp);
        expect(lore(duchess)).toBe(1);
        g.board(PLAIN);
        expect(lore(duchess)).toBe(2);
        g.board(VANILLA, g.opp);
        expect(lore(duchess)).toBe(1);
    });

    it('Russell: takes the characters, the rest goes to the bottom', async () => {
        const [a, b] = deckTop(g.me, SONG, SMALL);
        await g.use(g.board('Russell - Finding Adventure'));
        expect(zones(a, b)).toEqual([Deck, Hand]);
        expect(g.me.deck[0]).toBe(a);
    });

    it.each([
        ['Abby Park - Intense Fan', SINGER, true], ['Abby Park - Intense Fan', SONG, true],
        ['Abby Park - Intense Fan', SMALL, false], ['Abby Park - Intense Fan', 'Scram!', false],
        ['Belle - Reflective Writer', "Belle's City Guide", true], ['Belle - Reflective Writer', 'Scram!', true],
        ['Belle - Reflective Writer', ITEM, false], ['Belle - Reflective Writer', SMALL, false],
    ])('%s reveals %s: may take it %s', async (name, revealed, taken) => {
        const [card] = deckTop(g.me, revealed);
        await g.play(name);
        expect(g.asked).toHaveLength(taken ? 1 : 0);
        expect(card.zone).toBe(taken ? Hand : Deck);
        const [declined] = deckTop(g.me, revealed);
        answers('no');
        await g.play(name);
        expect(g.me.deck[0]).toBe(declined);
    });

    it("O'Malley: the highest cost goes to its player's hand, the other to the bottom", async () => {
        const [[mine], [theirs]] = [deckTop(g.me, SMALL), deckTop(g.opp, PLAIN)];
        await g.quest(g.board("Thomas O'Malley - Savvy Vagabond"));
        expect(zones(mine, theirs)).toEqual([Deck, Hand]);
        expect([g.me.deck[0], g.opp.hand.includes(theirs)]).toEqual([mine, true]);
    });

    it("O'Malley: both when they are tied", async () => {
        const [[mine], [theirs]] = [deckTop(g.me, SMALL), deckTop(g.opp, SMALL)];
        await g.quest(g.board("Thomas O'Malley - Savvy Vagabond"));
        expect([g.me.hand, g.opp.hand]).toEqual([[mine], [theirs]]);
    });

    it('Never Too Far Apart: up to 3 characters with Singer of the top 9', async () => {
        const cards = deckTop(g.me, SINGER, SMALL, SINGER, SONG, SINGER, SINGER, SMALL, SMALL, SMALL, SINGER);
        const singers = [0, 2, 4, 5].map(i => cards[i]);
        g.answer = choice => choice.type === 'choose_card_from_zone' ? singers.slice(1).map(c => c.instanceId) : undefined;
        await g.play('Never Too Far Apart');
        expect(offered(g.asked[0])).toEqual(singers.map(c => c.instanceId));
        expect(g.asked[0]).toMatchObject({ min: 0, max: 3 });
        expect(g.me.hand).toEqual(singers.slice(1));
        expect(top()).toBe(cards[9]);
    });
});

describe('hands', () => {
    it('Shed Your Weary Load: the opponent discards everything but characters', async () => {
        const hand = [SONG, SMALL, ITEM, LOCATION, PLAIN].map(name => g.hand(name, g.opp));
        await g.play('Shed Your Weary Load');
        expect(zones(...hand)).toEqual([Discard, Hand, Discard, Discard, Hand]);
        expect(g.opp.handRevealed).toBe(true);
    });

    it("Madam Mim: the opponent's hand is shown for the turn, yours is not", async () => {
        g.hand(SONG, g.opp);
        await g.play('Madam Mim - Nosy Neighbor');
        expect([g.opp.handRevealed, g.me.handRevealed]).toEqual([true, false]);
        await g.pass();
        expect(g.opp.handRevealed).toBe(false);
    });

    it.each([[SMALL, 'Simba - Rightful Heir', 1], [SMALL, PLAIN, 0]])('Rapunzel: %s chosen, %s revealed: draws %i', async (chosen, revealed, drawn) => {
        const [other, card] = [g.board(chosen, g.opp), g.hand(revealed)];
        g.hand(SONG);
        const rapunzel = g.board('Rapunzel - Outgoing Artist');
        answers([other], [card]);
        await g.quest(rapunzel);
        expect(offered(g.asked[0])).toEqual([other.instanceId]);
        expect(offered(g.asked[1])).toEqual([card.instanceId]);
        expect(g.me.hand).toHaveLength(2 + drawn);
    });

    it('Rapunzel: choosing nobody, nothing is revealed', async () => {
        g.board(SMALL); g.hand(SMALL);
        answers([]);
        await g.quest(g.board('Rapunzel - Outgoing Artist'));
        expect([g.asked.length, g.me.hand.length]).toEqual([1, 1]);
    });

    it("Merlin's Wand: 1 ⬡ less for the next card with the name of the two revealed", async () => {
        const wand = g.board("Merlin's Wand");
        g.hand(SMALL); g.hand(PLAIN);
        await expect(g.use(wand)).rejects.toThrow();
        expect(wand.ready).toBe(true);
        const [simba, plain] = [g.hand('Simba - Rightful Heir'), g.me.hand[1]];
        const [cost, other] = [g.cost(simba), g.cost(plain)];
        await g.use(wand);
        expect([g.cost(simba), g.cost(plain), g.me.hand.length, wand.ready]).toEqual([cost - 1, other, 3, false]);
        await g.play('Simba - Rightful Heir');
        expect(g.cost(simba)).toBe(cost);
    });

    it("Merlin's Wand: you choose between two pairs", async () => {
        const [simba, , plain] = [g.hand(SMALL), g.hand(SMALL), g.hand(PLAIN), g.hand(PLAIN)];
        const [cost, other] = [g.cost(simba), g.cost(plain)];
        g.prefer.add(plain.instanceId);
        await g.use(g.board("Merlin's Wand"));
        expect([g.cost(simba), g.cost(plain)]).toEqual([cost, other - 1]);
    });
});

describe('the inkwell', () => {
    it.each([[true, true], [true, false], [false, false]])('Minnie: looks %s, takes one %s', async (looks, takes) => {
        g.board('Minnie Mouse - Urban Visionary', g.me, { exerted: true });
        const card = g.me.inkwell[3];
        g.answer = choice => choice.options?.some((o: any) => o.id === card.instanceId) ? (takes ? [card.instanceId] : []) : [looks ? 'yes' : 'no'];
        await g.pass();
        expect([card.zone, g.me.inkwell.some((c: any) => c.ready)]).toEqual([takes ? Hand : Inkwell, !looks]);
    });

    it('Minnie: not while she is ready', async () => {
        g.board('Minnie Mouse - Urban Visionary');
        await g.pass();
        expect(g.asked).toEqual([]);
    });

    it.each(['Scram!', 'Bellwether - Highly Qualified'])("%s: an opposing character with cost 2 or less, into their player's inkwell", async name => {
        const [small, plain, mine] = [g.board(SMALL, g.opp), g.board(PLAIN, g.opp), g.board(SMALL)];
        await g.play(name);
        expect(offered(g.asked[0])).toEqual([small.instanceId]);
        expect([...zones(small, plain, mine), small.ready, g.opp.inkwell.includes(small)]).toEqual([Inkwell, Play, Play, false, true]);
    });

    it('Bellwether: may decline', async () => {
        const small = g.board(SMALL, g.opp);
        answers([]);
        await g.play('Bellwether - Highly Qualified');
        expect(small.zone).toBe(Play);
    });

    it("Clarabelle: the item's player gets the top card of their deck into the inkwell", async () => {
        const item = g.board(ITEM, g.opp);
        const [mine, theirs] = [top(), top(g.opp)];
        await g.play('Clarabelle - Out for a Stroll');
        expect([...zones(item, mine, theirs), theirs.ready, g.opp.inkwell.includes(theirs)]).toEqual([Discard, Deck, Inkwell, false, true]);
        const other = g.board(ITEM, g.opp);
        const next = top(g.opp);
        answers([]);
        await g.play('Clarabelle - Out for a Stroll');
        expect(zones(other, next)).toEqual([Play, Deck]);
    });

    it('Spyglass Hat: for itself and each item with a new name', async () => {
        const hand = [SONG, SONG, SONG].map(name => g.hand(name));
        const inked = () => hand.filter(c => c.zone === Inkwell).length;
        await g.play('Spyglass Hat');
        expect([inked(), hand[0].ready]).toEqual([1, false]);
        await g.play(ITEM);
        expect(inked()).toBe(2);
        await g.play(ITEM);
        expect(inked()).toBe(2);
        await g.play(PLAIN);
        expect(inked()).toBe(2);
    });

    it('Ariel - Collector of Oddities draws only for an item with a new name', async () => {
        g.board('Ariel - Collector of Oddities');
        await g.play(ITEM);
        expect(g.me.hand).toHaveLength(1);
        await g.play(ITEM);
        expect(g.me.hand).toHaveLength(1);
    });
});

describe('the bottom of a deck', () => {
    it.each(['Shere Khan - Ruthless Entrepreneur', 'Above the Crowd'])('%s: an opposing character with 3 ¤ or less', async name => {
        const [plain, big, mine] = [g.board(PLAIN, g.opp), g.board(VANILLA, g.opp), g.board(SMALL)];
        await g.play(name);
        expect(offered(g.asked[0])).toEqual([plain.instanceId]);
        expect(zones(plain, big, mine)).toEqual([Deck, Play, Play]);
        expect(g.opp.deck[0]).toBe(plain);
    });
});

describe('the discard pile', () => {
    const MILL = 'Preston Whitmore - Expedition Financier'; // you may put the top 2 cards of your deck into your discard

    it('Mamá Coco: +1 ◊ this turn, once however many cards', async () => {
        const coco = g.board('Mamá Coco - Visiting the Park');
        await g.play(MILL);
        expect(lore(coco)).toBe(2);
        await g.play('Though I Have to Say Goodbye', coco);
        expect(lore(coco)).toBe(3);
        await g.pass();
        expect(lore(coco)).toBe(1);
    });

    it("Mamá Coco: not for discards, nor for the opponent's deck", async () => {
        const coco = g.board('Mamá Coco - Visiting the Park');
        g.hand(SONG);
        await g.play('Bruno Madrigal - Unspeakable Seer'); // each opposing player puts 3 cards into their discard
        await g.play('A Very Merry Unbirthday');
        expect(g.opp.discard.length).toBe(5);
        expect(lore(coco)).toBe(1);
    });

    it('Mamá Coco: when the rest of the cards looked at go there', async () => {
        const coco = g.board('Mamá Coco - Visiting the Park');
        await g.play('The Cold Never Bothered Me');
        expect(lore(coco)).toBe(2);
    });

    it('Aurora: a song played this turn with cost 3 or less', async () => {
        discard(SHORT_SONG);
        const [short] = [await g.play(SHORT_SONG), await g.play(SONG)];
        const hand = g.me.hand.length;
        await g.play('Aurora - Delightful Musician');
        expect(offered(g.asked[g.asked.length - 1])).toEqual([short.instanceId]);
        expect([short.zone, g.me.hand.length]).toEqual([Hand, hand + 1]);
    });

    it('Aurora: gains 1 lore at the end of a turn with a song', async () => {
        g.board('Aurora - Delightful Musician');
        await g.play(SHORT_SONG);
        const before = g.me.lore;
        await g.pass();
        expect(g.me.lore).toBe(before + 1);
    });

    it('Mamá Imelda: 3 cards on the bottom, in the order chosen, or she is banished', async () => {
        const [a, b, c, d] = discard(SMALL, 4);
        g.answer = choice => choice.options.some((o: any) => o.id === a.instanceId) ? [c, a, b].map(card => card.instanceId) : [choice.options[0].id];
        const first = await g.play('Mamá Imelda - No-Nonsense Ancestor');
        expect([first.zone, ...zones(a, b, c, d)]).toEqual([Play, Deck, Deck, Deck, Discard]);
        expect(new Set(g.me.deck.slice(0, 3))).toEqual(new Set([a, b, c]));
        const second = await g.play('Mamá Imelda - No-Nonsense Ancestor'); // 1 card left
        expect(zones(second, d)).toEqual([Discard, Discard]);
        discard(SMALL, 2);
        g.answer = choice => [choice.options[1].id];
        const third = await g.play('Mamá Imelda - No-Nonsense Ancestor');
        expect(third.zone).toBe(Discard);
    });

    it.each([[true, true, Play], [true, false, Discard], [false, true, Discard]])('The Torn Corner: photo %s, wanted %s', async (photo, wanted, zone) => {
        if (photo) g.board(PHOTO);
        const [corner] = deckTop(g.me, 'The Torn Corner');
        const ink = g.me.inkwell.filter((c: any) => c.ready).length;
        g.answer = choice => /Torn Corner/.test(JSON.stringify([choice.prompt, choice.source?.card?.name])) ? [wanted ? 'yes' : 'no'] : undefined;
        await g.play(MILL);
        expect(corner.zone).toBe(zone);
        expect(ink - g.me.inkwell.filter((c: any) => c.ready).length).toBe(g.h.getCard(MILL)!.cost);
    });

    it('The Torn Corner: not when it is discarded, nor when another card is milled', async () => {
        g.board(PHOTO);
        const [corner] = discard('The Torn Corner');
        await g.play(MILL);
        expect(corner.zone).toBe(Discard);
    });

    it.each([[LOCATION, true, Play], [LOCATION, false, Discard], [SMALL, true, Discard]])('Tiana: %s discarded, wanted %s', async (name, wanted, zone) => {
        const card = g.hand(name);
        g.answer = choice => choice.options?.some((o: any) => o.id === card.instanceId) ? [card.instanceId]
            : /Play .+ for free\?$/.test(choice.prompt) ? [wanted ? 'yes' : 'no'] : ['yes'];
        await g.play('Tiana - Party Hostess');
        expect([card.zone, g.me.hand.length]).toEqual([zone, 2]);
    });

    it('Tiana: declining to draw, nothing is discarded', async () => {
        const card = g.hand(LOCATION);
        answers('no');
        await g.play('Tiana - Party Hostess');
        expect([card.zone, g.me.hand.length]).toEqual([Hand, 1]);
    });

    it('Un Poco Loco: both return if one costs 3 or less', async () => {
        const [plain, big, other] = [g.board(PLAIN), g.board(VANILLA), g.board('Yax - Concert Goer')];
        answers([big, other]);
        await g.play('Un Poco Loco');
        expect(zones(plain, big, other)).toEqual([Play, Play, Play]);
        answers([plain, big]);
        await g.play('Un Poco Loco');
        expect(zones(plain, big, other)).toEqual([Hand, Hand, Play]);
    });

    it('Remember Me: characters from the discard, exerted, one of each name', async () => {
        const [simba, again, plain, song] = [...discard(SMALL, 2), ...discard(PLAIN), ...discard(SONG)];
        const heir = g.hand('Simba - Rightful Heir');
        const act = (card: any) => g.h.turnManager.resolveAction({ playerId: g.me.id, type: ActionType.PlayCard, cardId: card.instanceId } as any);
        const playable = () => getValidActions(g.h.turnManager, g.me.id).filter(a => a.type === ActionType.PlayCard).map(a => a.cardId);
        expect(await act(simba)).toBe(false);
        await g.play('Remember Me');
        const ink = g.me.inkwell.filter((c: any) => c.ready).length;
        expect(new Set(playable())).toEqual(new Set([simba, again, plain, heir].map(c => c.instanceId)));
        expect(await act(song)).toBe(false);
        expect(await act(simba)).toBe(true);
        expect([simba.zone, simba.ready, ink - g.me.inkwell.filter((c: any) => c.ready).length]).toEqual([Play, false, 2]);
        expect(playable()).toEqual([plain.instanceId]);
        expect([await act(again), await act(heir), await act(plain)]).toEqual([false, false, true]);
        await g.pass(); await g.pass();
        expect(await act(again)).toBe(false);
        expect(await act(heir)).toBe(true);
    });

    it('Though I Have to Say Goodbye: +1 ¤ for each song, the milled ones included and itself not', async () => {
        const plain = g.board(PLAIN);
        discard(SONG);
        deckTop(g.me, SONG, SMALL, SHORT_SONG);
        await g.play('Though I Have to Say Goodbye', plain);
        expect([strength(plain), g.me.discard.length]).toEqual([3 + 3, 5]);
        await g.pass();
        expect(strength(plain)).toBe(3);
    });

    it('Jukebox: only for a song with the name of another card in your discard', async () => {
        g.board('Jukebox');
        const plain = g.board(PLAIN, g.me, { exerted: true });
        await g.play(SHORT_SONG);
        expect([g.asked.length, plain.ready]).toEqual([1, false]); // only the song's own target
        g.prefer.add(plain.instanceId);
        await g.play(SHORT_SONG);
        expect(plain.ready).toBe(true);
        await expect(g.quest(plain)).rejects.toThrow();
        plain.ready = false;
        await g.play(SHORT_SONG); // once a turn
        expect(plain.ready).toBe(false);
    });

    it("Ernesto: +1 ◊ while the opponent, not you, has a song in the discard", () => {
        const ernesto = g.board('Ernesto de la Cruz - Idol of Millions');
        discard(SONG); discard(SMALL, 1, g.opp);
        expect(lore(ernesto)).toBe(1);
        discard(SONG, 1, g.opp);
        expect(lore(ernesto)).toBe(2);
    });

    it('Marigold Bridge: +2 ◊ with 10 cards in the discard, which count at the start of your turn', async () => {
        const bridge = g.board('Land of the Dead - Marigold Bridge');
        discard(SMALL, 9);
        expect(lore(bridge)).toBe(1);
        discard(SMALL);
        expect(lore(bridge)).toBe(3);
        await g.pass(); await g.pass();
        expect(g.me.lore).toBe(3);
    });
});
