import { describe, expect, it } from 'vitest';
import { ActionType, CardInstance } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';

/**
 * Triggers that used to be read as a continuous ability or as "when a card is played". Each row plays
 * one thing with the card on the board and says how often the trigger must answer it. `me` always has
 * the turn, so a card on `opp`'s board shows what happens on the wrong player's turn.
 */
const BANISH = 'Dragon Fire';
const EXERT = 'Freeze'; // exert chosen opposing character
const BREAK = 'Break'; // banish chosen item
const HEAL = 'Healing Glow'; // remove up to 2 damage from chosen character
const BIG = 'Li Shang - Valiant Leader'; // Floodborn, 9 ¤ 5 ⛉
const PLAIN = 'Mickey Mouse - True Friend'; // Hero, cost 3, 3 ¤ 3 ⛉
const SMALL = 'Lilo - Making a Wish'; // cost 1, 1 ¤ 1 ⛉
const ALLY = 'Pumbaa - Friendly Warthog'; // 3 ¤ 5 ⛉
const TOY = 'Buzz Lightyear - Space Ranger';
const VILLAIN = 'Duke of Weselton - Opportunistic Official';
const RACER = 'Vanellope von Schweetz - Sugar Rush Champ';
const ILLUSION = 'Basil - Shadow Sleuth';
const ITEM = 'Dinglehopper';
const LOCATION = 'Agrabah - Marketplace';
const SONG = 'Reflection'; // rearranges the top of the deck; cost 1

async function ink(g: Game) {
    g.active.inkedThisTurn = false; // a second card in the same turn, as Belle allows
    const card = g.hand(PLAIN, g.active);
    expect(await g.h.turnManager.resolveAction({ playerId: g.active.id, type: ActionType.InkCard, cardId: card.instanceId } as any)).toBeTruthy();
    await new Promise(resolve => setTimeout(resolve, 0));
}

async function start(card: string, owner: 'me' | 'opp' = 'me') {
    const g = await Game.start();
    const source = g.board(card, g[owner]);
    return { g, source, mine: g[owner], theirs: owner === 'me' ? g.opp : g.me };
}

describe('"During your turn, whenever … is banished"', () => {
    const lore = (p: any) => p.lore;
    const inkwell = (p: any) => p.inkwell.length;
    it.each([
        { card: 'Sid Phillips - Toy Surgeon', right: [TOY, 'me'], also: [TOY, 'opp'], wrong: [PLAIN, 'opp'], read: lore, gain: 2 },
        { card: 'Cruella De Vil - Style Icon', right: [SMALL, 'opp'], also: [SMALL, 'me'], wrong: [PLAIN, 'opp'], read: inkwell, gain: 1 },
    ] as const)('$card', async ({ card, right, also, wrong, read, gain }) => {
        const run = async (owner: 'me' | 'opp', [name, side]: readonly [string, 'me' | 'opp']) => {
            const { g, mine } = await start(card, owner);
            const target = g.board(name, g[side]);
            const before = read(mine);
            await g.play(BANISH, target);
            return read(mine) - before;
        };
        expect(await run('me', right)).toBe(gain);
        expect(await run('me', also)).toBe(gain);
        expect(await run('me', wrong), 'the wrong card').toBe(0);
        expect(await run('opp', right), 'an opponent\'s turn').toBe(0);
    });

    it('Cruella De Vil - Style Icon does it once a turn, and again on the next', async () => {
        const { g } = await start('Cruella De Vil - Style Icon');
        const before = g.me.inkwell.length;
        for (let i = 0; i < 2; i++) await g.play(BANISH, g.board(SMALL, g.opp));
        expect(g.me.inkwell.length - before).toBe(1);
        await g.pass();
        await g.pass();
        const later = g.me.inkwell.length;
        await g.play(BANISH, g.board(SMALL, g.opp));
        expect(g.me.inkwell.length - later).toBe(1);
    });

    it('Archimedes and Darkwing Duck answer an item, not a character', async () => {
        for (const [owner, name, fires] of [['me', ITEM, true], ['me', PLAIN, false], ['opp', ITEM, false]] as const) {
            const { g, source: archimedes, mine } = await start('Archimedes - Resourceful Owl', owner);
            const warrior = g.board('Darkwing Duck - Darkwarrior', mine);
            const deck = mine.deck.length;
            await g.play(name === ITEM ? BREAK : BANISH, g.board(name, g.opp));
            expect(deck - mine.deck.length, `${archimedes.name} ${owner} ${name}`).toBe(fires ? 1 : 0);
            await g.h.turnManager.recalculateEffects();
            await g.play('Fire the Cannons!', warrior);
            expect(warrior.damage, `Resist ${owner} ${name}`).toBe(fires ? 1 : 2);
        }
    });

    it('an item banished to pay its own cost has been banished, once', async () => {
        for (const owner of ['me', 'opp'] as const) {
            const { g, mine } = await start('Archimedes - Resourceful Owl', owner);
            const trap = g.board('Ratigan\'s Marvelous Trap');
            const deck = mine.deck.length;
            g.opp.lore = 5;
            await g.use(trap);
            expect(g.me.discard).toContain(trap);
            expect(g.opp.lore).toBe(3);
            expect(deck - mine.deck.length, owner).toBe(owner === 'me' ? 1 : 0);
        }
    });

    it('Darkwing Duck - Cool Under Pressure pays 1 to deal 2', async () => {
        for (const [owner, name, dealt] of [['me', ITEM, 2], ['me', SMALL, 0], ['opp', ITEM, 0]] as const) {
            const { g } = await start('Darkwing Duck - Cool Under Pressure', owner);
            const victim = g.board(ALLY, g.opp);
            const target = g.board(name, g.opp);
            g.prefer.add(victim.instanceId);
            await g.play(name === ITEM ? BREAK : BANISH, target);
            expect(victim.damage, `${owner} ${name}`).toBe(dealt);
        }
    });

    it('Jingle Joe gives Evasive for another Toy of yours', async () => {
        for (const [name, side, fires] of [[TOY, 'me', true], [TOY, 'opp', false], [PLAIN, 'me', false]] as const) {
            const { g } = await start('Jingle Joe - Sid\'s Toy');
            const friend = g.board(ALLY);
            const target = g.board(name, g[side]);
            g.prefer.add(friend.instanceId);
            await g.play(BANISH, target);
            await g.pass();
            expect((friend.keywords ?? []).includes('Evasive'), `${side} ${name}`).toBe(fires);
            await g.pass();
            expect((friend.keywords ?? []).includes('Evasive'), 'until your next turn').toBe(false);
        }
    });

    it('Darkwing Tower readies a character here for an opposing Villain', async () => {
        for (const [name, side, fires] of [[VILLAIN, 'opp', true], [VILLAIN, 'me', false], [PLAIN, 'opp', false]] as const) {
            const { g, source: tower } = await start('Darkwing Tower - Icy Headquarters');
            const here = g.board(ALLY, g.me, { exerted: true });
            const elsewhere = g.board(PLAIN, g.me, { exerted: true });
            here.locationId = tower.instanceId;
            await g.play(BANISH, g.board(name, g[side]));
            expect(here.ready, `${side} ${name}`).toBe(fires);
            expect(elsewhere.ready).toBe(false);
            if (fires) await expect(g.quest(here)).rejects.toThrow();
        }
    });

    it('King Candy and Leviathan\'s Lair make each opponent banish a character', async () => {
        for (const [card, name, fires] of [
            ['King Candy - Royal Racer', RACER, true], ['King Candy - Royal Racer', PLAIN, false], ['King Candy - Royal Racer', 'itself', false],
        ] as const) {
            const { g, source } = await start(card);
            g.board(ALLY, g.opp);
            g.board(ALLY, g.opp);
            await g.play(BANISH, name === 'itself' ? source : g.board(name));
            expect(g.opp.play.length, `${card} ${name}`).toBe(fires ? 1 : 2);
        }
        for (const [name, fires] of [['itself', true], ['another', false]] as const) {
            const { g, source } = await start('Leviathan\'s Lair - Dangerous Ground', 'opp');
            const other = g.board(LOCATION, g.opp);
            const attacker = g.board(BIG);
            g.board(ALLY);
            const target = name === 'itself' ? source : other;
            await g.challenge(attacker, target);
            expect(g.opp.discard).toContain(target);
            expect(g.me.play.length, name).toBe(fires ? 1 : 2);
        }
    });
});

describe('challenges', () => {
    it('Donald Duck - Buccaneer gives the others lore when he banishes in a challenge on your turn', async () => {
        for (const [attacker, fires] of [['Donald', true], ['other', false]] as const) {
            const { g, source: donald } = await start('Donald Duck - Buccaneer');
            const friend = g.board(ALLY);
            const fighter = attacker === 'Donald' ? donald : g.board(BIG);
            await g.challenge(fighter, g.board(PLAIN, g.opp, { exerted: true }));
            await g.quest(friend);
            expect(g.me.lore, attacker).toBe(fires ? 2 : 1);
        }
    });

    it('Cruella De Vil returns a character only when she was the one challenged', async () => {
        const run = async (how: 'challenged' | 'challenges' | 'effect' | 'other') => {
            const g = await Game.start();
            const mine = how === 'challenges';
            const cruella = g.board('Cruella De Vil - Miserable As Usual', mine ? g.me : g.opp, { exerted: !mine });
            const bystander = g.board(ALLY);
            const big = g.board(BIG, mine ? g.opp : g.me, { exerted: mine });
            const other = g.board(PLAIN, g.opp, { exerted: true });
            g.prefer.add(bystander.instanceId);
            if (how === 'effect') await g.play(BANISH, cruella);
            else if (how === 'other') await g.challenge(big, other);
            else await g.challenge(mine ? cruella : big, mine ? big : cruella);
            return g.me.hand.includes(bystander);
        };
        expect(await run('challenged')).toBe(true);
        expect(await run('challenges')).toBe(false);
        expect(await run('effect')).toBe(false);
        expect(await run('other')).toBe(false);
    });

    it('Raya - Fierce Protector counts the other damaged characters', async () => {
        const { g, source: raya } = await start('Raya - Fierce Protector');
        g.board(ALLY, g.me, { damage: 1 });
        g.board(ALLY, g.me, { damage: 1 });
        g.board(ALLY);
        g.board(ALLY, g.opp, { damage: 1 });
        await g.challenge(g.board(ALLY), g.board(ALLY, g.opp, { exerted: true }));
        const before = g.me.lore;
        expect(before, 'somebody else challenged').toBe(0);
        await g.challenge(raya, g.board(ALLY, g.opp, { exerted: true }));
        expect(g.me.lore).toBe(3); // the two, and the one that challenged
    });
});

describe('moving to a location', () => {
    it.each([
        ['HeiHei - Accidental Explorer', 0, -1],
        ['Taffyta Muttonfudge - Sour Speedster', 2, 0],
    ])('%s, once a turn and only itself', async (card, gained, lost) => {
        const { g, source } = await start(card);
        g.opp.lore = 5;
        const other = g.board(PLAIN);
        const [a, b] = [g.board(LOCATION), g.board(LOCATION)];
        await g.move(other, a);
        expect([g.me.lore, g.opp.lore]).toEqual([0, 5]);
        await g.move(source, a);
        await g.move(source, b);
        expect([g.me.lore, g.opp.lore]).toEqual([gained, 5 + lost]);
    });

    it('Ring of Stones - Place of Legends', async () => {
        const { g, source } = await start('Ring of Stones - Place of Legends');
        const elsewhere = g.board(LOCATION);
        await g.move(g.board(PLAIN), elsewhere);
        expect(g.me.lore).toBe(0);
        await g.move(g.board(PLAIN), source);
        await g.move(g.board(PLAIN), source);
        expect(g.me.lore).toBe(1);
    });

    it('The Bitterwood needs 5 ¤, and that does not use up the once', async () => {
        const { g, source } = await start('The Bitterwood - Underground Forest');
        const hand = () => g.me.hand.length;
        const before = hand();
        await g.move(g.board(PLAIN), source);
        expect(hand()).toBe(before);
        await g.move(g.board(BIG), source);
        await g.move(g.board(BIG), source);
        expect(hand()).toBe(before + 1);
    });

    it('Zootopia - Police Headquarters', async () => {
        const { g, source } = await start('Zootopia - Police Headquarters');
        const deck = g.me.deck.length;
        await g.move(g.board(PLAIN), g.board(LOCATION));
        expect(deck - g.me.deck.length).toBe(0);
        await g.move(g.board(PLAIN), source);
        await g.move(g.board(PLAIN), source);
        expect(deck - g.me.deck.length).toBe(1);
    });
});

describe('exerting, entering play and drawing', () => {
    it('Grimorum Arcanorum counts only opposing characters, on your turn', async () => {
        const { g } = await start('Grimorum Arcanorum');
        const quester = g.board(PLAIN);
        await g.quest(quester);
        expect(g.me.lore, 'only the quest itself').toBe(quester.lore);

        const other = await start('Grimorum Arcanorum', 'opp');
        await other.g.quest(other.g.board(PLAIN));
        expect(other.g.opp.lore, 'an opposing character, but not on its turn').toBe(0);
    });

    it('Grimorum Arcanorum gains 1 lore when an effect exerts an opposing character that was ready', async () => {
        for (const [exerted, gained] of [[false, 1], [true, 0]] as const) {
            const { g } = await start('Grimorum Arcanorum');
            const target = g.board(PLAIN, g.opp, { exerted });
            g.me.lore = 0;
            await g.play(EXERT, target);
            expect(target.ready).toBe(false);
            expect(g.me.lore).toBe(gained);
        }
    });

    it('Maleficent & Diablo draw when they exert to quest, challenge or sing', async () => {
        for (const how of ['quest', 'challenge', 'sing', 'other'] as const) {
            const { g, source } = await start('Maleficent & Diablo - Evil Incarnate');
            const deck = g.me.deck.length;
            if (how === 'quest') await g.quest(source);
            if (how === 'challenge') await g.challenge(source, g.board(SMALL, g.opp, { exerted: true }));
            if (how === 'sing') await g.play(SONG, undefined, { singer: source });
            if (how === 'other') await g.quest(g.board(PLAIN));
            expect(deck - g.me.deck.length, how).toBe(how === 'other' ? 0 : 1);
        }
    });

    it('a character that exerts for its own ability has exerted', async () => {
        const { g } = await start('Hamm - Piggy Bank');
        const seen: string[] = [];
        const system = g.h.turnManager.abilitySystem;
        const emit = system.emitEvent.bind(system);
        system.emitEvent = (event: any, ctx: any) => { if (event === 'card_exerted') seen.push(ctx.card.name); return emit(event, ctx); };
        await g.use(g.me.play[0]);
        expect(seen).toEqual(['Hamm']);
    });

    it('Merida - Wisp Conjurer answers another character that enters play exerted', async () => {
        for (const [name, drawn] of [['Sleepy - Nodding Off', 1], [PLAIN, 0]] as const) {
            const { g } = await start('Merida - Wisp Conjurer');
            const deck = g.me.deck.length;
            await g.play(name);
            expect(deck - g.me.deck.length, name).toBe(drawn);
        }
        const theirs = await start('Merida - Wisp Conjurer', 'opp');
        const deck = theirs.g.opp.deck.length;
        await theirs.g.play('Sleepy - Nodding Off');
        expect(theirs.g.opp.deck.length).toBe(deck);
    });

    it('Jafar - Striking Illusionist gains 1 lore for each card, while exerted', async () => {
        for (const [exerted, lore] of [[true, 2], [false, 0]] as const) {
            const g = await Game.start();
            g.board('Jafar - Striking Illusionist', g.me, { exerted });
            await g.play('Friends on the Other Side');
            expect(g.me.lore, `exerted ${exerted}`).toBe(lore);
        }
        const g = await Game.start();
        g.board('Jafar - Striking Illusionist', g.opp, { exerted: true });
        await g.play('Friends on the Other Side');
        expect(g.opp.lore).toBe(0);
    });

    it('Kristoff - Icy Explorer draws when a card leaves your discard', async () => {
        const { g } = await start('Kristoff - Icy Explorer');
        const deck = () => g.me.deck.length;
        const before = deck();
        for (let i = 0; i < 2; i++) {
            const lost = g.board(PLAIN);
            await g.play(BANISH, lost);
            expect(before - deck(), 'a card entering it').toBe(i);
            await g.play('Part of Your World', lost);
            expect(g.me.hand).toContain(lost);
            expect(before - deck(), 'once a turn').toBe(1);
        }
    });
});

describe('a card put into your inkwell', () => {
    it.each([
        ['Owl - Pirate Lookout', 'opp', (c: CardInstance) => c.strength, -1],
        ['Ruby Coil', 'me', (c: CardInstance) => c.strength, 2],
        ['Scrooge McDuck - Miserly Ebenezer', 'opp', (c: CardInstance) => c.strength, -1],
        ['Peter Pan - Shadow Catcher', 'opp', (c: CardInstance) => (c.ready ? 0 : 1), 1],
    ] as const)('%s', async (card, side, read, change) => {
        for (const owner of ['me', 'opp'] as const) {
            const { g } = await start(card, owner);
            const target = g.board(ALLY, g[side]);
            g.prefer.add(target.instanceId);
            const before = read(target);
            await g.play('Friends on the Other Side');
            expect(read(target), 'playing a card is not inking one').toBe(before);
            await ink(g);
            expect(read(target) - before, owner).toBe(owner === 'me' ? change : 0);
        }
    });

    it('Owl\'s penalty lasts through the opponent\'s turn and ends at the start of yours', async () => {
        const { g } = await start('Owl - Pirate Lookout');
        const target = g.board(ALLY, g.opp);
        g.prefer.add(target.instanceId);
        const before = target.strength!;
        await ink(g);
        const seen = [];
        for (let turn = 0; turn < 2; turn++) {
            await g.pass();
            g.h.turnManager.recalculateEffects();
            seen.push(target.strength! - before);
        }
        expect(seen).toEqual([-1, 0]);
    });

    it('Kuzco - Temporary Whale returns one cheap card a turn, and its player draws', async () => {
        const { g } = await start('Kuzco - Temporary Whale');
        const [a, b] = [g.board(SMALL, g.opp), g.board(SMALL, g.opp)];
        const dear = g.board(PLAIN, g.opp);
        g.prefer.add(a.instanceId).add(b.instanceId).add(dear.instanceId);
        const deck = g.opp.deck.length;
        await ink(g);
        await ink(g);
        expect(g.opp.play.length).toBe(2);
        expect(g.opp.play).toContain(dear);
        expect(deck - g.opp.deck.length).toBe(1);
    });
});

describe('questing', () => {
    it('Madam Mim - Cheating Spellcaster exerts when she quests herself', async () => {
        const { g, source } = await start('Madam Mim - Cheating Spellcaster');
        const target = g.board(ALLY, g.opp);
        await g.play(SONG);
        await g.quest(g.board(PLAIN));
        expect(target.ready).toBe(true);
        await g.quest(source);
        expect(target.ready).toBe(false);
    });

    it('The Sultan - Royal Apparition answers Illusions only', async () => {
        for (const [name, fires] of [[ILLUSION, true], [PLAIN, false]] as const) {
            const { g } = await start('The Sultan - Royal Apparition');
            const target = g.board(ALLY, g.opp);
            await g.quest(g.board(name));
            expect(target.ready, name).toBe(!fires);
        }
    });

    it('Mickey Mouse - Expedition Leader answers your other characters, while exerted', async () => {
        for (const [exerted, who, fires] of [[true, 'other', true], [false, 'other', false], [false, 'himself', false]] as const) {
            const g = await Game.start();
            const mickey = g.board('Mickey Mouse - Expedition Leader', g.me, { exerted });
            const target = g.board(ALLY, g.opp);
            await g.quest(who === 'himself' ? mickey : g.board(PLAIN));
            expect(target.strength, `${exerted} ${who}`).toBe(fires ? 1 : 3);
        }
    });

    it('Russell - Senior Wilderness Explorer looks at the strength', async () => {
        for (const [name, bonus] of [[BIG, 1], [PLAIN, 0]] as const) {
            const { g } = await start('Russell - Senior Wilderness Explorer');
            const quester = g.board(name);
            await g.quest(quester);
            expect(g.me.lore - quester.lore!, name).toBe(bonus);
        }
    });

    it('Elsa - Ice Maker keeps the character exerted only with Anna', async () => {
        for (const anna of [true, false]) {
            const { g, source } = await start('Elsa - Ice Maker');
            if (anna) g.board('Anna - Heir to Arendelle');
            const target = g.board(ALLY, g.opp);
            g.prefer.add(target.instanceId);
            await g.quest(source);
            expect(target.ready).toBe(false);
            await g.pass();
            expect(target.ready, `Anna ${anna}`).toBe(!anna);
        }
    });
});

describe('removing damage', () => {
    it('Isabela Madrigal - Caring Cultivator gains 1 lore for each damage', async () => {
        for (const [side, damage, lore] of [['me', 2, 2], ['me', 1, 1], ['me', 5, 2], ['me', 0, 0], ['opp', 2, 0]] as const) {
            const { g } = await start('Isabela Madrigal - Caring Cultivator');
            await g.play(HEAL, g.board('The Vine - Towering Stalk', g[side], { damage }));
            expect(g.me.lore, `${side} ${damage}`).toBe(lore);
        }
        const { g } = await start('Isabela Madrigal - Caring Cultivator', 'opp');
        await g.play(HEAL, g.board(ALLY, g.opp, { damage: 2 }));
        expect(g.opp.lore, 'an opponent removed it').toBe(0);
    });

    it('Alma Madrigal - Keeper of the Flame and Pepa Madrigal - Calm Before the Storm', async () => {
        for (const [damage, fires] of [[2, true], [0, false]] as const) {
            const { g } = await start('Alma Madrigal - Keeper of the Flame');
            g.board('Pepa Madrigal - Calm Before the Storm');
            const target = g.board(ALLY, g.opp);
            const deck = g.me.deck.length;
            const hurt = [g.board(ALLY, g.me, { damage }), g.board(ALLY, g.me, { damage })];
            for (const c of hurt) await g.play(HEAL, c);
            expect(target.ready).toBe(!fires);
            expect(deck - g.me.deck.length, 'Pepa, once a turn').toBe(fires ? 1 : 0);
        }
    });

    it('Bruno Madrigal - Oasis Oracle takes a card once a turn', async () => {
        const { g } = await start('Bruno Madrigal - Oasis Oracle');
        const hand = g.me.hand.length;
        for (let i = 0; i < 2; i++) await g.play(HEAL, g.board(ALLY, g.me, { damage: 2 }));
        expect(g.me.hand.length - hand).toBe(1);
    });
});

describe('songs', () => {
    it('Pepa Madrigal - Sensitive Sister gains 1 lore when a song is sung, not when it is paid for', async () => {
        const { g } = await start('Pepa Madrigal - Sensitive Sister');
        await g.play(SONG);
        expect(g.me.lore).toBe(0);
        await g.play(SONG, undefined, { singer: g.board(PLAIN) });
        expect(g.me.lore).toBe(1);
    });

    it('one song with two singers is one trigger for Pepa, and Alma readies both once a turn', async () => {
        const { g } = await start('Pepa Madrigal - Sensitive Sister');
        g.board('Alma Madrigal - Accepting Grandmother');
        const sing = async () => {
            const singers = [g.board(BIG), g.board(BIG)];
            const song = g.hand('Second Star to the Right');
            expect(await g.h.turnManager.resolveAction({
                playerId: g.me.id, type: ActionType.PlayCard, cardId: song.instanceId, singerIds: singers.map(s => s.instanceId),
            } as any)).toBeTruthy();
            return singers.map(s => s.ready);
        };
        expect(await sing()).toEqual([true, true]);
        expect(g.me.lore).toBe(1);
        expect(await sing()).toEqual([false, false]);
        expect(g.me.lore).toBe(2);
    });
});

describe('readying', () => {
    it('Bolt - Superdog counts the other undamaged characters', async () => {
        const g = await Game.start();
        const bolt = g.board('Bolt - Superdog', g.me, { exerted: true });
        g.board(ALLY);
        g.board(ALLY);
        g.board(ALLY, g.me, { damage: 1 });
        g.board(ALLY, g.opp);
        await g.pass();
        expect(g.me.lore).toBe(0);
        await g.pass();
        expect(bolt.ready).toBe(true);
        expect(g.me.lore).toBe(2);
    });
});

describe('Fergus - Outpost Builder', () => {
    it('answers a location banished in a challenge while he is at one', async () => {
        for (const [at, how, dealt] of [[true, 'challenge', 4], [false, 'challenge', 0], [true, 'effect', 0], [true, 'character', 0]] as const) {
            const { g, source: fergus } = await start('Fergus - Outpost Builder');
            if (at) fergus.locationId = g.board(LOCATION).instanceId;
            const victim = g.board(ALLY, g.opp);
            g.prefer.add(victim.instanceId);
            const location = g.board(LOCATION, g.opp);
            if (how === 'challenge') await g.challenge(g.board(BIG), location);
            if (how === 'effect') await g.play('Rise of the Titans', location);
            if (how === 'character') await g.challenge(g.board(BIG), g.board(PLAIN, g.opp, { exerted: true }));
            if (how !== 'character') expect(g.opp.discard).toContain(location);
            expect(victim.damage, `${at} ${how}`).toBe(dealt);
        }
    });
});
