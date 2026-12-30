import { describe, it, expect, beforeEach } from 'vitest';
import { ActionType, CardInstance, ZoneType } from '../../../engine/models';
import { Game, VANILLA as EVASIVE } from './turn-history-game';

/**
 * Roadmap 2.12: "Characters get/gain … while here". Every card is asked about a character that is not
 * here (nothing), that is here (the buff), and that has left again (nothing).
 */

const PLAIN = 'Magic Broom - Lively Sweeper'; // 2 ¤, 4 ⛉, 1 ◊, no abilities
const STRONG = 'Jumba Jookiba - Renegade Scientist'; // 4 ¤, 5 ⛉, no abilities
const ELSEWHERE = 'Forbidden Mountain - Maleficent\'s Castle'; // a location without abilities
const ROBOT = 'Omnidroid - V.8';
const INVENTOR = 'Yokai - Professor Callaghan';
const HUNNY = 'Piglet - Hunny Mage Apprentice';
const SUPPORT = 'Mulan - Free Spirit';
const URSULA = 'Ursula - Power Hungry';

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });

const abilities = () => g.h.turnManager.abilitySystem;
const recalculate = () => g.h.turnManager.recalculateEffects();
const banish = async (card: CardInstance) => {
    await (g.h.turnManager as any).banishCard(g.me, card);
    recalculate();
};

const STATS = ['strength', 'willpower', 'lore'] as const;
type Bonus = Partial<Record<typeof STATS[number], number>>;

/** Bonus over the printed stats. Combat reads the card's own fields, quests ask getModifiedStat: they must agree. */
function bonus(card: any): Bonus {
    const found: Bonus = {};
    for (const stat of STATS) {
        const printed = card[`base${stat[0].toUpperCase()}${stat.slice(1)}`] ?? 0;
        const change = (card[stat] ?? 0) - printed;
        expect(abilities().getModifiedStat(card, stat) - printed, `${card.name} ${stat}: the two ways to ask`).toBe(change);
        if (change) found[stat] = change;
    }
    return found;
}

const keywords = (card: any): string[] => {
    const asked = abilities().getModifiedKeywords(card, g.me);
    expect([...card.keywords].sort(), 'the two ways to ask').toEqual([...asked].sort());
    return asked;
};

describe('Stats while here', () => {
    // location, the buff, a character that gets it, one that doesn't even when here
    const CARDS: [location: string, buff: Bonus, who: string, notWho?: string][] = [
        ['Pride Lands - Pride Rock', { willpower: 2 }, PLAIN],
        ["The Sorcerer's Tower - Wondrous Workspace", { lore: 1 }, PLAIN],
        ['Hidden Cove - Tranquil Haven', { strength: 1, willpower: 1 }, PLAIN],
        ["Ursula's Lair - Eye of the Storm", { lore: 1 }, URSULA, PLAIN],
        ["Rapunzel's Tower - Secluded Prison", { willpower: 3 }, PLAIN],
        ['The Great Illuminary - Radiant Ballroom', { lore: 1, willpower: 2 }, SUPPORT, PLAIN],
        ['Skull Rock - Isolated Fortress', { strength: 1 }, PLAIN],
        ['Institute of Technology - Prestigious University', { willpower: 1 }, INVENTOR, PLAIN],
        ['Remote Inklands - Desert Ruins', { strength: 2 }, PLAIN],
        ["The Island of Nomanisan - Syndrome's Headquarters", { strength: 1, willpower: 1 }, ROBOT, PLAIN],
        ['Hundred Acre Wood - Hunny Campsite', { willpower: 1, lore: 1 }, HUNNY],
        ['Hundred Acre Wood - Hunny Campsite', { willpower: 1 }, PLAIN],
        ["Andy's Room - Home Base", { willpower: 2, lore: 1 }, PLAIN],
    ];

    it.each(CARDS)('%s: %o', async (name, buff, who) => {
        const location = g.board(name);
        const elsewhere = g.board(ELSEWHERE);
        const [card, bystander, opposing] = [g.board(who), g.board(who), g.board(who, g.opp)];
        expect(bonus(card)).toEqual({});

        await g.move(card, location);
        expect(bonus(card)).toEqual(buff);
        for (const other of [bystander, opposing, location]) expect(bonus(other), other.name).toEqual({});

        await g.move(card, elsewhere);
        expect(bonus(card)).toEqual({});
    });

    it.each(CARDS.filter(c => c[3]))('%s: only for the characters it names', async (name, _buff, _who, notWho) => {
        const location = g.board(name);
        const card = g.board(notWho!);
        await g.move(card, location);
        expect(bonus(card)).toEqual({});
    });

    it("Andy's Room: only while a single character is here", async () => {
        const location = g.board("Andy's Room - Home Base");
        const [first, second] = [g.board(PLAIN), g.board(PLAIN)];
        await g.move(first, location);
        expect(bonus(first)).toEqual({ willpower: 2, lore: 1 });
        await g.move(second, location);
        expect([bonus(first), bonus(second)]).toEqual([{}, {}]);
    });

    it('Radiant Ballroom counts Support granted by a card played later', async () => {
        const location = g.board('The Great Illuminary - Radiant Ballroom');
        const card = g.board(PLAIN);
        await g.move(card, location);
        expect(bonus(card)).toEqual({});
        await g.play('Ranger Plane'); // "Your characters gain Support."
        recalculate();
        expect(bonus(card)).toEqual({ willpower: 2, lore: 1 });
    });

    it('two of the same location each buff only their own', async () => {
        const [one, two] = [g.board('Skull Rock - Isolated Fortress'), g.board('Skull Rock - Isolated Fortress')];
        const card = g.board(PLAIN);
        await g.move(card, one);
        expect(bonus(card)).toEqual({ strength: 1 });
        await g.move(card, two);
        expect(bonus(card)).toEqual({ strength: 1 });
    });

    it('the buff counts in play: lore from a quest, willpower in a challenge', async () => {
        const tower = g.board("The Sorcerer's Tower - Wondrous Workspace");
        const [here, away] = [g.board(PLAIN), g.board(PLAIN)];
        await g.move(here, tower);
        await g.quest(away);
        expect(g.me.lore).toBe(1);
        await g.quest(here);
        expect(g.me.lore).toBe(3);

        // 4 ¤ of damage: 4 ⛉ is banished, 6 ⛉ is not.
        const rock = g.board('Pride Lands - Pride Rock');
        const [safe, doomed] = [g.board(PLAIN), g.board(PLAIN)];
        await g.move(safe, rock);
        for (const attacker of [safe, doomed]) await g.challenge(attacker, g.board(STRONG, g.opp, { exerted: true }));
        expect([safe.zone, doomed.zone]).toEqual([ZoneType.Play, ZoneType.Discard]);
    });
});

describe('Paradise Falls: "While you have a character here, this location gets +3 ◊"', () => {
    it('pays at the start of the turn only with a character here', async () => {
        const falls = g.board('Paradise Falls - Exotic Destination');
        const elsewhere = g.board(ELSEWHERE);
        const card = g.board(PLAIN);
        expect(bonus(falls)).toEqual({});
        const nextTurn = async () => { g.me.lore = 0; await g.pass(); await g.pass(); };
        await nextTurn();
        const before = g.me.lore;
        await g.move(card, falls);
        expect(bonus(falls)).toEqual({ lore: 3 });
        expect(bonus(card)).toEqual({});
        await nextTurn();
        expect(g.me.lore).toBe(before + 3);
        await g.move(card, elsewhere);
        expect(bonus(falls)).toEqual({});
    });
});

describe('Keywords while here', () => {
    const CARDS: [string, string[]][] = [
        ['Fang - River City', ['Evasive', 'Ward']],
        ["Jolly Roger - Hook's Ship", ['Rush']],
        ['RLS Legacy - Solar Galleon', ['Evasive']],
        ["Maui's Place of Exile - Hidden Island", ['Resist']],
        ['Castle Wyvern - Above the Clouds', ['Challenger', 'Resist']],
    ];

    it.each(CARDS)('%s: %o', async (name, granted) => {
        const location = g.board(name);
        const elsewhere = g.board(ELSEWHERE);
        const [card, bystander] = [g.board(PLAIN), g.board(PLAIN)];
        expect(keywords(card)).toEqual([]);
        await g.move(card, location);
        expect(keywords(card).sort()).toEqual(granted);
        expect(keywords(bystander)).toEqual([]);
        await g.move(card, elsewhere);
        expect(keywords(card)).toEqual([]);
    });

    it.each(['Fang - River City', 'RLS Legacy - Solar Galleon'])('%s: Evasive stops a challenge', async name => {
        const location = g.board(name);
        const [here, away] = [g.board(PLAIN), g.board(PLAIN)];
        await g.move(here, location);
        here.ready = away.ready = false;
        const attacker = g.board(PLAIN, g.opp);
        await g.pass();
        await expect(g.challenge(attacker, here)).rejects.toThrow('could not challenge');
        await g.challenge(attacker, away);
        expect(away.damage).toBe(2);
    });

    it("Fang: Ward stops an opponent's effect", async () => {
        const location = g.board('Fang - River City');
        const [here, away] = [g.board(PLAIN), g.board(PLAIN)];
        await g.move(here, location);
        await g.pass();
        await g.play('Smash', here).catch(() => {});
        expect(here.damage).toBe(0);
        away.damage = 0;
        await g.play('Smash', away);
        expect(away.damage).toBe(3);
    });

    it('Jolly Roger: Rush lets a character challenge the turn it is played', async () => {
        const location = g.board("Jolly Roger - Hook's Ship");
        const target = g.board(PLAIN, g.opp, { exerted: true });
        const card = await g.play(PLAIN);
        await expect(g.challenge(card, target)).rejects.toThrow('could not challenge');
        await g.move(card, location);
        await g.challenge(card, target);
        expect(target.damage).toBe(2);
    });

    it.each([
        ["Maui's Place of Exile - Hidden Island", 2, 1],
        ['Castle Wyvern - Above the Clouds', 3, 1],
    ])('%s: a 2 ¤ character here deals %i and takes %i from a 2 ¤ one', async (name, dealt, taken) => {
        const location = g.board(name);
        const [here, away] = [g.board(PLAIN), g.board(PLAIN)];
        await g.move(here, location);
        for (const [attacker, deals, takes] of [[away, 2, 2], [here, dealt, taken]] as [CardInstance, number, number][]) {
            const target = g.board(PLAIN, g.opp, { exerted: true });
            await g.challenge(attacker, target);
            expect([target.damage, attacker.damage]).toEqual([deals, takes]);
        }
    });
});

describe('Leaving', () => {
    it('a character that left play and came back is not here any more', async () => {
        const location = g.board('Pride Lands - Pride Rock');
        const card = g.board(PLAIN);
        await g.move(card, location);
        g.me.moveCard(card, ZoneType.Hand);
        await g.h.turnManager.resolveAction({ type: ActionType.PlayCard, playerId: g.me.id, cardId: card.instanceId } as any);
        expect(card.zone).toBe(ZoneType.Play);
        expect(bonus(card)).toEqual({});
        await g.move(card, location);
        expect(bonus(card)).toEqual({ willpower: 2 });
    });

    it('when the location is banished its characters are at no location', async () => {
        const location = g.board('Skull Rock - Isolated Fortress');
        const shenzi = g.board('Shenzi - Hyena Pack Leader'); // "While this character is at a location, she gets +3 ¤."
        expect(bonus(shenzi)).toEqual({});
        await g.move(shenzi, location);
        expect(bonus(shenzi)).toEqual({ strength: 4 });
        await banish(location);
        expect(bonus(shenzi)).toEqual({});
    });
});

describe('Combat stats and keywords go to the characters the card names', () => {
    it("a keyword a character gives itself stays its own: Pascal - Rapunzel's Companion", async () => {
        const pascal = g.board("Pascal - Rapunzel's Companion"); // Evasive with another character in play
        expect(keywords(pascal)).toEqual([]);
        const other = g.board(PLAIN);
        expect(keywords(pascal)).toEqual(['Evasive']);
        expect(keywords(other)).toEqual([]);
    });

    it('"your other Seven Dwarfs characters" leaves out Grumpy - Bad-Tempered himself', async () => {
        const happy = g.board('Happy - Joyful Adventurer');
        expect(bonus(happy)).toEqual({});
        const grumpy = g.board('Grumpy - Bad-Tempered');
        expect(bonus(happy)).toEqual({ strength: 1 });
        expect(bonus(grumpy)).toEqual({});
    });

    it('"opposing characters with Evasive gain Reckless" is not about your own: Captain Hook', async () => {
        const hook = g.board('Captain Hook - Ruthless Pirate', g.me, { exerted: true });
        const mine = g.board(EVASIVE);
        const theirs = g.board(EVASIVE, g.opp);
        expect(keywords(mine)).toEqual(['Evasive']);
        expect(abilities().getModifiedKeywords(theirs, g.opp)).toContain('Reckless');
        hook.ready = true;
        expect(abilities().getModifiedKeywords(theirs, g.opp)).not.toContain('Reckless');
    });
});

it('a character shifted onto one at a location is at that location', async () => {
    const tower = g.board("Rapunzel's Tower - Secluded Prison");
    const elsa = g.board('Elsa - Snow Queen');
    await g.move(elsa, tower);
    const shifted = await g.play('Elsa - Spirit of Winter', undefined, { shiftOnto: elsa });
    expect(shifted.locationId).toBe(tower.instanceId);
    expect(bonus(shifted)).toEqual({ willpower: 3 });
});
