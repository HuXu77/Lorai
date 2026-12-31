import { describe, it, expect, beforeEach } from 'vitest';
import { TestHarness } from '../../engine-test-utils';
import { ActionType } from '../../../engine/models';

/** Every board condition, driven by a real card through the real engine: unmet does nothing, met resolves. */
const VANILLA = 'Minnie Mouse - Beloved Princess'; // 2 ¤ / 3 ⛉, Princess, no abilities
const HERO = 'Mickey Mouse - True Friend';
const LILO = 'Lilo - Making a Wish'; // Hero
const STRONG = 'Triton - The Sea King';
const LOCATION = 'Pride Lands - Pride Rock';
const ITEM = 'Dinglehopper';
const SONG = 'Be Our Guest';
const ACTION = 'Dragon Fire';

interface Board {
    mine?: string[];
    theirs?: string[];
    hand?: string[];
    theirHand?: string[];
    discard?: string[];
    /** Adjust cards once they are on the table. */
    prepare?: (mine: any[], theirs: any[]) => void;
}

describe('board conditions: real cards', () => {
    let h: TestHarness;
    let p1: any;
    let p2: any;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
        p1 = h.getPlayer(h.p1Id);
        p2 = h.getPlayer(h.p2Id);
        await h.setTurn(h.p1Id);
    });

    function setUp({ mine = [], theirs = [], hand = [], theirHand = [], discard = [], prepare }: Board) {
        // The harness swaps the board without telling the ability system; the old cards would still trigger.
        for (const card of [...p1.play, ...p2.play]) h.turnManager.abilitySystem.unregisterCard(card);
        h.setInk(h.p1Id, 20);
        h.setInk(h.p2Id, 0);
        h.setDeck(h.p1Id, Array(10).fill(VANILLA));
        h.setHand(h.p1Id, hand);
        h.setHand(h.p2Id, theirHand);
        h.setPlay(h.p1Id, mine);
        h.setPlay(h.p2Id, theirs);
        p1.discard = [];
        for (const name of discard) p1.addCardToZone(h.getCard(name)!, 'Discard' as any);
        p1.lore = 0;
        p2.lore = 5;
        prepare?.(p1.play, p2.play);
    }

    const settle = () => new Promise(resolve => setTimeout(resolve, 20));

    /** Play `name` onto a board; report what its controller gained. */
    async function play(name: string, board: Board = {}) {
        setUp({ ...board, hand: [name, ...(board.hand ?? [])] });
        const before = p1.hand.length - 1;
        expect(await h.playCard(p1, p1.hand[0])).toBe(true);
        await settle();
        return { lore: p1.lore, drew: p1.hand.length - before };
    }

    /** Quest with `name`, the first card on your side of the board. */
    async function quest(name: string, board: Board = {}) {
        setUp({ ...board, mine: [name, ...(board.mine ?? [])] });
        const card = p1.play[0];
        const hand = p1.hand.length;
        const deck = p1.deck.length;
        await h.turnManager.resolveAction({ type: ActionType.Quest, playerId: h.p1Id, cardId: card.instanceId } as any);
        await settle();
        return { drew: p1.hand.length - hand, leftDeck: deck - p1.deck.length };
    }

    const putCardUnder = (card: any) => { card.meta.cardsUnder = card.cardsUnder = [{ instanceId: 'under' }]; };

    describe('cards you have in play', () => {
        it('a subtype: an opponent\'s character does not count', async () => {
            const CARD = 'Bernard - Over-Prepared'; // "if you have an Ally character in play, you may draw a card"
            const ALLY = 'Pumbaa - Friendly Warthog';
            expect((await play(CARD, { mine: [VANILLA] })).drew).toBe(0);
            expect((await play(CARD, { theirs: [ALLY] })).drew).toBe(0);
            expect((await play(CARD, { mine: [ALLY] })).drew).toBe(1);
        });

        it('"another": the card itself does not count, a second copy does', async () => {
            const CARD = 'Pleakley - Arctic Naturalist'; // an Alien: "if you have another Alien character in play, draw a card"
            expect((await play(CARD)).drew).toBe(0);
            expect((await play(CARD, { theirs: ['Stitch - New Dog'] })).drew).toBe(0);
            expect((await play(CARD, { mine: ['Stitch - New Dog'] })).drew).toBe(1);
            expect((await play(CARD, { mine: [CARD] })).drew).toBe(1);
        });

        it('"another X or a Y": multi-word subtype, and "another" binds only to its own half', async () => {
            const CARD = 'Doc - Taking Notes'; // a Seven Dwarfs himself
            expect((await play(CARD)).drew).toBe(0);
            expect((await play(CARD, { mine: [HERO] })).drew).toBe(0);
            expect((await play(CARD, { mine: ['Happy - Joyful Adventurer'] })).drew).toBe(1);
            expect((await play(CARD, { mine: [VANILLA] })).drew).toBe(1);
        });

        it('"another" with a stat: 4 ⛉ or more', async () => {
            const CARD = 'Chip - Team Player';
            expect((await play(CARD, { mine: [VANILLA] })).drew).toBe(0);
            expect((await play(CARD, { mine: ['Pumbaa - Friendly Warthog'] })).drew).toBe(1);
        });

        it('an item', async () => {
            const CARD = 'Dug - Good Boy';
            expect((await play(CARD, { mine: [VANILLA], theirs: [ITEM] })).drew).toBe(0);
            expect((await play(CARD, { mine: [ITEM] })).drew).toBe(1);
        });

        it('a keyword, printed or granted', async () => {
            const CARD = 'Vixey - Expert Fisher'; // returns a chosen card to hand
            const cardsInPlay = async (board: Board) => {
                await play(CARD, board);
                return p1.play.length + p2.play.length;
            };
            expect(await cardsInPlay({ mine: [VANILLA], theirs: ['Peter Pan - Never Landing'] })).toBe(3);
            expect(await cardsInPlay({ mine: ['Peter Pan - Never Landing'], theirs: [VANILLA] })).toBe(2);
            expect(await cardsInPlay({
                mine: [VANILLA],
                theirs: [HERO],
                prepare: ([mine]) => h.game.state.activeEffects.push({
                    id: 'grant', type: 'modification', modificationType: 'grant_keyword',
                    params: { keyword: 'Evasive' }, targetCardIds: [mine.instanceId], duration: 'until_end_of_turn',
                } as any),
            })).toBe(2);
        });

        it('a character or location with a card under them', async () => {
            const CARD = 'Lena Sabrewing - Mysterious Duck';
            expect((await play(CARD, { mine: [VANILLA, LOCATION] })).lore).toBe(0);
            expect((await play(CARD, { theirs: [VANILLA], prepare: (_, [c]) => putCardUnder(c) })).lore).toBe(0);
            expect((await play(CARD, { mine: [VANILLA], prepare: ([c]) => putCardUnder(c) })).lore).toBe(1);
            expect((await play(CARD, { mine: [LOCATION], prepare: ([c]) => putCardUnder(c) })).lore).toBe(1);
        });

        it('characters named X and Y: both are needed', async () => {
            const CARD = 'Huey - Savvy Nephew';
            const [DEWEY, LOUIE] = ['Dewey - Lovable Showoff', 'Louie - Chill Nephew'];
            expect((await quest(CARD, { mine: [DEWEY] })).drew).toBe(0);
            expect((await quest(CARD, { mine: [LOUIE], theirs: [DEWEY] })).drew).toBe(0);
            expect((await quest(CARD, { mine: [DEWEY, LOUIE] })).drew).toBe(3);
        });

        it('a banished card no longer counts itself', async () => {
            const CARD = 'Sleepy - Deep Sleeper'; // a Seven Dwarfs: "if you have a Seven Dwarfs or Princess character in play"
            const banish = async (mine: string[]) => {
                setUp({ mine: [CARD, ...mine] });
                await (h.turnManager as any).banishCard(p1, p1.play[0]);
                await settle();
                return p1.hand.length;
            };
            expect(await banish([])).toBe(0);
            expect(await banish([HERO])).toBe(0);
            expect(await banish([VANILLA])).toBe(1);
        });

        it('a number of characters, on an activated ability: the source item is not one', async () => {
            const activate = async (mine: string[]) => {
                setUp({ mine: ['Spaghetti Dinner', ...mine] });
                await h.turnManager.resolveAction({
                    type: ActionType.UseAbility, playerId: h.p1Id, cardId: p1.play[0].instanceId, abilityIndex: 0,
                } as any);
                await settle();
                return p1.lore;
            };
            expect(await activate([VANILLA])).toBe(0);
            expect(await activate([VANILLA, HERO])).toBe(1);
        });

        it('exerted characters, at the end of your turn', async () => {
            const endTurn = async (exerted: number) => {
                setUp({
                    mine: ['Elinor - Renowned Diplomat', VANILLA, HERO],
                    theirs: [STRONG],
                    prepare: mine => mine.slice(0, exerted).forEach(c => { c.ready = false; }),
                });
                h.game.state.turnPlayerId = h.p1Id;
                const target = p2.play[0];
                await h.turnManager.passTurn(h.p1Id);
                await settle();
                return target.damage;
            };
            expect(await endTurn(2)).toBe(0);
            expect(await endTurn(3)).toBe(1);
        });
    });

    it('static cost reductions: damage and 5 ¤ or more are independent', () => {
        const cost = (board: Board) => {
            setUp({ ...board, hand: ['Mulan - Ready for Battle'] });
            return (h.turnManager as any).abilitySystem.getModifiedCost(p1.hand[0], p1);
        };
        const printed = h.getCard('Mulan - Ready for Battle')!.cost;
        const damage = ([c]: any[]) => { c.damage = 1; };
        expect(cost({ mine: [VANILLA] })).toBe(printed);
        expect(cost({ theirs: [STRONG], prepare: (_, theirs) => damage(theirs) })).toBe(printed);
        expect(cost({ mine: [VANILLA], prepare: damage })).toBe(printed - 1);
        expect(cost({ mine: [STRONG] })).toBe(printed - 1);
        expect(cost({ mine: [STRONG], prepare: damage })).toBe(printed - 2);
    });

    describe('cards either player or an opponent has in play', () => {
        it('"a Princess or Queen character is in play" counts both sides', async () => {
            const CARD = 'Hans - Noble Scoundrel';
            expect((await play(CARD, { mine: [HERO], theirs: [LILO] })).lore).toBe(0);
            expect((await play(CARD, { mine: [VANILLA] })).lore).toBe(1);
            expect((await play(CARD, { theirs: ['Virana - Fang Chief'] })).lore).toBe(1);
        });

        it('an opponent has an exerted character: yours do not count, nor do ready ones', async () => {
            const CARD = 'Honeymaren - Northuldra Guide';
            const exert = (cards: any[]) => cards.forEach(c => { c.ready = false; });
            expect((await play(CARD, { theirs: [HERO] })).lore).toBe(0);
            expect((await play(CARD, { mine: [HERO], prepare: exert })).lore).toBe(0);
            expect((await play(CARD, { theirs: [HERO], prepare: (_, theirs) => exert(theirs) })).lore).toBe(1);
        });

        it('an opponent has a damaged character', async () => {
            const CARD = 'Robin Hood - Archery Contestant';
            const damage = ([c]: any[]) => { c.damage = 1; };
            expect((await play(CARD, { theirs: [HERO] })).lore).toBe(0);
            expect((await play(CARD, { mine: [HERO], prepare: damage })).lore).toBe(0);
            expect((await play(CARD, { theirs: [HERO], prepare: (_, theirs) => damage(theirs) })).lore).toBe(1);
        });

        it('an opponent has an item', async () => {
            const CARD = 'Alistair Krei - Ambitious Entrepreneur';
            expect((await play(CARD, { mine: [ITEM], theirs: [HERO] })).lore).toBe(0);
            expect((await play(CARD, { theirs: [ITEM] })).lore).toBe(1);
        });
    });

    describe('cards in your discard', () => {
        it('a song card: other actions do not count', async () => {
            const CARD = 'Priya Mangal - Serious Music Lover';
            expect((await play(CARD, { discard: [ACTION] })).lore).toBe(0);
            expect((await play(CARD, { discard: [SONG] })).lore).toBe(1);
        });

        it('a number of cards with a subtype: in the discard, not in play', async () => {
            const CARD = 'Coldstone - Reincarnated Cyborg'; // a Gargoyle
            const GARGOYLE = 'Bronx - Ferocious Beast';
            expect((await play(CARD, { mine: [GARGOYLE], discard: [GARGOYLE] })).lore).toBe(0);
            expect((await play(CARD, { discard: [GARGOYLE, GARGOYLE] })).lore).toBe(2);
        });

        it('a character card by name', async () => {
            const CARD = 'Pain - Running with Scissors';
            expect((await play(CARD, { mine: ['Panic - High-Strung Imp'], discard: [HERO] })).lore).toBe(0);
            expect((await play(CARD, { discard: ['Panic - High-Strung Imp'] })).lore).toBe(2);
        });
    });

    describe('comparing players', () => {
        it('an opponent has more cards in hand: a tie is not more', async () => {
            const CARD = 'Gadget Hackwrench - Quirky Scientist';
            expect((await play(CARD, { hand: [HERO], theirHand: [HERO] })).drew).toBe(0);
            expect((await play(CARD, { hand: [HERO, HERO], theirHand: [HERO] })).drew).toBe(0);
            expect((await play(CARD, { hand: [HERO], theirHand: [HERO, HERO] })).drew).toBe(1);
        });

        it('an opponent has more cards in their inkwell', async () => {
            const CARD = 'Webby Vanderquack - Junior Prospector';
            expect((await quest(CARD)).leftDeck).toBe(0);
            expect((await quest(CARD, { prepare: () => h.setInk(h.p2Id, 21) })).leftDeck).toBe(1);
        });

        it('you have more cards in hand than each opponent', async () => {
            const banish = async (hand: string[], theirHand: string[]) => {
                setUp({ mine: ['Yzma - Transformed Kitten'], hand, theirHand });
                const yzma = p1.play[0];
                await (h.turnManager as any).banishCard(p1, yzma);
                await settle();
                return p1.hand.some((c: any) => c.name === 'Yzma');
            };
            expect(await banish([HERO], [HERO])).toBe(false);
            expect(await banish([HERO, HERO], [HERO])).toBe(true);
        });

        it('an opponent has 0 lore', async () => {
            const endTurn = async (theirLore: number) => {
                setUp({ mine: ['Scrooge McDuck - Ebenezer Scrooge'] });
                h.game.state.turnPlayerId = h.p1Id;
                p2.lore = theirLore;
                await h.turnManager.passTurn(h.p1Id);
                await settle();
                return p1.lore;
            };
            expect(await endTurn(1)).toBe(0); // your own 0 lore does not count
            expect(await endTurn(0)).toBe(1);
        });
    });

    it('he has no damage', async () => {
        const CARD = 'Bolt - Headstrong Dog'; // draws, then discards
        const damage = ([c]: any[]) => { c.damage = 1; };
        expect((await quest(CARD, { prepare: damage })).leftDeck).toBe(0);
        expect((await quest(CARD)).leftDeck).toBe(1);
    });

    it("there's a card under this character: a card under someone else does not count", async () => {
        const challenge = async (prepare: Board['prepare']) => {
            setUp({ mine: ['Beast - Aggressive Lord', VANILLA], theirs: [STRONG], prepare });
            p2.play[0].ready = false;
            await h.turnManager.resolveAction({
                type: ActionType.Challenge, playerId: h.p1Id,
                cardId: p1.play[0].instanceId, targetId: p2.play[0].instanceId,
            } as any);
            await settle();
            return p2.lore;
        };
        expect(await challenge(([, other]) => putCardUnder(other))).toBe(5);
        expect(await challenge(([beast]) => putCardUnder(beast))).toBe(4);
    });

    it('all cards in your inkwell are exerted', async () => {
        const endTurn = async (ready: number) => {
            setUp({ mine: ['Randall Boggs - Scary Smart'] });
            h.game.state.turnPlayerId = h.p1Id;
            p1.inkwell.forEach((c: any, i: number) => { c.ready = i < ready; });
            await h.turnManager.passTurn(h.p1Id);
            await settle();
            return p1.lore;
        };
        expect(await endTurn(1)).toBe(0);
        expect(await endTurn(0)).toBe(1);
    });
});
