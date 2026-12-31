import { beforeEach, describe, expect, it } from 'vitest';
import { Phase } from '../../engine/actions';
import { discardCards } from '../../engine/effects/discard';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/**
 * The steps of a turn happen one after the other, choices included (Comprehensive Rules 3.2 and 3.4),
 * and every card an effect plays is played like any other: announced, and paid for unless it is free.
 */

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const tm = () => g.h.turnManager;
const top = (name: string, player = g.me) => g.add(player, name, ZoneType.Deck);
const discard = (name: string, player = g.me) => g.add(player, name, ZoneType.Discard);
const readyInk = (player = g.me) => player.inkwell.filter((c: CardInstance) => c.ready).length;
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const pass = () => tm().resolveAction({ type: ActionType.PassTurn, playerId: g.active.id });

/** The player takes their time: the next choice stays open until `release` is called. */
function thinkLong(player = g.me) {
    let release!: () => void;
    const thinking = new Promise<void>(resolve => { release = resolve; });
    const asked: any[] = [];
    tm().registerChoiceHandler(player.id, async (choice: any) => {
        asked.push(choice);
        await thinking;
        return { requestId: choice.id, playerId: choice.playerId, selectedIds: [choice.options[0].id], timestamp: Date.now() } as any;
    });
    return { asked, release };
}

describe('one step of a turn is over before the next begins', () => {
    it('end of turn: the next turn waits for the answer, and no action is taken meanwhile', async () => {
        g.board('Safety Rope'); // "At the end of your turn, you may banish this item to draw a card."
        const { asked, release } = thinkLong();
        const [mine, theirs] = [g.me.hand.length, g.opp.hand.length];
        const passing = pass();
        await tick();
        expect(asked).toHaveLength(1);
        expect([g.active, tm().game.state.phase, g.opp.hand.length]).toEqual([g.me, Phase.End, theirs]);

        expect(await pass()).toBe(false);
        expect(await tm().passTurn(g.me.id)).toBe(false);
        const inkable = g.hand(VANILLA);
        expect(await tm().resolveAction({ type: ActionType.InkCard, playerId: g.me.id, cardId: inkable.instanceId })).toBe(false);

        release();
        expect(await passing).toBe(true);
        expect([g.active, tm().game.state.phase, tm().game.state.turnCount]).toEqual([g.opp, Phase.Main, 2]);
        expect(g.me.hand).toHaveLength(mine + 2); // drew one, and still has the card it could not ink
        expect(g.opp.hand).toHaveLength(theirs + 1);
    });

    it('several abilities at the end of a turn resolve one after the other, in that turn', async () => {
        g.board('Safety Rope');
        g.board('Safety Rope');
        const turns: string[] = [];
        g.answer = () => { turns.push(g.active.id); return undefined; };
        await g.pass();
        expect(turns).toEqual([g.me.id, g.me.id]);
    });

    it('start of turn: Jack-Jack Parr looks at the top card before the turn\'s draw', async () => {
        const jack = g.board('Jack-Jack Parr - Incredible Potential');
        await g.pass();
        const drawn = top('Dinglehopper');
        const milled = top('Dragon Fire');
        const { asked, release } = thinkLong();
        const hand = g.me.hand.length;
        const lore = jack.lore!;
        const passing = pass();
        await tick();
        expect(asked).toHaveLength(1);
        expect([tm().game.state.phase, g.me.hand.length]).toEqual([Phase.Beginning, hand]);
        expect(await pass()).toBe(false);
        release();
        expect(await passing).toBe(true);
        expect([milled.zone, drawn.zone, jack.lore]).toEqual([ZoneType.Discard, ZoneType.Hand, lore + 2]);
    });

    it('a second action is refused while the first one is being resolved', async () => {
        const simba = g.hand('Simba - Future King'); // "you may draw a card, then choose and discard a card"
        const other = g.hand(VANILLA);
        const { release } = thinkLong();
        const play = (card: CardInstance) => tm().resolveAction({ type: ActionType.PlayCard, playerId: g.me.id, cardId: card.instanceId });
        const playing = play(simba);
        await tick();
        expect(await play(other)).toBe(false);
        expect([other.zone, await pass()]).toEqual([ZoneType.Hand, false]);
        release();
        expect(await playing).toBe(true);
    });

    it('conceding is possible at any time', async () => {
        g.hand(VANILLA);
        thinkLong();
        void tm().resolveAction({ type: ActionType.PlayCard, playerId: g.me.id, cardId: g.hand('Simba - Future King').instanceId });
        await tick();
        expect(await tm().resolveAction({ type: ActionType.Concede, playerId: g.me.id })).toBe(true);
        expect(tm().game.state.winnerId).toBe(g.opp.id);
    });
});

describe('a card an effect plays is played like any other', () => {
    const ROSE = 'The White Rose - Jewel of the Garden'; // "When you play this character, gain 1 lore."
    const LADY = 'Lady - Decisive Dog'; // "Whenever you play a character, this character gets +1 ¤ this turn."

    /** `play` plays the White Rose: she gives her lore, and Lady sees her played. */
    async function announces(play: () => Promise<unknown>) {
        const lady = g.board(LADY);
        const [lore, strength] = [g.me.lore, lady.strength!];
        await play();
        const rose = g.me.play.find((c: CardInstance) => c.fullName === ROSE)!;
        expect([!!rose, g.me.lore - lore, lady.strength! - strength]).toEqual([true, 1, 1]);
        return rose as CardInstance;
    }

    it('from the discard: Circle of Life', async () => {
        discard(ROSE);
        expect((await announces(() => g.play('Circle of Life'))).ready).toBe(true);
    });

    it('from the discard: Perdita - Devoted Mother', async () => {
        const puppy = discard('Dalmatian Puppy - Tail Wagger');
        discard(VANILLA); // costs too much
        await g.play('Perdita - Devoted Mother');
        expect(puppy.zone).toBe(ZoneType.Play);
    });

    it('off the deck: Let\'s Get Dangerous, for each player, and they enter ready', async () => {
        for (const p of [g.me, g.opp]) {
            p.deck.length = 0;
            top('Dalmatian Puppy - Tail Wagger', p);
        }
        g.opp.deck.length = 0;
        top('Dragon Fire', g.opp); // not a character
        await g.play("Let's Get Dangerous");
        expect(g.me.play.map((c: CardInstance) => c.ready)).toEqual([true]);
        expect([g.opp.play.length, g.opp.deck.length]).toEqual([0, 1]);
    });

    it('Kristoff\'s Lute plays the card as if it were in your hand, so it is paid for', async () => {
        const lute = g.board("Kristoff's Lute");
        top(ROSE);
        const ink = readyInk();
        await announces(() => g.use(lute));
        expect(ink - readyInk()).toBe(2 + 3);
    });

    it('Kristoff\'s Lute discards a card you can\'t pay for', async () => {
        const lute = g.board("Kristoff's Lute");
        const card = top(VANILLA);
        g.me.inkwell.slice(2).forEach((c: CardInstance) => { c.ready = false; });
        await g.use(lute);
        expect(card.zone).toBe(ZoneType.Discard);
    });

    it('We Know the Way and Pete - Wrestling Champ', async () => {
        g.me.deck.length = 0;
        top(ROSE);
        discard(ROSE);
        await announces(() => g.play('We Know the Way'));

        const champ = g.board('Pete - Wrestling Champ');
        const pete = top('Pete - Born to Cheat');
        await g.use(champ);
        expect(pete.zone).toBe(ZoneType.Play);
        const other = g.board('Pete - Wrestling Champ');
        const plain = top(VANILLA);
        await g.use(other);
        expect(plain.zone).toBe(ZoneType.Deck);
    });

    it('We Know the Way is not in the discard while it resolves, so it can\'t choose itself', async () => {
        g.me.deck.length = 0;
        discard('We Know the Way');
        const song = await g.play('We Know the Way');
        expect(song.zone).toBe(ZoneType.Discard);
        expect(g.me.discard).toHaveLength(2);
    });

    it('at the start of a turn: Pongo from the inkwell, Lilo from the discard, who enters exerted and is paid for', async () => {
        g.board('Pongo - Dear Old Dad');
        const puppy = g.add(g.me, 'Rolly - Hungry Pup', ZoneType.Inkwell);
        const lilo = g.hand('Lilo - Escape Artist');
        await discardCards(tm() as any, g.me, [lilo]);
        await g.pass();
        const ink = g.me.inkwell.length;
        await g.pass();
        expect([puppy.zone, puppy.ready, g.me.inkwell.length]).toEqual([ZoneType.Play, true, ink - 1]);
        expect([lilo.zone, lilo.ready]).toEqual([ZoneType.Play, false]);
        expect(g.me.inkwell.length - readyInk()).toBe(2);
    });

    it('from under The Black Cauldron, paying for it', async () => {
        const cauldron = g.board('The Black Cauldron');
        discard(ROSE);
        const [store, rise] = cauldron.parsedEffects!.map((_, i) => i).filter(i => cauldron.parsedEffects![i].type === 'activated');
        const useAbility = async (abilityIndex: number) => {
            cauldron.ready = true;
            expect(await tm().resolveAction({ type: ActionType.UseAbility, playerId: g.me.id, cardId: cauldron.instanceId, abilityIndex })).toBe(true);
        };
        await useAbility(store);
        const ink = readyInk();
        await announces(() => useAbility(rise));
        expect(ink - readyInk()).toBe(1 + 3);
        expect(cauldron.meta!.cardsUnder).toHaveLength(0);
    });

    it('"enters play exerted": it is exerted by the time its own "when you play" ability resolves', async () => {
        g.board('Mufasa - Betrayed Leader', g.me, { damage: 0 });
        const mufasa = g.me.play[0];
        const simba = top('Simba - Future King');
        const seen: boolean[] = [];
        g.answer = choice => { if (simba.zone === ZoneType.Play) seen.push(simba.ready); return undefined; };
        await tm().banishCard(g.me, mufasa);
        await tick();
        expect(simba.zone).toBe(ZoneType.Play);
        expect(seen.length).toBeGreaterThan(0);
        expect(seen).not.toContain(true);
    });

    it('Prince John - Gold Lover plays an item exerted', async () => {
        const item = discard('Dinglehopper');
        const john = g.board('Prince John - Gold Lover');
        await g.use(john, item);
        expect([item.zone, item.ready]).toEqual([ZoneType.Play, false]);
    });

    it('every card that is named: Jafar - Spectral Sorcerer plays all his Mechanical Snakes', async () => {
        const snakes = [discard('Mechanical Snake'), discard('Mechanical Snake')];
        await g.play('Jafar - Spectral Sorcerer');
        expect(snakes.map(c => c.zone)).toEqual([ZoneType.Play, ZoneType.Play]);
    });

    it('a song played from the discard goes to the bottom of the deck: Max Goof - Chart Topper', async () => {
        const song = discard('We Know the Way');
        discard('Dragon Fire');
        await g.quest(g.board('Max Goof - Chart Topper'));
        expect([song.zone, g.me.deck[0]]).toEqual([ZoneType.Deck, song]);
    });
});
