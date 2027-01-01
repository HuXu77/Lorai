import { beforeEach, describe, expect, it } from 'vitest';
import { HeuristicBot } from '../../ai/heuristic-bot';
import { getValidActions } from '../../engine/ai/valid-actions';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Roadmap 2.10: cards that did something else than what is printed on them when played. */

const PLAIN = 'Kashekim - Ancient Ruler'; // 4/3, cost 3
const SMALL = 'Lumiere - Nimble Candelabra'; // 1/1
const LAGOON = 'Never Land - Mermaid Lagoon'; // location, 1 lore
const ITEM = 'Lantern';
const SONG = 'Hakuna Matata';
const DONALD = 'Donald Duck - Perfect Gentleman';

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 5; });

const decline = () => { g.answer = c => c.options?.some((o: any) => o.id === 'no') ? ['no'] : []; };
/** Take the "yes", and these cards wherever they are offered. */
const accept = (...cards: CardInstance[]) => {
    const ids = ['yes', ...cards.map(c => c.instanceId)];
    g.answer = c => (c.options ?? []).map((o: any) => o.id).filter((id: string) => ids.includes(id));
};
const offered = () => g.asked.flatMap(c => (c.options ?? []).filter((o: any) => o.valid !== false).map((o: any) => o.id));
const lore = () => [g.me.lore, g.opp.lore];
const discard = (name: string) => g.add(g.me, name, ZoneType.Discard);
const at = async (name: string, location: CardInstance) => { const c = g.board(name); await g.move(c, location); return c; };

/** What happens, and what is expected of it. */
const does: [string, () => Promise<unknown>, unknown][] = [
    ['Carl Fredricksen - On the Move draws as many cards as his location has lore', async () => {
        const carl = await at('Carl Fredricksen - On the Move', g.board(LAGOON));
        const before = g.me.hand.length;
        await g.quest(carl);
        return g.me.hand.length - before;
    }, 1],
    ["Most Everyone's Mad Here gains the damage, then banishes", async () => {
        const target = g.board(PLAIN, g.opp); target.damage = 2;
        accept(target);
        await g.play("Most Everyone's Mad Here");
        return [target.zone, g.me.lore];
    }, ['Discard', 2]],
    ['Pocahontas gains the lore of the other exerted character', async () => {
        const other = g.board('Stitch - Rock Star'); other.ready = false;
        const pocahontas = g.board('Pocahontas - Following the Wind');
        accept(other);
        await g.quest(pocahontas);
        return g.me.lore - pocahontas.lore - other.lore;
    }, 0],
    ['Anna gains the lore of a character in the discard, who goes under the deck', async () => {
        const old = discard('Stitch - Rock Star'), anna = g.board('Anna - Soothing Sister');
        accept(old);
        await g.quest(anna);
        return [g.me.lore - anna.lore - old.lore, g.me.deck.indexOf(old)];
    }, [0, 0]],
    ['Red Alert takes a lore if you have a Monster', async () => {
        g.board('Roz - Always Watching');
        const target = g.board(SMALL, g.opp);
        await g.play('Red Alert', target);
        return [target.zone, ...lore()];
    }, ['Discard', 0, 4]],
    ['Red Alert takes no lore without a Monster', async () => {
        const target = g.board(SMALL, g.opp);
        await g.play('Red Alert', target);
        return [target.zone, ...lore()];
    }, ['Discard', 0, 5]],
    ['Thievery', async () => { await g.play('Thievery'); return lore(); }, [1, 4]],
    ['LeFou - Cake Thief', async () => {
        const [lefou, item] = [g.board('LeFou - Cake Thief'), g.board(ITEM)];
        await g.use(lefou, undefined, {});
        return [item.zone, ...lore()];
    }, ['Discard', 1, 4]],
    ['The Thunderquack makes only opposing characters Villains', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        g.board('The Thunderquack');
        return [mine, theirs].map(c => (c.subtypes ?? []).includes('Villain'));
    }, [false, true]],
    ['Chief Bogo - Calling the Shots makes only your other characters Detectives', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        const bogo = g.board('Chief Bogo - Calling the Shots');
        const own = [...(g.h.getCard('Chief Bogo - Calling the Shots')!.subtypes ?? [])];
        return [[mine, theirs].map(c => (c.subtypes ?? []).includes('Detective')), (bogo.subtypes ?? []).length === own.length];
    }, [[true, false], true]],
    ['Donald Duck - Perfect Gentleman lets each player draw', async () => {
        g.board(DONALD);
        await g.pass();
        accept();
        const before = [g.me.hand.length, g.opp.hand.length];
        await g.pass();
        return [g.me.hand.length - before[0], g.opp.hand.length - before[1]];
    }, [2, 1]],
    ['Donald Duck - Perfect Gentleman: each player may decline', async () => {
        g.board(DONALD);
        await g.pass();
        decline();
        const before = [g.me.hand.length, g.opp.hand.length];
        await g.pass();
        return [g.me.hand.length - before[0], g.opp.hand.length - before[1]];
    }, [1, 0]],
    ['Amethyst Chromicon: each player decides for themselves', async () => {
        const item = g.board('Amethyst Chromicon');
        const before = [g.me.hand.length, g.opp.hand.length];
        g.answer = c => [c.playerId === g.opp.id ? 'yes' : 'no'];
        await g.use(item);
        return [g.me.hand.length - before[0], g.opp.hand.length - before[1]];
    }, [0, 1]],
    ['Support can be given to an opposing character', async () => {
        const support = g.board('Philoctetes - Trainer of Heroes');
        const theirs = g.board(PLAIN, g.opp);
        accept(theirs);
        await g.quest(support);
        return [offered().includes(support.instanceId), theirs.strength];
    }, [false, 7]],
    ['Support cannot be given to an opposing character with Ward', async () => {
        const warded = g.board('Aladdin - Prince Ali', g.opp);
        await g.quest(g.board('Philoctetes - Trainer of Heroes'));
        return offered().includes(warded.instanceId);
    }, false],
    ['Ursula - Deal Maker cannot choose herself', async () => {
        const other = g.board(PLAIN);
        accept(other);
        const ursula = await g.play('Ursula - Deal Maker');
        return [offered().includes(ursula.instanceId), offered().includes(other.instanceId)];
    }, [false, true]],
    ['Goofy - Set for Adventure does not offer a character who is already there', async () => {
        const location = g.board(LAGOON);
        const [there, away] = [await at(PLAIN, location), g.board(SMALL)];
        accept(away);
        const goofy = await at('Goofy - Set for Adventure', location);
        return [there, away, goofy].map(c => offered().includes(c.instanceId)).concat((away as any).locationId === location.instanceId);
    }, [false, true, false, true]],
    ['Dash Parr - Lava Runner can quest the turn he is played', async () => {
        const dash = await g.play('Dash Parr - Lava Runner');
        await g.quest(dash);
        return g.me.lore > 0;
    }, true],
    ['Mirabel Madrigal - Curious Child gains no lore without a song', async () => {
        g.hand(PLAIN);
        accept();
        await g.play('Mirabel Madrigal - Curious Child');
        return g.me.lore;
    }, 0],
    ['Mirabel Madrigal - Curious Child reveals a song, which stays in hand', async () => {
        const song = g.hand(SONG);
        accept(song);
        await g.play('Mirabel Madrigal - Curious Child');
        return [g.me.lore, song.zone];
    }, [1, 'Hand']],
];
it.each(does)('%s', async (_, play, expected) => expect(await play()).toEqual(expected));

/** "You may": the same play once accepted and once declined. */
const may: [string, () => Promise<() => unknown>, unknown, unknown][] = [
    ["Robin's Bow", async () => {
        const [bow, robin] = [g.board("Robin's Bow", g.me, { exerted: true }), g.board('Robin Hood - Unrivaled Archer')];
        await g.quest(robin);
        return () => bow.ready;
    }, true, false],
    ['Motunui - Island Paradise', async () => {
        const target = await at(SMALL, g.board('Motunui - Island Paradise'));
        const answer = g.answer; g.answer = c => c.options?.some((o: any) => o.id === target.instanceId) ? [target.instanceId] : answer!(c);
        await g.play('Dragon Fire', target);
        return () => target.zone;
    }, 'Inkwell', 'Discard'],
    ['Magic Broom - Swift Cleaner', async () => {
        const broom = discard('Magic Broom - Bucket Brigade');
        await g.play('Magic Broom - Swift Cleaner');
        return () => broom.zone;
    }, 'Deck', 'Discard'],
    ['Camilo Madrigal - Family Copycat', async () => {
        const [camilo, other] = [g.board('Camilo Madrigal - Family Copycat'), g.board(PLAIN)];
        if (g.answer!({ options: [{ id: 'yes' }, { id: 'no' }] })![0] === 'yes') accept(other);
        await g.quest(camilo);
        return () => [other.zone, g.me.lore - camilo.lore!];
    }, ['Hand', 1], ['Play', 0]],
    ['Razoul - Menacing Guard', async () => {
        const item = g.board(ITEM, g.opp);
        g.board('Jafar - Keeper of Secrets');
        if (g.answer!({ options: [{ id: 'yes' }, { id: 'no' }] })![0] === 'yes') accept(item);
        await g.play('Razoul - Menacing Guard');
        return () => item.zone;
    }, 'Discard', 'Play'],
    ['The Leviathan - Guardian of Atlantis', async () => {
        const theirs = [g.board(PLAIN, g.opp), g.board(PLAIN, g.opp)];
        const yes = g.answer!({ options: [{ id: 'yes' }, { id: 'no' }] })![0] === 'yes';
        for (let i = 0; i < 2; i++) {
            const mine = g.board(SMALL);
            const answer = g.answer; g.answer = undefined;
            await g.play('Dragon Fire', mine);
            g.answer = answer;
        }
        if (yes) accept(...theirs);
        await g.play('The Leviathan - Guardian of Atlantis');
        return () => theirs.map(c => c.zone);
    }, ['Discard', 'Discard'], ['Play', 'Play']],
];
it.each(may)('%s: you may', async (_, play, yes, no) => {
    accept();
    expect((await play())()).toEqual(yes);
    g = await Game.start(); g.me.lore = 0;
    decline();
    expect((await play())()).toEqual(no);
});

const tm = () => g.h.turnManager;
const quests = (card: CardInstance) => !tm().questProblem(card);
const challenges = (card: CardInstance, target: CardInstance) => !!tm().canChallenge(card, target);
const inMenu = (type: ActionType, card: CardInstance) =>
    getValidActions(tm(), card.ownerId).some(a => a.type === type && a.cardId === card.instanceId);
const banishes = async (attacker: CardInstance) => g.challenge(attacker, g.board(SMALL, g.opp, { exerted: true }));
const atLocation = async (name: string) => { const l = g.board(name), c = g.board(PLAIN); await g.move(c, l); return c; };

/** Roadmap 4.1 (static effects on opposing or all characters) and item 1 of the 2.10 list. */
const unchecked: [string, () => Promise<unknown>, unknown][] = [
    ["Captain Hook - Thinking a Happy Thought: cost 3 or less can't challenge him", async () => {
        const hook = g.board('Captain Hook - Thinking a Happy Thought', g.opp, { exerted: true });
        const other = g.board(PLAIN, g.opp, { exerted: true });
        const [three, more] = [g.board(PLAIN), g.board(VANILLA)];
        return [challenges(three, hook), challenges(more, hook), challenges(three, other)];
    }, [false, true, true]],
    ["Gantu - Galactic Federation Captain: cost 2 or less can't challenge his side", async () => {
        g.board('Gantu - Galactic Federation Captain', g.opp);
        const theirs = g.board(PLAIN, g.opp, { exerted: true });
        return [challenges(g.board('Dalmatian Puppy - Tail Wagger'), theirs), challenges(g.board(PLAIN), theirs)];
    }, [false, true]],
    ["Jafar - Tyrannical Hypnotist: opposing characters with cost 4 or less can't challenge", async () => {
        g.board('Jafar - Tyrannical Hypnotist', g.opp);
        const [mine, theirs] = [g.board(PLAIN, g.me, { exerted: true }), g.board(PLAIN, g.opp, { exerted: true })];
        const small = g.board(PLAIN);
        const now = [challenges(small, theirs), inMenu(ActionType.Challenge, small), challenges(g.board(VANILLA), theirs)];
        await g.pass();
        return [...now, challenges(g.board(PLAIN, g.opp), mine)];
    }, [false, false, true, true]],
    ["Hall of Illusions: opposing characters can't quest", async () => {
        g.board('Hall of Illusions - Mysterious Chamber', g.opp);
        const mine = g.board(PLAIN);
        return [quests(mine), inMenu(ActionType.Quest, mine), quests(g.board(PLAIN, g.opp))];
    }, [false, false, true]],
    ['Donald Duck - Flustered Sorcerer: opponents need 25 lore', async () => {
        const donald = g.board('Donald Duck - Flustered Sorcerer', g.opp);
        g.me.lore = 20;
        await g.quest(g.board(PLAIN));
        const before = g.h.game.state.winnerId;
        g.prefer.add(donald.instanceId);
        await g.play('Dragon Fire', donald);
        return [before, g.h.game.state.winnerId === g.me.id];
    }, [undefined, true]],
    ["Sisu - Emboldened Warrior counts the cards in opponents' hands", async () => {
        const sisu = g.board('Sisu - Emboldened Warrior');
        for (let i = 0; i < 2; i++) g.hand(PLAIN, g.opp);
        g.hand(PLAIN);
        tm().recalculateEffects();
        return sisu.strength;
    }, 1 + 2],
    ["Ursula's Garden: opposing characters get -1 lore while someone exerted is there", async () => {
        const theirs = g.board(VANILLA, g.opp), mine = g.board(VANILLA);
        const there = await atLocation("Ursula's Garden - Full of the Unfortunate");
        const ready = theirs.lore! - mine.lore!;
        await g.quest(there);
        return [ready, theirs.lore! - mine.lore!];
    }, [0, -1]],
    ['Flash - Efficient Clerk: nobody has Rush, on either side', async () => {
        const target = g.board(SMALL, g.opp, { exerted: true });
        const mine = await g.play('Rafiki - Mysterious Sage');
        const before = challenges(mine, target);
        const flash = g.board('Flash - Efficient Clerk', g.opp);
        const during = [challenges(mine, target), inMenu(ActionType.Challenge, mine)];
        g.prefer.add(flash.instanceId);
        await g.play('Dragon Fire', flash);
        return [before, ...during, challenges(mine, target)];
    }, [true, false, false, true]],

    // "can't quest" and "can't challenge" that an effect gives
    ['Elsa - Ice Surfer is readied and can no longer quest', async () => {
        const elsa = g.board('Elsa - Ice Surfer', g.me, { exerted: true });
        await g.play('Anna - Heir to Arendelle');
        const now = [elsa.ready, quests(elsa), inMenu(ActionType.Quest, elsa), inMenu(ActionType.Challenge, elsa)];
        await g.pass(); await g.pass();
        return [...now, quests(elsa)];
    }, [true, false, false, false, true]],
    ['Rama - Vigilant Father is readied and can no longer quest', async () => {
        const rama = g.board('Rama - Vigilant Father', g.me, { exerted: true });
        await g.play(VANILLA);
        return [rama.ready, quests(rama)];
    }, [true, false]],
    ["Simba - Rightful King: the chosen character can't challenge during their next turn", async () => {
        const simba = g.board('Simba - Rightful King'), theirs = g.board(VANILLA, g.opp);
        g.prefer.add(theirs.instanceId);
        await banishes(simba);
        await g.pass();
        const then = [challenges(theirs, simba), quests(theirs)];
        await g.pass(); simba.ready = false; await g.pass();
        simba.ready = false;
        return [...then, challenges(theirs, simba)];
    }, [false, true, true]],

    ['Isabela Madrigal - Golden Child: your other characters can no longer quest this turn', async () => {
        const isabela = g.board('Isabela Madrigal - Golden Child'), other = g.board(PLAIN);
        await g.quest(isabela);
        const now = [quests(other), inMenu(ActionType.Quest, other)];
        await g.pass(); await g.pass();
        return [...now, quests(other)];
    }, [false, false, true]],
    ['Fan the Flames: ready, can challenge and not quest', async () => {
        const mine = g.board(PLAIN, g.me, { exerted: true }), target = g.board(SMALL, g.opp, { exerted: true });
        await g.play('Fan the Flames', mine);
        return [mine.ready, quests(mine), challenges(mine, target)];
    }, [true, false, true]],
    ["Frying Pan: can't challenge during their next turn, only that one", async () => {
        const mine = g.board(PLAIN, g.me, { exerted: true }), theirs = g.board(PLAIN, g.opp);
        await g.use(g.board('Frying Pan'), theirs);
        await g.pass(); const first = challenges(theirs, mine);
        await g.pass(); await g.pass(); mine.ready = false;
        return [first, challenges(theirs, mine)];
    }, [false, true]],

    // "can't ready"
    ...['Arcane Quake', 'Eeyore - In the Way'].map(name =>
        [`${name}: not at the start of their next turn`, async () => {
            const theirs = g.board(PLAIN, g.opp, { exerted: true });
            g.prefer.add(theirs.instanceId); g.prefer.add('yes');
            await g.play(name);
            await g.pass(); const first = theirs.ready;
            await g.pass(); await g.pass();
            return [first, theirs.ready];
        }, [false, true]] as [string, () => Promise<unknown>, unknown]),
    ["Anna - Ice Breaker: not at the start of their next turn, and then again", async () => {
        const theirs = g.board(PLAIN, g.opp, { exerted: true });
        await g.play('Anna - Ice Breaker', theirs);
        await g.pass(); const first = theirs.ready;
        await g.pass(); await g.pass();
        return [first, theirs.ready];
    }, [false, true]],
    ["King of Hearts - Monarch of Wonderland: an effect still readies them", async () => {
        const mine = g.board(PLAIN, g.me, { exerted: true });
        await g.use(g.board('King of Hearts - Monarch of Wonderland'), mine);
        await g.pass(); await g.pass();
        const start = mine.ready;
        g.prefer.add(mine.instanceId);
        await g.play('Celia Mae - Friendly Receptionist');
        return [start, mine.ready];
    }, [false, true]],
    ['Whirlpool: all opposing characters', async () => {
        const theirs = [g.board(PLAIN, g.opp), g.board(VANILLA, g.opp)];
        await g.play('Whirlpool');
        await g.pass();
        return theirs.map(c => c.ready);
    }, [false, false]],
    ...['Lexington - Small in Stature', 'Broadway - Sturdy and Strong', 'Demona - Betrayer of the Clan'].map(name =>
        [`${name} can't ready with 3 cards in hand, not even by an effect`, async () => {
            const gargoyle = g.board(name, g.me, { exerted: true });
            for (let i = 0; i < 4; i++) g.hand(PLAIN);
            g.prefer.add(gargoyle.instanceId);
            await g.play('Celia Mae - Friendly Receptionist');
            const byEffect = gargoyle.ready;
            await g.pass(); await g.pass();
            return [byEffect, gargoyle.ready];
        }, [false, false]] as [string, () => Promise<unknown>, unknown]),

    ['Pluto - Steel Champion: 2 lore for your other Steel characters, not for himself', async () => {
        const pluto = g.board('Pluto - Steel Champion');
        await banishes(g.board(VANILLA));
        const other = g.me.lore;
        await banishes(g.board('Captain Hook - Forceful Duelist'));
        const own = g.me.lore - other;
        await banishes(pluto);
        return [other, own, g.me.lore - other - own];
    }, [0, 2, 0]],

    // "pay N ⬡ to": paid once, and only with the ink for it
    ...([
        ['Scroop - Odious Mutineer', 3], ['Mother Gothel - Conceited Manipulator', 3],
    ] as [string, number][]).flatMap(([name, price]) => [true, false].map(enough =>
        [`${name}, with ${enough ? 'enough' : 'too little'} ink`, async () => {
            const target = g.board(PLAIN, g.opp, { damage: 1 });
            g.prefer.add(target.instanceId); g.prefer.add('yes');
            const cost = g.h.getCard(name)!.cost;
            g.me.inkwell.forEach((c: any, i: number) => { c.ready = i < cost + price - (enough ? 0 : 1); });
            await g.play(name);
            return [target.zone !== ZoneType.Play, g.me.inkwell.filter((c: any) => c.ready).length];
        }, enough ? [true, 0] : [false, price - 1]] as [string, () => Promise<unknown>, unknown])),
    ['Raya - Infiltration Expert', async () => {
        const raya = g.board('Raya - Infiltration Expert'), other = g.board(PLAIN, g.me, { exerted: true });
        g.prefer.add(other.instanceId);
        const ink = g.me.inkwell.filter((c: any) => c.ready).length;
        await g.quest(raya);
        return [other.ready, raya.ready, ink - g.me.inkwell.filter((c: any) => c.ready).length];
    }, [true, false, 2]],
    ["Ursula's Shell Necklace", async () => {
        g.board("Ursula's Shell Necklace");
        const hand = g.me.hand.length, ink = g.me.inkwell.filter((c: any) => c.ready).length;
        await g.play('Hakuna Matata');
        await g.play('Dragon Fire', g.board(SMALL, g.opp));
        return [g.me.hand.length - hand, ink - g.me.inkwell.filter((c: any) => c.ready).length
            - g.h.getCard('Hakuna Matata')!.cost - g.h.getCard('Dragon Fire')!.cost];
    }, [1, 1]],
    ["Webby's Diary", async () => {
        g.board("Webby's Diary");
        const genie = g.board('Genie - Magical Researcher'), hand = g.me.hand.length;
        const ink = g.me.inkwell.filter((c: any) => c.ready).length;
        await g.use(genie);
        return [g.me.hand.length - hand, ink - g.me.inkwell.filter((c: any) => c.ready).length];
    }, [1, 2]],
    ['The Underworld - River Styx', async () => {
        const there = await atLocation('The Underworld - River Styx');
        const dead = g.add(g.me, VANILLA, ZoneType.Discard);
        const ink = g.me.inkwell.filter((c: any) => c.ready).length;
        await g.quest(there);
        return [dead.zone, ink - g.me.inkwell.filter((c: any) => c.ready).length];
    }, ['Hand', 3]],
];
it.each(unchecked)('%s', async (_, play, expected) => { expect(await play()).toEqual(expected); });

describe('the bot, for "any number"', () => {
    beforeEach(() => {
        const bot = new HeuristicBot(tm());
        tm().registerChoiceHandler(g.me.id, (request: any) => { g.asked.push(request); return bot.respondToChoiceRequest(request); });
    });
    const top = (...names: string[]) => names.map(name => g.add(g.me, name, ZoneType.Deck));

    it.each([
        ['Jim Hawkins - Honorable Pirate', 'Captain Hook - Forceful Duelist', 'play'],
        ['The Queen - Crown of the Council', 'The Queen - Regal Monarch', 'play'],
        ['Lucky - Runt of the Litter', 'Patch - Playful Pup', 'quest'],
    ])('%s: takes every card', async (name, wanted, how) => {
        const cards = top(wanted, wanted);
        if (how === 'play') await g.play(name); else await g.quest(g.board(name));
        expect(cards.map(c => c.zone)).toEqual(['Hand', 'Hand']);
    });

    it('Ever as Before: heals each of its own damaged characters, and nobody else', async () => {
        const mine = [1, 2].map(damage => g.board(VANILLA, g.me, { damage })), theirs = g.board(VANILLA, g.opp, { damage: 2 });
        await g.play('Ever as Before');
        expect([...mine, theirs].map(c => c.damage)).toEqual([0, 0, 2]);
    });
});

/** Does this put the top card of the deck on the bottom, for a player who wants that? */
const toBottom = async (act: () => Promise<unknown>) => {
    const top = g.add(g.me, VANILLA, ZoneType.Deck);
    g.answer = c => (c.options ?? []).map((o: any) => o.id).filter((id: string) => /^yes$|bottom/i.test(id));
    await act();
    return g.me.deck.indexOf(top) === 0;
};
it.each([['Aurelian Gyrosensor'], ['Daisy Duck - Sapphire Champion']])('%s: the top card may go to the bottom', async name => {
    g.board(name);
    const quester = g.board('Aurora - Dreaming Guardian'); // Sapphire
    expect(await toBottom(() => g.quest(quester))).toBe(true);
});

describe('a character with two names is named each of them', () => {
    const DARKWING = "Darkwing Duck & Launchpad - St. Canard's Finest";

    it.each<[string, string, () => Promise<unknown>, unknown]>([
        ['gains a keyword', DARKWING, async () => {
            const both = g.board(DARKWING); g.board('Honker Muddlefoot - Timid Genius'); tm().recalculateEffects();
            return tm().abilitySystem.getModifiedKeywords(both, g.me);
        }, ['Shift', 'Ward', 'Resist +1']],
        ['gets ¤', 'Flotsam & Jetsam - Entangling Eels', async () => {
            const both = g.board('Flotsam & Jetsam - Entangling Eels'); g.board('Flotsam - Riffraff'); tm().recalculateEffects();
            return both.strength - both.baseStrength;
        }, 3],
        ['counts for "while you have"', 'Peter Pan & Tinker Bell - Fast Friends', async () => {
            g.board('Peter Pan & Tinker Bell - Fast Friends'); const peter = g.board('Peter Pan - Never Land Hero'); tm().recalculateEffects();
            return peter.strength - peter.baseStrength;
        }, 2],
        ['lowers a cost', DARKWING, async () => { g.board(DARKWING); return g.cost(g.add(g.me, 'Blue Smoke', ZoneType.Hand)); }, 0],
        ['lets a partner enter ready', "Chip 'n' Dale - Recovery Rangers", async () => {
            g.board("Chip 'n' Dale - Recovery Rangers"); return (await g.play('Dale - Friend in Need')).ready;
        }, true],
        ['is "a character named …" that is played', 'Maleficent & Diablo - Evil Incarnate', async () => {
            g.board('Diablo - Faithful Pet');
            return toBottom(() => g.play('Maleficent & Diablo - Evil Incarnate'));
        }, true],
        ['was banished this turn', 'Woody & Buzz Lightyear - Best Buddies', async () => {
            const arm = g.add(g.me, "Buzz's Arm", ZoneType.Hand), before = g.cost(arm), both = g.board('Woody & Buzz Lightyear - Best Buddies');
            await tm().banishCard(g.me, both);
            return [before, g.cost(arm)];
        }, [2, 0]],
    ])('%s (%s)', async (_, __, play, expected) => { expect(await play()).toEqual(expected); });
});

const rules: [string, () => Promise<unknown>, unknown][] = [
    ['Vision Slab: damage counters can\'t be removed', async () => {
        g.board('Vision Slab');
        const hurt = g.board(PLAIN, g.me, { damage: 2 });
        accept(hurt);
        await g.play('Healing Glow', hurt);
        return hurt.damage;
    }, 2],
    ['Koda: no lore is lost during an opponent\'s turn', async () => {
        g.board('Koda - Talkative Cub', g.opp); g.opp.lore = 5;
        await g.play('Aladdin - Street Rat');
        return g.opp.lore;
    }, 5],
    ['without Koda it is lost', async () => { g.opp.lore = 5; await g.play('Aladdin - Street Rat'); return g.opp.lore; }, 4],
    ['Gantu: actions and items cost each player 2 more, characters do not', async () => {
        const cards = ['Healing Glow', ITEM, PLAIN].map(name => g.add(g.me, name, ZoneType.Hand));
        const theirs = g.add(g.opp, ITEM, ZoneType.Hand);
        const costs = () => [...cards.map(c => g.cost(c)), g.cost(theirs, g.opp)];
        const before = costs(); g.board('Gantu - Experienced Enforcer', g.opp); tm().recalculateEffects();
        return costs().map((cost, i) => cost - before[i]);
    }, [2, 2, 0, 2]],
    ['Figaro: opposing items enter exerted', async () => {
        g.board('Figaro - Tuxedo Cat', g.opp);
        return [(await g.play(ITEM)).ready, (await g.play(PLAIN)).ready];
    }, [false, true]],
    ['Figaro: not your own items', async () => { g.board('Figaro - Tuxedo Cat'); return (await g.play(ITEM)).ready; }, true],
    ['Jiminy, exerted: opposing characters with Rush enter exerted', async () => {
        g.board('Jiminy Cricket - Level-Headed and Wise', g.opp, { exerted: true });
        return [(await g.play('Peter Pan - Never Land Hero')).ready, (await g.play(PLAIN)).ready];
    }, [false, true]],
    ['Jiminy, ready: they enter ready', async () => {
        g.board('Jiminy Cricket - Level-Headed and Wise', g.opp);
        return (await g.play('Peter Pan - Never Land Hero')).ready;
    }, true],
    ['Arthur: no draw at the start of your turn', async () => {
        g.board('Arthur - Determined Squire');
        const hand = [g.me.hand.length, g.opp.hand.length];
        await g.pass(); await g.pass();
        return [g.me.hand.length - hand[0], g.opp.hand.length - hand[1]];
    }, [0, 1]],
];
it.each(rules)('%s', async (_, play, expected) => { expect(await play()).toEqual(expected); });
