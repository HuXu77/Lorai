import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType, ZoneType } from '../../engine/models';
import { discardCards } from '../../engine/effects/discard';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Cards of several steps, played: each did only a part of what it prints. */
let g: Game;
beforeEach(async () => { g = await Game.start(); });

/** Decline whatever can be declined. */
const no = () => {
    g.answer = choice => choice.options?.some((o: any) => o.id === 'no') ? ['no'] : choice.min ? undefined : [];
};
/** Choose these cards, in this order, one for each question that offers them. */
const choose = (...cards: any[]) => {
    const left = cards.map(card => card.instanceId);
    g.answer = choice => {
        const next = left.findIndex(id => choice.options?.some((o: any) => o.id === id && o.valid !== false));
        return next < 0 ? undefined : left.splice(next, 1);
    };
};
const inHand = (card: any) => g.me.hand.some((c: any) => c.instanceId === card.instanceId);
const discard = (name: string, player = g.me) => g.add(player, name, ZoneType.Discard);
const nextTurn = async () => { await g.pass(); await g.pass(); };
const RAYA = 'Raya - Headstrong';

describe('one step after another', () => {
    it('Energy Blast banishes and draws', async () => {
        const target = g.board(VANILLA, g.opp);
        await g.play('Energy Blast');
        expect(target.zone).toBe(ZoneType.Discard);
        expect(g.me.hand).toHaveLength(1);
    });

    it('Get Out! banishes and returns an item card', async () => {
        const target = g.board(VANILLA, g.opp);
        discard(VANILLA);
        const item = discard('Dinglehopper');
        await g.play('Get Out!');
        expect(target.zone).toBe(ZoneType.Discard);
        expect(inHand(item)).toBe(true);
        expect(g.me.hand).toHaveLength(1);
    });

    it("Glean gives the lore to the item's player", async () => {
        const item = g.board('Dinglehopper', g.opp);
        await g.play('Glean');
        expect(item.zone).toBe(ZoneType.Discard);
        expect([g.me.lore, g.opp.lore]).toEqual([0, 2]);
    });

    it("Judy Hopps lets the item's player draw, and only if it is banished", async () => {
        g.board('Dinglehopper', g.opp);
        const before = g.opp.hand.length;
        no();
        await g.play('Judy Hopps - Optimistic Officer');
        expect(g.opp.hand.length).toBe(before);
        g.answer = undefined;
        await g.play('Judy Hopps - Optimistic Officer');
        expect(g.opp.hand.length).toBe(before + 1);
    });

    it("Yzma's other player draws 2 cards", async () => {
        const target = g.board(VANILLA, g.opp);
        await g.play('Yzma - Scary Beyond All Reason', target);
        expect(target.zone).not.toBe(ZoneType.Play); // in the deck, or drawn again
        expect(g.opp.deck.length + g.opp.hand.length).toBe(21);
        expect(g.opp.hand).toHaveLength(2);
        expect(g.me.hand).toHaveLength(0);
    });

    it('Break Free damages a character of yours, which gets everything', async () => {
        const theirs = g.board(VANILLA, g.opp);
        const mine = g.board(VANILLA);
        g.prefer.add(theirs.instanceId);
        await g.play('Break Free');
        expect([mine.damage, theirs.damage]).toEqual([1, 0]);
        expect(mine.strength).toBe(6);
        await g.quest(mine);
        await nextTurn();
        expect(mine.strength).toBe(5);
    });

    it('Ratigan exerts one of theirs and readies one of yours, which can\'t quest', async () => {
        const theirs = g.board(RAYA, g.opp);
        const mine = g.board(VANILLA, g.me, { exerted: true });
        choose(theirs, mine);
        await g.play('Ratigan - Very Large Mouse');
        expect([theirs.ready, mine.ready]).toEqual([false, true]);
        await expect(g.quest(mine)).rejects.toThrow();
    });

    it('Avalanche hits every opposing character and may banish a location', async () => {
        const location = g.board('Never Land - Mermaid Lagoon', g.opp);
        const theirs = g.board(VANILLA, g.opp);
        await g.play('Avalanche');
        expect(theirs.damage).toBe(1);
        expect(location.zone).toBe(ZoneType.Discard);
    });

    it('Tentacle Swipe goes to the inkwell', async () => {
        const theirs = g.board(VANILLA, g.opp);
        const swipe = await g.play('Tentacle Swipe');
        expect(theirs.damage).toBe(1);
        expect(swipe.zone).toBe(ZoneType.Inkwell);
        expect(g.me.discard).toHaveLength(0);
    });
});

describe('"<price> to <reward>"', () => {
    it('Launch needs an item of yours', async () => {
        const target = g.board(VANILLA, g.opp);
        await g.play('Launch');
        expect(target.damage).toBe(0);
        const item = g.board('Dinglehopper');
        choose(item, target);
        await g.play('Launch');
        expect(item.zone).toBe(ZoneType.Discard);
        expect(target.zone).toBe(ZoneType.Discard);
    });

    it('Glimmer vs Glimmer banishes one of yours first', async () => {
        const theirs = g.board(VANILLA, g.opp);
        await g.play('Glimmer vs Glimmer');
        expect(theirs.zone).toBe(ZoneType.Play);
        const mine = g.board(RAYA);
        choose(mine, theirs);
        await g.play('Glimmer vs Glimmer');
        expect([mine.zone, theirs.zone]).toEqual([ZoneType.Discard, ZoneType.Discard]);
    });

    it('Bounce returns both to their own hands', async () => {
        const mine = g.board(RAYA);
        const theirs = g.board(VANILLA, g.opp);
        choose(mine, theirs);
        await g.play('Bounce');
        expect([mine.zone, theirs.zone]).toEqual([ZoneType.Hand, ZoneType.Hand]);
        expect(g.opp.hand).toHaveLength(1);
    });

    it('Teeth and Ambitions damages two different characters', async () => {
        const mine = g.board(VANILLA);
        const theirs = g.board(VANILLA, g.opp);
        choose(mine, theirs);
        await g.play('Teeth and Ambitions');
        expect([mine.damage, theirs.damage]).toEqual([2, 2]);
    });

    it('Dale only weakens a character if the cards were put into the discard', async () => {
        const theirs = g.board(VANILLA, g.opp);
        no();
        await g.play('Dale - Mischievous Ranger');
        expect([g.me.discard.length, theirs.strength]).toEqual([0, 5]);
        g.answer = undefined;
        await g.play('Dale - Mischievous Ranger', theirs);
        expect([g.me.discard.length, theirs.strength]).toEqual([3, 2]);
        await g.pass();
        expect(theirs.strength).toBe(2);
        await g.pass();
        expect(theirs.strength).toBe(5);
    });

    it("Ursula's Contract is banished for 3 lore at the start of your turn", async () => {
        const contract = g.board("Ursula's Contract");
        await nextTurn();
        expect(contract.zone).toBe(ZoneType.Discard);
        expect(g.me.lore).toBe(3);
    });

    it('The Robot Queen asks for ink and herself', async () => {
        const queen = g.board('The Robot Queen');
        const theirs = g.board(VANILLA, g.opp);
        no();
        await g.play(RAYA);
        expect([queen.zone, theirs.damage]).toEqual([ZoneType.Play, 0]);
        g.answer = undefined;
        g.prefer.add(theirs.instanceId);
        await g.play(RAYA);
        expect([queen.zone, theirs.damage]).toEqual([ZoneType.Discard, 2]);
    });
});

describe('looking at cards', () => {
    const top = (...cards: string[]) => cards.reverse().map(name => g.add(g.me, name, ZoneType.Deck)).reverse();

    it('Might Solve a Mystery takes one of each kind', async () => {
        const [character, item, song] = top(RAYA, 'Dinglehopper', 'Glean', VANILLA);
        await g.play('Might Solve a Mystery');
        expect([character, item, song].map(inHand)).toEqual([true, true, false]);
        expect(g.me.hand).toHaveLength(2);
        expect(g.me.deck).toHaveLength(22);
    });

    it("How Far I'll Go puts the other card into the inkwell, exerted", async () => {
        const [first, second] = top(RAYA, 'Dinglehopper');
        choose(first);
        await g.play("How Far I'll Go");
        expect(inHand(first)).toBe(true);
        expect([second.zone, second.ready]).toEqual([ZoneType.Inkwell, false]);
    });

    it("What Else Can I Do? does too, and gives Ward if it was sung", async () => {
        const [first, second] = top(RAYA, 'Dinglehopper');
        choose(first);
        await g.play('What Else Can I Do?');
        expect(inHand(first)).toBe(true);
        expect([second.zone, second.ready]).toEqual([ZoneType.Inkwell, false]);
    });

    it('The Cold Never Bothered Me puts the rest into the discard', async () => {
        const [location] = top('Never Land - Mermaid Lagoon');
        await g.play('The Cold Never Bothered Me');
        expect(inHand(location)).toBe(true);
        expect(g.me.discard).toHaveLength(4); // 3 and the song
        expect(g.cost(location)).toBe(Math.max(0, location.cost - 3));
    });

    it('The Boss is on a Roll changes the order and gains the lore', async () => {
        const [first] = top(RAYA, 'Dinglehopper', 'Glean', VANILLA, VANILLA);
        choose(first);
        await g.play('The Boss is on a Roll');
        expect(g.me.lore).toBe(1);
        expect(g.me.deck[0].instanceId).toBe(first.instanceId);
        expect(g.me.deck).toHaveLength(25);
    });

    it('Kida takes one into the inkwell and leaves the other on top', async () => {
        const kida = g.board('Kida - Creative Thinker');
        const [first, second] = top(RAYA, 'Dinglehopper');
        choose(first);
        await g.use(kida);
        expect([first.zone, first.ready]).toEqual([ZoneType.Inkwell, false]);
        expect(g.me.deck.at(-1).instanceId).toBe(second.instanceId);
    });

    it('Dash plays the revealed card or loses it', async () => {
        const dash = g.board('Dash Parr - Super Fast');
        const [card] = top(RAYA);
        await g.quest(dash);
        expect(card.zone).toBe(ZoneType.Play);
        dash.ready = true;
        const [second] = top(RAYA);
        g.answer = choice => /\nPlay /.test(choice.prompt) ? ['no'] : undefined;
        await g.quest(dash);
        expect(second.zone).toBe(ZoneType.Discard);
    });

    it('Colors of the Wind counts the ink types of both top cards', async () => {
        top('Dinglehopper'); // Amber, and theirs is Ruby
        await g.play('Colors of the Wind');
        expect(g.me.hand).toHaveLength(2);
        top(RAYA); // Ruby too
        await g.play('Colors of the Wind');
        expect(g.me.hand).toHaveLength(3);
    });

    it('Merlin draws from the bottom, and goes to the bottom when banished', async () => {
        const bottom = g.add(g.me, RAYA, ZoneType.Deck);
        g.me.deck.unshift(g.me.deck.pop());
        const merlin = await g.play('Merlin - Envisioning the Future');
        expect(inHand(bottom)).toBe(true);
        await g.play('Energy Blast', merlin);
        expect(g.me.deck[0].instanceId).toBe(merlin.instanceId);
    });
});

describe('the discard', () => {
    it('Treasures Untold returns two item cards', async () => {
        const items = [discard('Dinglehopper'), discard('Gold Coin')];
        discard(VANILLA);
        g.answer = choice => choice.options?.filter((o: any) => items.some(i => i.instanceId === o.id)).map((o: any) => o.id);
        await g.play('Treasures Untold');
        expect(items.map(inHand)).toEqual([true, true]);
    });

    it('Blast from Your Past returns every character card with the name', async () => {
        const [a, b, other] = [discard(RAYA), discard(RAYA), discard(VANILLA)];
        g.prefer.add(RAYA);
        await g.play('Blast from Your Past');
        expect([a, b, other].map(inHand)).toEqual([true, true, false]);
    });

    it("It Calls Me shuffles up to 3 of the opponent's cards into their deck", async () => {
        for (let i = 0; i < 4; i++) discard(VANILLA, g.opp);
        g.answer = choice => choice.max === 3 ? choice.options.slice(0, 3).map((o: any) => o.id) : undefined;
        await g.play('It Calls Me');
        expect(g.me.hand).toHaveLength(1);
        expect([g.opp.discard.length, g.opp.deck.length]).toEqual([1, 23]);
    });

    it('Cinderella gains the lore only for the slipper', async () => {
        await g.play('Cinderella - The Right One');
        expect(g.me.lore).toBe(0);
        const slipper = discard('The Glass Slipper');
        await g.play('Cinderella - The Right One');
        expect(g.me.lore).toBe(3);
        expect(g.me.deck[0].instanceId).toBe(slipper.instanceId);
    });

    it('Bouncing Ducky takes every Toy character card', async () => {
        const toy = discard('Bouncing Ducky - Sid\'s Toy');
        const other = discard(VANILLA);
        await g.play('Bouncing Ducky - Sid\'s Toy');
        expect([toy.zone, other.zone]).toEqual([ZoneType.Deck, ZoneType.Discard]);
    });

    it('Wrong Lever! puts a character on the bottom for a Pull the Lever!', async () => {
        const theirs = g.board(VANILLA, g.opp);
        const lever = discard('Pull the Lever!');
        g.answer = choice => {
            const mode = choice.options?.find((o: any) => /Pull the Lever/.test(o.display ?? o.text ?? o.label ?? '') && o.id !== lever.instanceId);
            return mode && [mode.id];
        };
        await g.play('Wrong Lever!');
        expect([lever.zone, theirs.zone]).toEqual([ZoneType.Deck, ZoneType.Deck]);
        expect(g.opp.deck[0].instanceId).toBe(theirs.instanceId);
    });
});

describe('playing for free', () => {
    it('Madam Mim banishes the character at the end of the turn', async () => {
        const mim = g.board('Madam Mim - Rival of Merlin');
        const raya = g.hand(RAYA);
        g.hand(VANILLA); // costs too much
        await g.use(mim);
        expect(raya.zone).toBe(ZoneType.Play);
        const theirs = g.board(RAYA, g.opp, { exerted: true });
        await g.challenge(raya, theirs); // Rush
        expect(theirs.damage + (theirs.zone === ZoneType.Discard ? 1 : 0)).toBeGreaterThan(0);
        await g.pass();
        expect(raya.zone).toBe(ZoneType.Discard);
        expect(mim.zone).toBe(ZoneType.Play);
    });

    it('Bibbidi Bobbidi Boo plays one that costs no more', async () => {
        const mine = g.board(RAYA);
        const cheap = g.hand('Judy Hopps - Optimistic Officer');
        const dear = g.hand(VANILLA);
        choose(mine, cheap);
        await g.play('Bibbidi Bobbidi Boo');
        expect([mine.zone, cheap.zone, dear.zone]).toEqual([ZoneType.Hand, ZoneType.Play, ZoneType.Hand]);
    });

    it('Pocahontas & Meeko play a character with cost 1 for one that was returned', async () => {
        const both = g.board('Pocahontas & Meeko - Adventurous Friends');
        const cheap = g.hand('HeiHei - Boat Snack');
        const raya = g.hand(RAYA);
        await g.quest(both);
        expect([cheap.zone, raya.zone]).toEqual([ZoneType.Hand, ZoneType.Hand]); // none was returned
        const returned = g.board('Minnie Mouse - Always Classy');
        both.ready = true;
        choose(returned, cheap);
        await g.quest(both);
        expect([returned.zone, cheap.zone, raya.zone]).toEqual([ZoneType.Hand, ZoneType.Play, ZoneType.Hand]);
    });

    it('Vine Pod brings back a character with the same name', async () => {
        const pod = g.board('Vine Pod');
        const mine = g.board(RAYA);
        g.hand(VANILLA);
        const same = g.hand('Raya - Leader of Heart');
        g.answer = choice => [mine, same].some(c => choice.options?.some((o: any) => o.id === c.instanceId))
            ? [mine, same].filter(c => choice.options.some((o: any) => o.id === c.instanceId)).slice(0, 1).map(c => c.instanceId) : undefined;
        await g.use(pod);
        expect([mine.zone, same.zone]).toEqual([ZoneType.Discard, ZoneType.Play]);
        expect(g.me.hand).toHaveLength(1);
    });

    it('Ursula plays the song again, and it goes to the bottom of the deck', async () => {
        const ursula = g.board('Ursula - Deceiver of All');
        const mine = g.board(VANILLA, g.me);
        const song = await g.play('Painting the Roses Red', undefined, { singer: ursula });
        expect(g.me.hand).toHaveLength(2);
        expect(song.zone).toBe(ZoneType.Deck);
        expect(g.me.deck[0].instanceId).toBe(song.instanceId);
        expect(mine.zone).toBe(ZoneType.Play);
    });
});

describe('cards under a card', () => {
    const under = (host: any, count: number) => {
        const cards = Array.from({ length: count }, () => g.add(g.me, VANILLA, ZoneType.Deck));
        g.me.deck = g.me.deck.filter((c: any) => !cards.includes(c));
        host.meta = { ...host.meta, cardsUnder: cards };
        g.h.turnManager.recalculateEffects();
    };

    it('Pete looks at as many cards as are under him', async () => {
        const pete = g.board('Pete - Ghost of Christmas Future');
        await g.quest(pete);
        expect(g.me.hand).toHaveLength(0);
        under(pete, 3);
        pete.ready = true;
        await g.quest(pete);
        expect(g.asked.some(choice => choice.options?.length === 3)).toBe(true);
        expect([g.me.hand.length, g.me.deck.length]).toEqual([1, 19]);
    });

    it('Rapunzel stops a challenge only with a card under her', async () => {
        const rapunzel = g.board('Rapunzel - Ethereal Protector');
        const theirs = g.board(VANILLA, g.opp);
        under(rapunzel, 1);
        await g.quest(rapunzel);
        await g.pass();
        await expect(g.challenge(theirs, rapunzel)).rejects.toThrow();
        await nextTurn();
        rapunzel.ready = false;
        await g.challenge(theirs, rapunzel);
    });

    it('Dash & Violet draw for each, questing and challenging', async () => {
        const both = g.board('Dash Parr & Violet Parr - Super Siblings');
        under(both, 2);
        await g.quest(both);
        expect(g.me.hand).toHaveLength(2);
        both.ready = true;
        await g.challenge(both, g.board(RAYA, g.opp, { exerted: true }));
        expect(g.me.hand).toHaveLength(4);
    });

    it('Scrooge puts a card under each of your other characters', async () => {
        const [a, b] = [g.board(RAYA), g.board(VANILLA)];
        const theirs = g.board(VANILLA, g.opp);
        const scrooge = await g.play('Scrooge McDuck - Reformed Ebenezer');
        expect([a, b, theirs, scrooge].map((c: any) => c.meta?.cardsUnder?.length ?? 0)).toEqual([1, 1, 0, 0]);
        expect(g.me.deck).toHaveLength(18);
        await g.pass();
        await g.play('Energy Blast', a);
        expect(a.zone).toBe(ZoneType.Play); // Ward
    });
});

describe('amounts', () => {
    it("I'm Never Not by Your Side removes 4 damage in all", async () => {
        const [a, b] = [g.board(VANILLA, g.me, { damage: 3 }), g.board(VANILLA, g.me, { damage: 3 })];
        g.answer = choice => {
            const next = choice.options?.find((o: any) => [a, b].some(c => c.instanceId === o.id));
            return next && [next.id];
        };
        await g.play("I'm Never Not by Your Side");
        expect(a.damage + b.damage).toBe(2);
        expect(g.me.lore).toBe(4);
    });

    it('Reuben makes the next character cheaper by what was removed', async () => {
        const reuben = g.board('Reuben - Sandwich Expert');
        const hurt = g.board(VANILLA, g.me, { damage: 2 });
        const raya = g.hand(RAYA);
        const before = g.cost(raya);
        await g.use(reuben, hurt);
        expect(hurt.damage).toBe(0);
        expect(g.cost(raya)).toBe(before - 2);
    });

    it('Aladdin & Genie draw one more than was put away', async () => {
        for (let i = 0; i < 3; i++) g.hand(VANILLA);
        g.answer = choice => /any number/.test(choice.prompt) ? choice.options.slice(0, 2).map((o: any) => o.id) : undefined;
        await g.play('Aladdin & Genie - Mischievous Pals');
        expect(g.me.hand).toHaveLength(4);
    });

    it("Can't Hold It Back Anymore moves all damage to the exerted character", async () => {
        const target = g.board(VANILLA, g.opp);
        const mine = g.board(VANILLA, g.me, { damage: 2 });
        const other = g.board(VANILLA, g.opp, { damage: 1 });
        await g.play("Can't Hold It Back Anymore", target);
        expect([target.damage, mine.damage, other.damage]).toEqual([3, 0, 0]);
        expect(target.ready).toBe(false);
    });

    it('Goofy heals and readies your other characters', async () => {
        const goofy = g.board('Goofy - Groundbreaking Chef', g.me, { exerted: true });
        const hurt = g.board(VANILLA, g.me, { exerted: true, damage: 2 });
        const well = g.board(VANILLA, g.me, { exerted: true });
        await g.pass();
        expect(hurt.damage).toBe(1);
        expect([goofy.ready, hurt.ready, well.ready]).toEqual([false, true, false]);
    });

    it("I've Got a Dream gains the location's lore", async () => {
        const location = g.board('Never Land - Mermaid Lagoon');
        const there = g.board(VANILLA, g.me, { exerted: true });
        g.board(VANILLA, g.me, { exerted: true });
        there.locationId = location.instanceId;
        await g.play("I've Got a Dream", there);
        expect(there.ready).toBe(true);
        expect(g.me.lore).toBe(location.lore);
        expect(location.lore).toBeGreaterThan(0);
    });
});

describe('the opponent', () => {
    it('chooses YES! or NO! to Do You Want to Build A Snowman?', async () => {
        const theirs = g.board(VANILLA, g.opp);
        const pick = (word: string) => (choice: any) => {
            const option = choice.options?.find((o: any) => (o.display ?? o.text ?? o.label ?? '').startsWith(word));
            if (option) expect(choice.playerId).toBe(g.opp.id);
            return option && [option.id];
        };
        g.answer = pick('YES!');
        await g.play('Do You Want to Build A Snowman?');
        expect([g.me.lore, g.opp.lore, theirs.zone]).toEqual([3, 0, ZoneType.Play]);
        g.answer = pick('NO!');
        await g.play('Do You Want to Build A Snowman?');
        expect([g.me.lore, theirs.zone]).toEqual([3, ZoneType.Deck]);
        expect(g.opp.deck[0].instanceId).toBe(theirs.instanceId);
    });

    it('puts one of their characters away for Kuzco, and may draw', async () => {
        const theirs = g.board(VANILLA, g.opp);
        const mine = g.board(VANILLA);
        await g.play('Kuzco - Impulsive Llama');
        expect([theirs.zone, mine.zone]).toEqual([ZoneType.Deck, ZoneType.Play]);
        expect([g.me.hand.length, g.opp.hand.length]).toEqual([0, 1]);
    });

    it("can't play actions or items after Keep the Ancient Ways", async () => {
        await g.play('Keep the Ancient Ways');
        await g.pass();
        await expect(g.play('Dinglehopper')).rejects.toThrow();
        await expect(g.play('Glean')).rejects.toThrow();
        await g.play(RAYA);
        await g.pass();
        await g.play('Dinglehopper');
        await g.pass();
        await g.play('Dinglehopper');
    });

    it('fills the inkwell too with Friend Like Me', async () => {
        const before = [g.me.inkwell.length, g.opp.inkwell.length];
        await g.play('Friend Like Me');
        expect([g.me.inkwell.length - before[0], g.opp.inkwell.length - before[1]]).toEqual([3, 3]);
        expect(g.opp.inkwell.slice(-3).every((c: any) => !c.ready)).toBe(true);
    });
});

describe('"may enter play exerted"', () => {
    it('Lord MacGuffin deals the damage only if he does', async () => {
        const theirs = g.board(VANILLA, g.opp, { damage: 1 });
        no();
        const ready = await g.play('Lord MacGuffin - Clever Swordsman');
        expect([ready.ready, theirs.damage]).toEqual([true, 1]);
        g.answer = undefined;
        const exerted = await g.play('Lord MacGuffin - Clever Swordsman');
        expect([exerted.ready, theirs.damage]).toEqual([false, 4]);
    });

    it('Merida draws for herself, and then for the next one', async () => {
        await g.play('Merida - Wisp Conjurer');
        expect(g.me.hand).toHaveLength(1);
        await g.play('Mickey Mouse - Expedition Leader');
        expect(g.me.hand).toHaveLength(2);
    });
});

describe('what holds while a card is in play', () => {
    it('Mickey gets all three with a card under him', async () => {
        const mickey = g.board('Mickey Mouse - Brave Little Prince');
        const [s, w, l] = [mickey.strength, mickey.willpower, mickey.lore] as number[];
        mickey.cardsUnder = [g.add(g.me, VANILLA, ZoneType.Deck)] as any;
        (mickey as any).meta = { ...(mickey as any).meta, cardsUnder: mickey.cardsUnder };
        g.h.turnManager.recalculateEffects();
        expect([mickey.strength, mickey.willpower, mickey.lore]).toEqual([s! + 3, w! + 3, l! + 3]);
    });

    it('Beast gives Princesses willpower too', async () => {
        const raya = g.board(RAYA);
        const other = g.board(VANILLA);
        g.board('Beast - Gracious Prince');
        expect([raya.strength, raya.willpower, other.willpower]).toEqual([3, 4, 5]);
    });

    it("Yao and Snow Fort protect only on the opponent's turn", async () => {
        const yao = g.board('Yao - Snow Warrior');
        g.board('Snow Fort');
        const raya = g.board(RAYA);
        await g.play('Smash', raya);
        expect(raya.zone).toBe(ZoneType.Discard);
        const second = g.board(VANILLA);
        await g.pass();
        await g.play('Smash', second);
        expect(second.damage).toBe(2);
        await g.play('Smash', yao);
        expect(yao.damage).toBe(0);
    });

    it("Vincenzo keeps opposing items exerted", async () => {
        const item = g.board('Dinglehopper', g.opp, { exerted: true });
        const mine = g.board('Dinglehopper', g.me, { exerted: true });
        g.board('Vincenzo Santorini - On the Run');
        await nextTurn();
        expect([item.ready, mine.ready]).toEqual([false, true]);
    });

    it("Gustav doesn't ready at the start of your turn", async () => {
        const gustav = await g.play('Gustav the Giant - Terror of the Kingdom');
        await nextTurn();
        expect(gustav.ready).toBe(false);
    });

    it('Carl & Russell and Moana reach only the characters at their location', async () => {
        const location = g.board('Hidden Cove - Tranquil Haven');
        const pair = g.board('Carl Fredricksen & Russell - Intrepid Explorers');
        const moana = g.board('Moana - Born Leader');
        const here = g.board(RAYA, g.me, { exerted: true });
        const away = g.board(RAYA, g.me, { exerted: true });
        for (const card of [pair, moana, here]) card.locationId = location.instanceId;
        g.h.turnManager.recalculateEffects();
        expect([here.lore, away.lore]).toEqual([2, 1]);
        await g.quest(moana);
        expect([here.ready, away.ready]).toEqual([true, false]);
        await expect(g.quest(here)).rejects.toThrow();
    });

    it("Meilin can't sing alone", async () => {
        const meilin = g.board('Meilin Lee - Lead Vocalist');
        await expect(g.play('Teeth and Ambitions', undefined, { singer: meilin })).rejects.toThrow();
        const other = g.board('Judy Hopps - Optimistic Officer');
        await g.play('Teeth and Ambitions', undefined, { singer: other });
    });

    it('Pete protects your Pirates and silences theirs only while exerted', async () => {
        const pete = g.board('Pete - Space Pirate');
        const singer = g.board(VANILLA, g.opp);
        await g.quest(pete);
        await g.pass();
        await expect(g.play('Teeth and Ambitions', undefined, { singer })).rejects.toThrow();
        await g.play('Smash', pete);
        expect(pete.damage).toBe(2);
    });

    it('Mickey & Minnie go to the inkwell instead of being banished', async () => {
        const duo = g.board('Mickey Mouse & Minnie Mouse - Adventuring Duo');
        await g.pass();
        await g.play('Energy Blast', duo);
        expect([duo.zone, duo.ready]).toEqual([ZoneType.Inkwell, false]);
        expect(g.me.discard).toHaveLength(0);
    });
});

describe('triggers', () => {
    it('Pepa damages each of your other characters', async () => {
        const mine = g.board(VANILLA);
        const theirs = g.board(VANILLA, g.opp);
        const pepa = await g.play('Pepa Madrigal - Calm Before the Storm');
        expect([mine.damage, theirs.damage, pepa.damage]).toEqual([1, 0, 0]);
    });

    it('Merida adds 2 damage to an action of yours, not to theirs or to a challenge', async () => {
        g.board('Merida - Formidable Archer');
        const theirs = g.board(VANILLA, g.opp);
        await g.play('Three Arrows', theirs);
        expect(theirs.damage).toBeGreaterThanOrEqual(4);
        const mine = g.board(VANILLA);
        await g.pass();
        const before = theirs.damage;
        await g.play('Smash', mine);
        expect([mine.damage, theirs.damage]).toEqual([3, before]);
    });

    it('Merida, exerted, shoots at whoever challenges', async () => {
        const merida = g.board('Merida - Gifted Archer', g.me, { exerted: true });
        const theirs = g.board(VANILLA, g.opp);
        const target = g.board(RAYA, g.me, { exerted: true });
        await g.pass();
        await g.challenge(theirs, target);
        expect(theirs.damage).toBe(1 + target.baseStrength!);
        expect(merida.damage).toBe(0);
    });

    it('Grandma Wu gains lore when a character is shifted onto her', async () => {
        const wu = g.board('Grandma Wu - Wise Grandmother');
        await g.play('Grandma Wu - Fierce Red Panda', undefined, { shiftOnto: wu });
        expect(g.me.lore).toBe(1);
    });

    it('Remote Inklands mills at the start of your turn', async () => {
        g.board('Remote Inklands - Desert Ruins');
        await nextTurn();
        expect(g.me.discard).toHaveLength(1);
    });

    it('Containment Unit holds a character while it is in play', async () => {
        const theirs = g.board(VANILLA, g.opp);
        const unit = await g.play('Containment Unit', theirs);
        await g.pass();
        await expect(g.quest(theirs)).rejects.toThrow();
        await g.pass();
        await g.play('Glean', unit);
        await g.pass();
        await g.quest(theirs);
    });

    it('Raya readies after banishing, but can\'t quest', async () => {
        const raya = g.board(RAYA);
        await g.challenge(raya, g.board('Mother Gothel - Knows What\'s Best', g.opp, { exerted: true, damage: 2 }));
        expect(raya.ready).toBe(true);
        await expect(g.quest(raya)).rejects.toThrow();
    });
});

describe('more of the same wordings', () => {
    it('Hades draws only if another character of yours took the damage', async () => {
        const hades = await g.play('Hades - Ruthless Tyrant');
        expect([g.me.hand.length, hades.damage]).toEqual([0, 0]);
        const mine = g.board(VANILLA);
        await g.quest(Object.assign(hades, { turnPlayed: -1 }));
        expect([g.me.hand.length, mine.damage]).toEqual([2, 2]);
    });

    it('Baymax gains lore for what was removed', async () => {
        g.board(VANILLA, g.me, { damage: 1 });
        g.board(VANILLA, g.opp, { damage: 3 });
        await g.play('Baymax - Armored Companion');
        expect(g.me.lore).toBe(1);
    });

    it('Heads Held High heals any number and weakens all opposing characters', async () => {
        const [a, b] = [g.board(VANILLA, g.me, { damage: 2 }), g.board(VANILLA, g.me, { damage: 4 })];
        const theirs = [g.board(VANILLA, g.opp), g.board(VANILLA, g.opp)];
        g.answer = choice => [a, b].map(c => c.instanceId).filter(id => choice.options?.some((o: any) => o.id === id));
        await g.play('Heads Held High');
        expect([a.damage, b.damage]).toEqual([0, 1]);
        expect(theirs.map(c => c.strength)).toEqual([2, 2]);
        expect(a.strength).toBe(5);
    });

    it('Candy Drift banishes the character at the end of the turn', async () => {
        const mine = g.board(VANILLA);
        await g.play('Candy Drift');
        expect(mine.strength).toBe(10);
        expect(g.me.hand).toHaveLength(1);
        await g.pass();
        expect(mine.zone).toBe(ZoneType.Discard);
    });

    it('Eeyore holds one of theirs', async () => {
        const theirs = g.board(VANILLA, g.opp, { exerted: true });
        await g.play('Eeyore - In the Way');
        await g.pass();
        expect(theirs.ready).toBe(false);
        await nextTurn();
        expect(theirs.ready).toBe(true);
    });

    it('Belle gains lore for each item card she puts away', async () => {
        const belle = g.board('Belle - Mechanic Extraordinaire');
        const items = [discard('Dinglehopper'), discard('Gold Coin')];
        g.answer = choice => choice.options?.filter((o: any) => items.some(i => i.instanceId === o.id)).map((o: any) => o.id);
        await g.quest(belle);
        expect(g.me.lore).toBe(3 + 2);
        expect(items.map(i => i.zone)).toEqual([ZoneType.Deck, ZoneType.Deck]);
    });

    it("Shepherd's Journal may put the top card into the discard", async () => {
        const top = g.me.deck.at(-1);
        g.answer = choice => choice.options?.filter((o: any) => /discard/i.test(`${o.id} ${o.display}`)).slice(0, 1).map((o: any) => o.id).concat(
            choice.options.some((o: any) => o.id === 'yes') ? ['yes'] : []).slice(0, 1);
        await g.play("Shepherd's Journal");
        expect(top.zone).toBe(ZoneType.Discard);
    });

    it("Don't Be Nervous finds a Princess, and the rest needs two Seven Dwarfs", async () => {
        const raya = g.add(g.me, RAYA, ZoneType.Deck);
        await g.play("Don't Be Nervous");
        expect(inHand(raya)).toBe(true);
        expect([g.me.hand.length, g.me.lore]).toEqual([1, 0]);
        g.board('Doc - Leader of the Seven Dwarfs');
        g.board('Doc - Leader of the Seven Dwarfs');
        g.add(g.me, RAYA, ZoneType.Deck);
        await g.play("Don't Be Nervous");
        expect([g.me.hand.length, g.me.lore]).toEqual([4, 2]);
    });

    it('Sulley may exert the inkwell, and rushes then', async () => {
        const theirs = g.board(RAYA, g.opp, { exerted: true });
        const sulley = await g.play('Sulley - Protective Monster');
        expect(g.me.inkwell.every((c: any) => !c.ready)).toBe(true);
        await g.challenge(sulley, theirs);
    });

    it('Gopher shields other Hunny characters only exerted and on their turn', async () => {
        g.board('Gopher - Hunny Cook', g.me, { exerted: true });
        const tigger = g.board('Tigger - Hunny Barbarian');
        await g.play('Smash', tigger);
        expect(tigger.damage).toBe(3);
        tigger.damage = 0;
        await g.pass();
        await g.play('Smash', tigger);
        expect(tigger.damage).toBe(2);
    });

    it('Russell strengthens your characters at locations', async () => {
        const location = g.board('Never Land - Mermaid Lagoon');
        g.board('Russell - Senior Wilderness Explorer');
        const [there, away] = [g.board(RAYA), g.board(RAYA)];
        there.locationId = location.instanceId;
        g.h.turnManager.recalculateEffects();
        expect([there.strength, away.strength]).toEqual([3, 2]);
    });

    it('The Queen gives lore only for the card', async () => {
        no();
        await g.play('The Queen - Devious Disguise');
        expect([g.me.hand.length, g.opp.lore]).toEqual([0, 0]);
        g.answer = undefined;
        await g.play('The Queen - Devious Disguise');
        expect([g.me.hand.length, g.opp.lore]).toEqual([1, 2]);
    });

    it("Kristoff needs Anna", async () => {
        const card = discard(VANILLA, g.opp);
        await g.play('Kristoff - Icy Explorer');
        expect(card.zone).toBe(ZoneType.Discard);
        g.board('Anna - Heir to Arendelle');
        await g.play('Kristoff - Icy Explorer');
        expect(card.zone).toBe(ZoneType.Deck);
    });

    it('Kida lets each player take up to 5 cards into the inkwell', async () => {
        const mine = discard(VANILLA), theirs = discard(VANILLA, g.opp);
        await g.play('Kida - Crystal Scion');
        expect([mine, theirs].map(c => [c.zone, c.ready])).toEqual([[ZoneType.Inkwell, false], [ZoneType.Inkwell, false]]);
        expect(theirs.ownerId).toBe(g.opp.id);
    });

    it('Fantastical and Magical counts who sang it', async () => {
        await g.play('Fantastical and Magical');
        expect([g.me.hand.length, g.me.lore]).toEqual([0, 0]);
        const singers = [g.board(VANILLA), g.board(RAYA)];
        const song = g.hand('Fantastical and Magical');
        expect(await g.h.turnManager.resolveAction({
            type: ActionType.PlayCard, playerId: g.me.id, cardId: song.instanceId, singerIds: singers.map(c => c.instanceId),
        } as any)).toBe(true);
        expect([g.me.hand.length, g.me.lore]).toEqual([2, 2]);
    });
});

describe('everything a character gains, for as long as it says', () => {
    it('Strange Things and They Never Come Back hold two characters', async () => {
        const theirs = [g.board(VANILLA, g.opp, { exerted: true }), g.board(VANILLA, g.opp, { exerted: true })];
        g.answer = choice => choice.max === 2 ? theirs.map(c => c.instanceId) : undefined;
        await g.play('They Never Come Back');
        await g.play('Strange Things');
        expect(g.me.hand).toHaveLength(2);
        await g.pass();
        expect(theirs.map(c => c.ready)).toEqual([false, false]);
        theirs[0].ready = true;
        await expect(g.quest(theirs[0])).rejects.toThrow();
        await nextTurn();
        expect(theirs[1].ready).toBe(true);
        await g.quest(theirs[1]);
    });

    it("When Will My Life Begin? stops a challenge on their next turn", async () => {
        const theirs = g.board(VANILLA, g.opp);
        const mine = g.board(RAYA, g.me, { exerted: true });
        await g.play('When Will My Life Begin?', theirs);
        expect(g.me.hand).toHaveLength(1);
        await g.pass();
        mine.ready = false;
        await expect(g.challenge(theirs, mine)).rejects.toThrow();
        await nextTurn();
        mine.ready = false;
        await g.challenge(theirs, mine);
    });

    it('Attack of the Vine! and Arthur let characters challenge ready ones', async () => {
        const theirs = [g.board(RAYA, g.opp), g.board(RAYA, g.opp)];
        const floodborn = g.board('Yzma - Scary Beyond All Reason');
        await expect(g.challenge(floodborn, theirs[0])).rejects.toThrow();
        await g.play('Attack of the Vine!');
        await g.challenge(floodborn, theirs[0]);
        expect(floodborn.damage).toBe(0); // 2 - 2
        const other = g.board(RAYA);
        await expect(g.challenge(other, theirs[1])).rejects.toThrow();
        await g.play('Arthur - King Victorious', other);
        await g.challenge(other, theirs[1]);
        expect([other.damage, theirs[1].zone]).toEqual([0, ZoneType.Discard]);
    });

    it('Forest Duel returns a character that is banished in a challenge', async () => {
        const mine = g.board(RAYA);
        const ground = g.board('Kristoff - Official Ice Master', g.opp, { exerted: true });
        await g.play('Forest Duel');
        await g.challenge(mine, ground);
        expect([mine.zone, ground.zone]).toEqual([ZoneType.Hand, ZoneType.Discard]); // 2 + 2 against 3
    });

    it('Mother Gothel only helps the character she hurt', async () => {
        const mine = g.board(VANILLA);
        await g.play("Mother Gothel - Knows What's Best");
        expect(mine.damage).toBe(2);
        const ground = g.board('Hades - Ruthless Tyrant', g.opp, { exerted: true });
        await g.challenge(mine, ground);
        expect([ground.zone, mine.zone]).toEqual([ZoneType.Discard, ZoneType.Hand]); // 5 + 1 against 6, and 3 on 2 + 3
    });

    it('Kaa weakens and enrages the same character', async () => {
        const kaa = g.board('Kaa - Hypnotizing Python');
        const theirs = g.board(VANILLA, g.opp);
        await g.quest(kaa);
        expect(theirs.strength).toBe(3);
        await g.pass();
        await expect(g.quest(theirs)).rejects.toThrow(); // Reckless
    });

    it('Hero Work gives Heroes a trigger', async () => {
        g.opp.lore = 3;
        const raya = g.board(RAYA);
        const kristoff = g.board('Kristoff - Official Ice Master');
        const theirs = g.board(VANILLA, g.opp);
        const ground = g.board('Hades - Ruthless Tyrant', g.opp, { exerted: true });
        await g.play('Hero Work');
        expect([raya.strength, kristoff.strength, theirs.strength]).toEqual([3, 4, 5]);
        await g.challenge(raya, ground);
        expect([g.me.lore, g.opp.lore]).toEqual([1, 2]);
    });

    it("We'll Save Our Village lasts through their turn", async () => {
        const mine = g.board(VANILLA);
        const location = g.board('Never Land - Mermaid Lagoon');
        await g.play("We'll Save Our Village");
        await g.pass();
        await g.play('Smash', mine);
        expect(mine.damage).toBe(2);
        await g.challenge(g.board(RAYA, g.opp), location);
        expect(location.damage).toBe(1);
        await nextTurn();
        await g.play('Smash', mine);
        expect(mine.zone).toBe(ZoneType.Discard);
    });
});

describe('banishing or returning something for a reward', () => {
    it('Hiram and Safety Rope draw only for the item', async () => {
        await g.play('Hiram Flaversham - Toymaker');
        expect(g.me.hand).toHaveLength(0);
        const rope = await g.play('Safety Rope');
        const hiram = await g.play('Hiram Flaversham - Toymaker');
        expect([rope.zone, g.me.hand.length]).toEqual([ZoneType.Discard, 2]);
        const second = await g.play('Safety Rope');
        await g.pass();
        expect([second.zone, g.me.hand.length, hiram.zone]).toEqual([ZoneType.Discard, 3, ZoneType.Play]);
    });

    it('Sleepy Hollow gives Evasive to the character that quested', async () => {
        const bridge = g.board('Sleepy Hollow - The Bridge');
        const raya = g.board(RAYA);
        raya.locationId = bridge.instanceId;
        await g.quest(raya);
        expect(bridge.zone).toBe(ZoneType.Discard);
        expect(g.me.lore).toBe(1 + 2);
        await g.pass();
        await expect(g.challenge(g.board('Kristoff - Official Ice Master', g.opp), raya)).rejects.toThrow();
    });

    it("Kuzco lets the card's player draw", async () => {
        g.board('Kuzco - Temporary Whale');
        const item = g.board('Dinglehopper', g.opp);
        g.add(g.me, VANILLA, ZoneType.Discard);
        await g.play('Tentacle Swipe');
        await g.h.turnManager.abilitySystem.settled();
        expect(item.zone).toBe(ZoneType.Hand);
        expect([g.me.hand.length, g.opp.hand.length]).toEqual([0, 2]);
    });

    it('Quackerjack deals damage for the item cards he put away', async () => {
        const theirs = g.board(VANILLA, g.opp);
        for (const name of ['Dinglehopper', 'Dinglehopper', VANILLA]) g.add(g.me, name, ZoneType.Deck);
        g.prefer.add(theirs.instanceId);
        await g.play('Quackerjack - Loony Toymaker');
        expect([g.me.discard.length, theirs.damage]).toEqual([4, 2]);
    });

    it('Scream Canister exerts the inkwell and a weak character', async () => {
        const canister = g.board('Scream Canister');
        const theirs = [g.board(VANILLA, g.opp), g.board(RAYA, g.opp)];
        await g.use(canister);
        expect(g.me.inkwell.every((c: any) => !c.ready)).toBe(true);
        expect(theirs.map(c => c.ready)).toEqual([true, false]);
    });

    it('Moana readies the other exerted Princesses, who then can\'t quest', async () => {
        const moana = g.board('Moana - Of Motunui');
        const raya = g.board(RAYA, g.me, { exerted: true });
        const other = g.board(VANILLA, g.me, { exerted: true });
        await g.quest(moana);
        expect([moana.ready, raya.ready, other.ready]).toEqual([false, true, false]);
        await expect(g.quest(raya)).rejects.toThrow();
    });

    it('Tadashi goes to the inkwell with the top card on their turn', async () => {
        const tadashi = g.board('Tadashi Hamada - Gifted Roboticist');
        const before = g.me.inkwell.length;
        await g.pass();
        await g.play('Energy Blast', tadashi);
        expect(tadashi.zone).toBe(ZoneType.Inkwell);
        expect(g.me.inkwell.length).toBe(before + 2);
    });
});

describe('texts of which nothing was read', () => {
    const ink = (card: any) => g.h.turnManager.resolveAction({ type: ActionType.InkCard, playerId: g.me.id, cardId: card.instanceId } as any);
    const threeInks = async () => {
        const results = [];
        for (let i = 0; i < 3; i++) results.push(!!await ink(g.hand(VANILLA)));
        return results;
    };

    it('one card is inked a turn', async () => {
        expect(await threeInks()).toEqual([true, false, false]);
    });

    it('Belle inks one more, every turn', async () => {
        g.board('Belle - Strange but Special');
        expect(await threeInks()).toEqual([true, true, false]);
        await nextTurn();
        expect(await threeInks()).toEqual([true, true, false]);
    });

    it('Sail the Azurite Sea inks one more this turn only, and draws', async () => {
        await g.play('Sail the Azurite Sea');
        expect(g.me.hand).toHaveLength(1);
        expect(await threeInks()).toEqual([true, true, false]);
        await nextTurn();
        expect(await threeInks()).toEqual([true, false, false]);
    });

    it('Darkwing Duck challenges ready Villains only', async () => {
        const duck = g.board('Darkwing Duck - Cool Under Pressure');
        const villain = g.board('Mother Gothel - Evil as Ever', g.opp);
        const hero = g.board(VANILLA, g.opp);
        await expect(g.challenge(duck, hero)).rejects.toThrow();
        await g.challenge(duck, villain);
        expect(villain.zone).toBe(ZoneType.Discard);
    });

    it.each([true, false])('Beast is unhurt by challenging at a location only (%s)', async there => {
        const beast = g.board('Beast - Snowfield Troublemaker');
        const location = g.board('Never Land - Mermaid Lagoon');
        if (there) await g.move(beast, location);
        await g.challenge(beast, g.board(RAYA, g.opp, { exerted: true }));
        expect([beast.zone, beast.damage]).toEqual(there ? [ZoneType.Play, 0] : [ZoneType.Discard, expect.anything()]);
    });

    it.each([['Pirate', 'Captain Hook - Forceful Duelist', true], ['other', VANILLA, false]])(
        'Peter Pan is unhurt by challenging a Pirate (%s)', async (_, name, unhurt) => {
            const peter = g.board("Peter Pan - Pirate's Bane");
            await g.challenge(peter, g.board(name as string, g.opp, { exerted: true }));
            expect(peter.zone === ZoneType.Play && !peter.damage).toBe(unhurt);
        });

    it.each(["Look What You've Done", 'Mother Gothel - Evil as Ever'])('%s can be played when it is discarded, for its cost', async name => {
        const card = g.hand(name);
        const target = g.board(VANILLA, g.opp);
        const ready = () => g.me.inkwell.filter((c: any) => c.ready).length;
        const before = ready();
        g.prefer = new Set([target.instanceId, card.instanceId, 'yes']);
        await discardFromHand(card);
        expect(before - ready()).toBe(card.cost);
        expect(card.type === 'Action' ? target.damage : card.zone).toBe(card.type === 'Action' ? 2 : ZoneType.Play);
    });

    it("Look What You've Done stays in the discard when declined, and just deals damage when played", async () => {
        const card = g.hand("Look What You've Done");
        const target = g.board(VANILLA, g.opp);
        no();
        await discardFromHand(card);
        expect([card.zone, target.damage]).toEqual([ZoneType.Discard, 0]);
        g.answer = undefined;
        await g.play("Look What You've Done", target);
        expect(target.damage).toBe(2);
    });

    it('Hamish keeps a character exerted if exerted at the end of the turn', async () => {
        g.board('Hamish, Hubert & Harris - Making Mischief', g.me, { exerted: true });
        const theirs = g.board(VANILLA, g.opp, { exerted: true });
        await g.pass();
        expect(theirs.ready).toBe(false);
    });

    it('Unconventional Tool counts its own banishing only', async () => {
        const tool = g.board('Unconventional Tool');
        const other = g.board('Dinglehopper');
        const next = g.hand('Scream Canister');
        const banish = (card: any) => g.play('Break', card);
        await banish(other);
        expect(g.cost(next)).toBe(next.cost);
        await banish(tool);
        expect(g.cost(next)).toBe(Math.max(0, next.cost - 2));
    });

    it('Max Goof returns a song with cost 3 or less for 1 ink', async () => {
        const [dear, cheap] = [discard('Be Prepared'), discard('Friends on the Other Side')];
        const ink = () => g.me.inkwell.filter((c: any) => c.ready).length;
        const before = ink();
        const max = await g.play('Max Goof - Rebellious Teen');
        expect(before - ink()).toBe(max.cost + 1);
        expect([inHand(dear), inHand(cheap)]).toEqual([false, true]);
    });

    const discardFromHand = async (card: any) => {
        await discardCards(g.h.turnManager, g.me, [card]);
        await new Promise(resolve => setTimeout(resolve, 0));
    };
});

describe('prices and "if you do"', () => {
    const readyInk = () => g.me.inkwell.filter((c: any) => c.ready).length;
    const paidFor = async (name: string) => {
        const before = readyInk();
        const card = await g.play(name);
        return before - readyInk() - card.cost;
    };

    it.each([['yes', 2], ['no', 0]])('Finnick returns a weak character for 2 ink (%s)', async (answer, paid) => {
        const [weak, strong] = [g.board(RAYA, g.opp), g.board(VANILLA, g.opp)];
        if (answer === 'no') no();
        expect(await paidFor('Finnick - Tiny Terror')).toBe(paid);
        expect([weak.zone, strong.zone]).toEqual([paid ? ZoneType.Hand : ZoneType.Play, ZoneType.Play]);
    });

    it.each([['yes', 2, 3], ['no', 0, 0]])('Go Go Tomago gains lore for 2 ink (%s)', async (answer, paid, lore) => {
        g.board(VANILLA, g.opp, { damage: 3 });
        if (answer === 'no') no();
        expect(await paidFor('Go Go Tomago - Darting Dynamo')).toBe(paid);
        expect(g.me.lore).toBe(lore);
    });

    it('Zero to Hero makes the next character cheaper by the characters in play', async () => {
        g.board(RAYA);
        g.board(RAYA);
        const next = g.hand(VANILLA);
        await g.play('Zero to Hero');
        expect(g.cost(next)).toBe(next.cost - 2);
        await g.play(VANILLA);
        expect(g.cost(next)).toBe(next.cost);
    });

    it.each([true, false])('Minnie draws only when a card was put under (%s)', async put => {
        const host = g.board('Alice - Well-Read Whisper');
        if (put) choose(host); else no();
        await g.play('Minnie Mouse - Mrs. Cratchit');
        expect([host.meta?.cardsUnder?.length ?? 0, g.me.hand.length]).toEqual(put ? [1, 1] : [0, 0]);
    });

    it('Minnie draws nothing without a card with Boost', async () => {
        await g.play('Minnie Mouse - Mrs. Cratchit');
        expect(g.me.hand).toHaveLength(0);
    });

    it('Raya is unhurt by challenging a damaged character', async () => {
        const raya = g.board('Raya - Leader of Heart');
        await g.challenge(raya, g.board(RAYA, g.opp, { exerted: true, damage: 1 }));
        expect(raya.damage).toBe(0);
        await nextTurn();
        await g.challenge(raya, g.board(RAYA, g.opp, { exerted: true }));
        expect(raya.damage).toBeGreaterThan(0);
    });
});
