import { beforeEach, describe, expect, it } from 'vitest';
import { ZoneType } from '../../engine/models';
import { moveCardToZone } from '../../engine/state';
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
