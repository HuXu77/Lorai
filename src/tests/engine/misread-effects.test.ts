import { beforeEach, describe, expect, it } from 'vitest';
import { CardInstance, ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Cards whose effect was parsed wrongly (roadmap 2.8 and 2.10). Each is played here and does what is printed on it. */

const BIG = 'Maui - Demigod'; // 8/8, cost 8
const PLAIN = 'Kashekim - Ancient Ruler'; // 4/3, cost 3
const SMALL = 'Lumiere - Nimble Candelabra'; // 1/1
const TOY = 'Woody - Waiting for a Friend'; // 2/2
const LAGOON = 'Never Land - Mermaid Lagoon'; // location, cost 1, 4 willpower
const ITEM = 'Lantern'; // cost 2
const SONG = 'Hakuna Matata';
const ACTION = 'Fire the Cannons!'; // 2 damage to chosen character
const HOST = 'Beast - Aggressive Lord'; // Boost 2

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 5; });

const discard = (name: string, player = g.me) => g.add(player, name, ZoneType.Discard);
const zones = (...cards: CardInstance[]) => cards.map(c => c.zone);
/** Pick exactly these (or option ids) wherever they are offered, and decline whatever offers none of them. */
const pick = (...cards: (CardInstance | string)[]) => {
    const ids = cards.map(c => typeof c === 'string' ? c : c.instanceId);
    g.answer = choice => (choice.options ?? []).map((o: any) => o.id).filter((id: string) => ids.includes(id));
};
/** Every card that was offered as a valid choice. */
const offered = () => g.asked.flatMap(c => (c.options ?? []).filter((o: any) => o.valid !== false).map((o: any) => o.id));
const under = (card: CardInstance): any[] => (card as any).meta?.cardsUnder ?? (card as any).cardsUnder ?? [];
const legal = (attacker: CardInstance, target: CardInstance) => g.challenge(attacker, target).then(() => true, () => false);

describe('chosen cards of several kinds', () => {
    it('Vixey - Expert Fisher can return an item or a location with cost 2 or less, not a dearer card', async () => {
        const [item, location, dear] = [g.board(ITEM, g.opp), g.board(LAGOON, g.opp), g.board(PLAIN, g.opp)];
        g.board(VANILLA); // Evasive
        pick(location);
        await g.play('Vixey - Expert Fisher');
        expect(zones(item, location, dear)).toEqual(['Play', 'Hand', 'Play']);
        expect(offered()).toContain(item.instanceId);
        expect(offered()).not.toContain(dear.instanceId);
    });

    it.each([['Dopey - Knight Apprentice', 'Dopey - Knight Apprentice'], ['Kakamora - Long-Range Specialist', 'Piglet - Pooh Pirate Captain']])(
        '%s can damage a location, if there is another one', async (name, other) => {
            const location = g.board(LAGOON, g.opp);
            pick(location);
            await g.play(name);
            expect(location.damage).toBe(0);
            g.board(other);
            await g.play(name);
            expect(location.damage).toBe(1);
        });

    it('Miracle Candle gains lore and heals a location', async () => {
        const candle = g.board('Miracle Candle');
        const location = g.board(LAGOON, g.me, { damage: 3 });
        for (let i = 0; i < 3; i++) g.board(PLAIN);
        g.prefer.add(location.instanceId);
        await g.use(candle);
        expect([g.me.lore, location.damage, candle.zone]).toEqual([2, 1, 'Discard']);
    });

    it('Maleficent - Formidable Queen returns an item for the one Maleficent in play', async () => {
        const [item, location, dear] = [g.board(ITEM, g.opp), g.board(LAGOON, g.opp), g.board(BIG, g.opp)];
        pick(item);
        await g.play('Maleficent - Formidable Queen');
        expect(zones(item, location, dear)).toEqual(['Hand', 'Play', 'Play']);
    });
});

describe('chosen opposing characters', () => {
    it('Magic Broom - Dancing Duster exerts one, which stays exerted through their next turn', async () => {
        const theirs = g.board(PLAIN, g.opp);
        g.board('Maleficent - Imperious Traveler'); // Sorcerer
        pick(theirs);
        await g.play('Magic Broom - Dancing Duster');
        expect(theirs.ready).toBe(false);
        await g.pass();
        expect(theirs.ready).toBe(false);
        await g.pass();
        await g.pass();
        expect(theirs.ready).toBe(true);
    });

    it('Maleficent - Imperious Traveler exerts one only after another character was played', async () => {
        const theirs = g.board(PLAIN, g.opp);
        const maleficent = g.board('Maleficent - Imperious Traveler');
        const second = g.board('Maleficent - Imperious Traveler');
        pick(theirs);
        await g.quest(maleficent);
        expect(theirs.ready).toBe(true);
        await g.play(PLAIN);
        await g.quest(second);
        expect(theirs.ready).toBe(false);
    });

    it('Elinor - Renowned Diplomat deals damage, gains lore and draws', async () => {
        const theirs = g.board(PLAIN, g.opp);
        g.board('Elinor - Renowned Diplomat', g.me, { exerted: true });
        for (let i = 0; i < 2; i++) g.board(PLAIN, g.me, { exerted: true });
        const hand = g.me.hand.length;
        pick(theirs);
        await g.pass();
        expect([theirs.damage, g.me.lore, g.me.hand.length]).toEqual([1, 1, hand + 1]);
    });

    it('Mr. Incredible - Taking Out the Trash may damage a Robot or a Villain, and may not', async () => {
        const [villain, hero] = [g.board('Sid Phillips - Toy Surgeon', g.opp), g.board(PLAIN, g.opp)];
        pick(villain, hero);
        await g.play('Mr. Incredible - Taking Out the Trash');
        expect([villain.damage, hero.damage]).toEqual([2, 0]);
        pick();
        await g.play('Mr. Incredible - Taking Out the Trash');
        expect(villain.damage).toBe(2);
    });
});

describe('"with N ¤ or less"', () => {
    it.each([['Brawl', 'Discard'], ['Red Alert', 'Discard']])('%s cannot choose a stronger character', async (name, zone) => {
        const [small, big] = [g.board(SMALL, g.opp), g.board(BIG, g.opp)];
        await g.play(name);
        expect(zones(small, big)).toEqual([zone, 'Play']);
        expect(offered()).not.toContain(big.instanceId);
    });

    it('Pete - Born to Cheat returns one weak character, and only with 5 ¤', async () => {
        const [small, second] = [g.board(SMALL, g.opp), g.board(SMALL, g.opp)];
        const big = g.board(BIG, g.opp);
        const [weak, pete] = [g.board('Pete - Born to Cheat'), g.board('Pete - Born to Cheat')];
        await g.quest(weak);
        expect(zones(small, second, big)).toEqual(['Play', 'Play', 'Play']);
        await g.h.turnManager.addActiveEffect({
            id: 'x', type: 'modification', modificationType: 'stats', modification: { strength: 3 }, targetCardIds: [pete.instanceId],
            duration: 'until_end_of_turn', sourceCardId: pete.instanceId, sourcePlayerId: g.me.id,
        } as any);
        expect(pete.strength).toBe(5);
        pick(small, big);
        await g.quest(pete);
        expect(zones(small, second, big)).toEqual(['Hand', 'Play', 'Play']);
    });

    it('The Muses - Proclaimers of Heroes react to a song, with a weak character', async () => {
        const [small, big] = [g.board(SMALL, g.opp), g.board(BIG, g.opp)];
        g.board('The Muses - Proclaimers of Heroes');
        await g.play(ACTION, big);
        expect(small.zone).toBe('Play');
        pick(small, big);
        await g.play(SONG);
        expect(zones(small, big)).toEqual(['Hand', 'Play']);
    });
});

describe('"X or Y"', () => {
    const hand = () => g.me.hand.length;

    it.each([['Mrs. Potts - Enchanted Teapot', SMALL], ['Mirage - Super Recruiter', 'Pocahontas - Peacekeeper']])(
        '%s draws only with one of them in play', async (name, partner) => {
            const before = hand();
            await g.play(name);
            expect(hand()).toBe(before);
            g.board(partner);
            await g.play(name);
            expect(hand()).toBe(before + 1);
        });

    it('Bullseye - Loyal Horse costs 1 less with a Woody', () => {
        const bullseye = g.hand('Bullseye - Loyal Horse');
        expect(g.cost(bullseye)).toBe(3);
        g.board(TOY);
        expect(g.cost(bullseye)).toBe(2);
    });

    it('Orville - Albatross Air has Evasive with a Miss Bianca, on your turn', async () => {
        const orville = g.board('Orville - Albatross Air');
        const evasive = () => g.h.turnManager.abilitySystem.hasKeyword(orville, 'evasive');
        expect(evasive()).toBe(false);
        g.board('Miss Bianca - Rescue Aid Society Agent');
        expect(evasive()).toBe(true);
        await g.pass();
        expect(evasive()).toBe(false);
    });
});

describe('free to play', () => {
    it('Club Door is free with Fat Cat', () => {
        const door = g.hand('Club Door');
        expect(g.cost(door)).toBe(3);
        g.board('Fat Cat - Criminal Businessman');
        expect(g.cost(door)).toBe(0);
    });

    it('Club Door protects your locations from cheap characters', async () => {
        g.board('Club Door', g.opp);
        const location = g.board(LAGOON, g.opp);
        expect(await legal(g.board(TOY), location)).toBe(false);
        expect(await legal(g.board(PLAIN), location)).toBe(true);
    });

    it('Lilo - Causing an Uproar is free after three actions', async () => {
        const lilo = g.hand('Lilo - Causing an Uproar');
        for (let i = 0; i < 2; i++) await g.play(SONG);
        expect(g.cost(lilo)).toBe(5);
        await g.play(SONG);
        expect(g.cost(lilo)).toBe(0);
    });

    it("LeFou - Opportunistic Flunky is free after an opposing character lost a challenge", async () => {
        const lefou = g.hand('LeFou - Opportunistic Flunky');
        const theirs = g.board(SMALL, g.opp, { exerted: true });
        expect(g.cost(lefou)).toBe(3);
        await g.challenge(g.board(BIG), theirs);
        expect(g.cost(lefou)).toBe(0);
    });

    it("Buzz's Arm is free after a Buzz Lightyear was banished, and makes the next action or item cheaper", async () => {
        const arm = g.hand("Buzz's Arm");
        const buzz = g.board('Buzz Lightyear - Space Ranger', g.me, { damage: 0 });
        expect(g.cost(arm)).toBe(2);
        await g.play('Dragon Fire', buzz);
        expect(g.cost(arm)).toBe(0);
        const [action, item, character] = [g.hand(ACTION), g.hand(ITEM), g.hand(PLAIN)];
        const costs = () => [action, item, character].map(card => g.cost(card));
        const before = costs();
        await g.use(g.board("Buzz's Arm"));
        expect(costs()).toEqual([before[0] - 1, before[1] - 1, before[2]]);
    });
});

describe('conditions that were dropped or half read', () => {
    it('Basil - Great Mouse Detective draws 2 when shifted, not otherwise', async () => {
        const before = g.me.hand.length;
        await g.play('Basil - Great Mouse Detective');
        expect(g.me.hand.length).toBe(before);
        await g.play('Basil - Great Mouse Detective', undefined, { shiftOnto: g.board('Basil - Of Baker Street') });
        expect(g.me.hand.length).toBe(before + 2);
    });

    it('John Smith - Snow Tracker gains lore only if exerted and nobody challenged', async () => {
        const john = g.board('John Smith - Snow Tracker', g.me, { exerted: true });
        await g.pass();
        expect(g.me.lore).toBe(1);
        await g.pass();
        john.ready = false;
        await g.challenge(g.board(BIG), g.board(SMALL, g.opp, { exerted: true }));
        await g.pass();
        expect(g.me.lore).toBe(1);
    });

    it('Pocahontas - Peacekeeper stops every character until your next turn, those played later too', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        await g.play('Pocahontas - Peacekeeper', undefined, { shiftOnto: g.board('Pocahontas - Following the Wind') });
        const target = g.board(SMALL, g.opp, { exerted: true });
        expect(await legal(mine, target)).toBe(false);
        await g.pass();
        mine.ready = false;
        expect(await legal(theirs, mine)).toBe(false);
        expect(await legal(g.board(BIG, g.opp), mine)).toBe(false);
        await g.pass();
        target.ready = false;
        expect(await legal(mine, target)).toBe(true);
    });

    it('Pocahontas - Peacekeeper does nothing when simply played', async () => {
        const target = g.board(SMALL, g.opp, { exerted: true });
        await g.play('Pocahontas - Peacekeeper');
        expect(await legal(g.board(PLAIN), target)).toBe(true);
    });

    it('Maximus - Relentless Stallion can challenge ready characters after a discard, with +2', async () => {
        const maximus = g.board('Maximus - Relentless Stallion');
        const target = g.board(BIG, g.opp);
        expect(await legal(maximus, target)).toBe(false);
        pick('yes', g.hand(ACTION));
        await g.quest(g.board('Rapunzel & Flynn Rider - Unlikely Pair')); // draw, then discard
        expect(await legal(maximus, target)).toBe(true);
        expect(target.damage).toBe(6);
        await g.pass();
        await g.pass();
        expect(await legal(maximus, g.board(PLAIN, g.opp))).toBe(false);
    });

    it('Powerline - Musical Superstar has Rush once a song was played', async () => {
        const powerline = await g.play('Powerline - Musical Superstar');
        const target = g.board(SMALL, g.opp, { exerted: true });
        expect(await legal(powerline, target)).toBe(false);
        await g.play(SONG);
        expect(await legal(powerline, target)).toBe(true);
    });

    it('Beast - Aggressive Lord takes a lore only with a card under him', async () => {
        const [beast, second] = [g.board(HOST), g.board(HOST)];
        await g.challenge(beast, g.board(BIG, g.opp, { exerted: true }));
        expect([g.me.lore, g.opp.lore]).toEqual([0, 5]);
        await g.use(second);
        await g.challenge(second, g.board(SMALL, g.opp, { exerted: true }));
        expect([g.me.lore, g.opp.lore]).toEqual([1, 4]);
    });

    it('Kashekim - Wise King inks the top card after two cards were discarded', async () => {
        g.board('Kashekim - Wise King');
        const ink = g.me.inkwell.length;
        pick('yes');
        await g.play(SONG);
        await g.pass();
        expect(g.me.inkwell.length).toBe(ink);
        await g.pass();
        await g.play(SONG);
        await g.play(SONG);
        await g.pass();
        expect(g.me.inkwell.length).toBe(ink + 1);
    });

    it('Queen of Hearts - Impatient Traveler gives Rush after another character was played', async () => {
        const queen = g.board('Queen of Hearts - Impatient Traveler');
        const target = g.board(SMALL, g.opp, { exerted: true });
        const fresh = await g.play(PLAIN);
        pick(fresh);
        await g.quest(queen);
        expect(await legal(fresh, target)).toBe(true);
    });

    it('Discarded Armor gives Resist only after a discard', async () => {
        const resist = (card: CardInstance) => g.h.turnManager.abilitySystem.getModifiedResist(card, g.me);
        const mine = g.board(PLAIN);
        const armor = g.board('Discarded Armor');
        await g.use(armor, mine).catch(() => {}); // refused
        expect(resist(mine)).toBe(0);
        const card = g.hand(PLAIN);
        pick('yes', card);
        await g.quest(g.board('Rapunzel & Flynn Rider - Unlikely Pair'));
        const second = g.board('Discarded Armor');
        pick(mine);
        await g.use(second, mine);
        expect(resist(mine)).toBe(1);
    });

    it('Noi - Orphaned Thief has Resist and Ward with an item', () => {
        const noi = g.board('Noi - Orphaned Thief');
        const { abilitySystem } = g.h.turnManager;
        const both = () => [abilitySystem.getModifiedResist(noi, g.me), abilitySystem.hasKeyword(noi, 'ward')];
        expect(both()).toEqual([0, false]);
        g.board(ITEM);
        expect(both()).toEqual([1, true]);
    });

    it('Grimorum Arcanorum gains lore on your turn when an opposing character is exerted', async () => {
        g.board('Grimorum Arcanorum');
        const theirs = g.board(PLAIN, g.opp);
        g.board('Maleficent - Imperious Traveler');
        pick(theirs);
        await g.play('Magic Broom - Dancing Duster');
        expect(g.me.lore).toBe(1);
        const other = g.board(PLAIN, g.opp);
        await g.pass();
        await g.quest(other);
        expect(g.me.lore).toBe(1);
    });
});

describe('locations', () => {
    it("Ursula's Lair returns a character banished in a challenge while here", async () => {
        const lair = g.board("Ursula's Lair - Eye of the Storm");
        const [here, away] = [g.board(SMALL), g.board(SMALL)];
        await g.move(here, lair);
        pick('yes');
        await g.challenge(here, g.board(BIG, g.opp, { exerted: true }));
        await g.challenge(away, g.board(BIG, g.opp, { exerted: true }));
        expect(zones(here, away)).toEqual(['Hand', 'Discard']);
    });

    it.each([[TOY, 0], [PLAIN, 1], [BIG, 3]])('Snuggly Duckling: %s challenging from here gains %i', async (name, lore) => {
        const pub = g.board('Snuggly Duckling - Disreputable Pub');
        const challenger = g.board(name);
        await g.move(challenger, pub);
        await g.challenge(challenger, g.board(BIG, g.opp, { exerted: true }));
        expect(g.me.lore).toBe(lore);
    });
});

describe('effects that hit the wrong card or lost a step', () => {
    it('Pedro Madrigal heals himself, with another Madrigal', async () => {
        const hurt = g.board(PLAIN, g.me, { damage: 1 });
        pick('yes', hurt);
        const alone = await g.play('Pedro Madrigal - Family Patriarch');
        expect(alone.damage).toBe(1); // he enters play with it
        const pedro = await g.play('Pedro Madrigal - Family Patriarch');
        expect([pedro.damage, hurt.damage, alone.damage]).toEqual([0, 1, 1]);
    });

    it('King Louie - Jungle VIP heals only himself', async () => {
        const [louie, hurt] = [g.board('King Louie - Jungle VIP', g.me, { damage: 2 }), g.board(PLAIN, g.me, { damage: 2 })];
        g.prefer.add('yes').add(hurt.instanceId);
        await g.play('Dragon Fire', g.board(PLAIN, g.opp));
        expect([louie.damage, hurt.damage]).toEqual([0, 2]);
    });

    it('Aladdin - Vigilant Guard heals only himself', async () => {
        const aladdin = g.board('Aladdin - Vigilant Guard', g.me, { damage: 2 });
        const hurt = g.board('Lumiere - Hotheaded Candelabra', g.me, { damage: 2 }); // Ally
        pick('yes', hurt);
        await g.quest(hurt);
        expect([aladdin.damage, hurt.damage]).toEqual([0, 2]);
    });

    it.each([['Beast - Wounded', 4], ['Mulan - Injured Soldier', 2]])('%s enters play with %i damage', async (name, damage) => {
        expect((await g.play(name)).damage).toBe(damage);
    });

    it('Cinderella - Dream Come True inks a card to draw one, or neither', async () => {
        g.board('Cinderella - Dream Come True');
        const card = g.hand(PLAIN);
        await g.play('Mulan - Standing Her Ground');
        const [ink, hand] = [g.me.inkwell.length, g.me.hand.length];
        pick();
        await g.pass();
        expect([card.zone, g.me.inkwell.length, g.me.hand.length]).toEqual(['Hand', ink, hand]);
        await g.pass();
        await g.play('Mulan - Standing Her Ground');
        const before = g.me.hand.length;
        pick(card);
        await g.pass();
        expect([card.zone, g.me.inkwell.length, g.me.hand.length]).toEqual(['Inkwell', ink + 1, before]);
    });

    it('Sid Phillips - Toy Surgeon costs a character of yours, and pays for Toys', async () => {
        const [toy, theirs] = [g.board(TOY), g.board(PLAIN, g.opp)];
        pick();
        await g.play('Sid Phillips - Toy Surgeon');
        expect([...zones(toy, theirs), g.me.lore]).toEqual(['Play', 'Play', 0]);
        pick(toy, theirs);
        await g.play('Sid Phillips - Toy Surgeon');
        expect(zones(toy, theirs)).toEqual(['Discard', 'Discard']);
        expect(g.me.lore).toBe(4); // 2 from each Sid
    });

    it('Come Out and Fight! empties one stack onto the bottom of the deck, and draws', async () => {
        const host = g.board(HOST);
        await g.use(host);
        const card = under(host)[0];
        const hand = g.me.hand.length;
        await g.play('Come Out and Fight!', host);
        expect(under(host)).toHaveLength(0);
        expect(g.me.deck[0].instanceId).toBe(card.instanceId);
        expect(g.me.hand.length).toBe(hand + 1);
    });

    it('Simba - Pride Protector readies your other characters, not himself', async () => {
        const simba = g.board('Simba - Pride Protector', g.me, { exerted: true });
        const other = g.board(PLAIN, g.me, { exerted: true });
        g.prefer.add('yes');
        await g.pass();
        expect([simba.ready, other.ready]).toEqual([false, true]);
    });

    it('Ursula - Deal Maker puts one of your characters into your inkwell', async () => {
        g.board('Ursula - Deal Maker', g.me, { exerted: true });
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        pick(mine, theirs);
        await g.pass();
        expect(zones(mine, theirs)).toEqual(['Inkwell', 'Play']);
        expect(offered()).not.toContain(theirs.instanceId);
    });

    it('Meeko - Skittish Scrounger is banished with an empty hand', async () => {
        const meeko = g.board('Meeko - Skittish Scrounger', g.me, { exerted: true });
        g.me.hand.splice(0);
        await g.pass();
        expect(meeko.zone).toBe('Discard');
    });
});

describe('Kenai - Protective Brother', () => {
    it('readies and heals another character of yours', async () => {
        g.board('Kenai - Protective Brother', g.me, { exerted: true });
        const other = g.board(PLAIN, g.me, { exerted: true, damage: 2 });
        pick('yes', other);
        await g.pass();
        expect([other.ready, other.damage]).toEqual([true, 0]);
    });
});

describe('triggers that were not parsed', () => {
    it('Bambi - Ethereal Fawn reveals as many cards as are under him', async () => {
        const bambi = g.board('Bambi - Ethereal Fawn');
        await g.use(bambi);
        const [action, character] = [g.add(g.me, ACTION, ZoneType.Deck), g.add(g.me, PLAIN, ZoneType.Deck)];
        await g.quest(bambi); // 1 card under him: the character
        expect(zones(character, action)).toEqual(['Hand', 'Deck']);
        await g.pass();
        await g.pass();
        const top = g.add(g.me, ACTION, ZoneType.Deck);
        await g.quest(bambi);
        expect([top.zone, g.me.deck[0].instanceId]).toEqual(['Deck', top.instanceId]);
    });

    it('Tod - Knows All the Tricks readies twice, for actions and items, on your turn', async () => {
        const tod = g.board('Tod - Knows All the Tricks', g.me, { exerted: true });
        const results: boolean[] = [];
        g.prefer.add('yes');
        for (let i = 0; i < 3; i++) {
            tod.ready = false;
            tod.damage = 0;
            await g.play(ACTION, tod);
            results.push(!!tod.ready);
        }
        expect(results).toEqual([true, true, false]);
    });

    it('Tod is not readied when a character chooses him', async () => {
        const tod = g.board('Tod - Knows All the Tricks', g.me, { exerted: true });
        g.board('Kakamora - Long-Range Specialist');
        pick('yes', tod);
        await g.play('Kakamora - Long-Range Specialist');
        expect([tod.damage, tod.ready]).toEqual([1, false]);
    });

    it('Morty Fieldmouse - Tiny Tim gets a card once when another character does', async () => {
        const morty = g.board('Morty Fieldmouse - Tiny Tim');
        const lore = morty.lore!;
        await g.use(g.board(HOST));
        expect(under(morty)).toHaveLength(1);
        await g.use(g.board(HOST));
        expect(under(morty)).toHaveLength(1);
        g.h.turnManager.recalculateEffects();
        expect(morty.lore).toBe(lore + 1);
    });

    it('Alien - True Believer fetches another Alien when banished on your turn', async () => {
        const [alien, other, plain] = [g.board('Alien - True Believer'), discard('Alien - True Believer'), discard(PLAIN)];
        await g.challenge(alien, g.board(BIG, g.opp, { exerted: true }));
        expect(zones(alien, other, plain)).toEqual(['Discard', 'Hand', 'Discard']);
    });

    it.each([ZoneType.Hand, ZoneType.Discard])('Fergus - Outpost Builder plays a location from the %s', async zone => {
        const [cheap, action] = [g.add(g.me, LAGOON, zone), g.add(g.me, ACTION, zone)];
        const ink = g.me.inkwell.filter((c: any) => c.ready).length;
        pick('yes', cheap);
        await g.quest(g.board('Fergus - Outpost Builder'));
        expect(zones(cheap, action)).toEqual(['Play', zone]);
        expect(g.me.inkwell.filter((c: any) => c.ready).length).toBe(ink);
    });

    it('Source of the Vine gains lore unless the player pays', async () => {
        g.board('Source of the Vine');
        const [first, second] = [g.board(PLAIN, g.opp), g.board(PLAIN, g.opp)];
        await g.pass();
        const ready = () => g.opp.inkwell.filter((c: any) => c.ready).length;
        const ink = ready();
        g.answer = choice => [(choice.options.find((o: any) => /no|decline/i.test(o.id)) ?? choice.options[1]).id];
        await g.quest(first);
        expect([g.me.lore, ready()]).toEqual([1, ink]);
        g.answer = undefined;
        g.prefer.add('yes');
        await g.quest(second);
        expect([g.me.lore, ready()]).toEqual([1, ink - 1]);
    });

    it('Rapunzel & Flynn Rider plays the discarded character for its cost', async () => {
        const pair = g.board('Rapunzel & Flynn Rider - Unlikely Pair');
        const card = g.hand(PLAIN);
        const ready = () => g.me.inkwell.filter((c: any) => c.ready).length;
        const ink = ready();
        pick('yes', card);
        await g.quest(pair);
        expect([card.zone, ready()]).toEqual(['Play', ink - 3]);
    });
});

describe('triggers that lost half their effect', () => {
    it.each([['Mr. Litwak - Arcade Owner', PLAIN], ['Abby Park - Over the Top', SONG]])(
        '%s readies once and can then neither quest nor challenge', async (name, card) => {
            const it = g.board(name, g.me, { exerted: true });
            const target = g.board(SMALL, g.opp, { exerted: true });
            pick('yes');
            await g.play(card);
            expect(it.ready).toBe(true);
            await expect(g.quest(it)).rejects.toThrow();
            expect(await legal(it, target)).toBe(false);
            it.ready = false;
            await g.play(card);
            expect(it.ready).toBe(false);
        });

    it('Goofy - Set for Adventure takes another character along and draws, or neither', async () => {
        const [goofy, other, location] = [g.board('Goofy - Set for Adventure'), g.board(PLAIN), g.board(LAGOON)];
        const hand = g.me.hand.length;
        pick(other);
        await g.move(goofy, location);
        expect([other.locationId, g.me.hand.length]).toEqual([location.instanceId, hand + 1]);
        const second = g.board('Goofy - Set for Adventure');
        pick();
        await g.move(second, location);
        expect(g.me.hand.length).toBe(hand + 1);
    });

    it('Captain Hook - The Pirate King buffs your Pirates once when an opposing character is damaged', async () => {
        const [hook, piglet, plain] = [g.board('Captain Hook - The Pirate King'), g.board('Piglet - Pooh Pirate Captain'), g.board(PLAIN)];
        const target = g.board(BIG, g.opp);
        const stats = () => [hook, piglet, plain].map(c =>
            [c.strength, g.h.turnManager.abilitySystem.getModifiedResist(c, g.me)]);
        await g.play(ACTION, g.board(BIG));
        expect(stats()).toEqual([[4, 0], [2, 0], [4, 0]]);
        await g.play(ACTION, target);
        await g.play(ACTION, target);
        expect(stats()).toEqual([[6, 2], [4, 2], [4, 0]]);
    });
});

describe('chosen cards: a few more with the same wording', () => {
    it('Befuddle returns an item with cost 2 or less, not a dearer character', async () => {
        const [item, dear] = [g.board(ITEM, g.opp), g.board(PLAIN, g.opp)];
        await g.play('Befuddle');
        expect(zones(item, dear)).toEqual(['Hand', 'Play']);
        expect(offered()).not.toContain(dear.instanceId);
    });

    it("Hide Away puts a location into its player's inkwell", async () => {
        const [location, character] = [g.board(LAGOON, g.opp), g.board(PLAIN, g.opp)];
        const ink = g.opp.inkwell.length;
        await g.play('Hide Away');
        expect(zones(location, character)).toEqual(['Inkwell', 'Play']);
        expect([g.opp.inkwell.length, location.ready]).toEqual([ink + 1, false]);
    });

    it('Tinker Bell - Temperamental Fairy exerts a weak opposing character only', async () => {
        const [small, big, mine] = [g.board(SMALL, g.opp), g.board(BIG, g.opp), g.board(SMALL)];
        await g.play('Tinker Bell - Temperamental Fairy');
        expect([small, big, mine].map(c => c.ready)).toEqual([false, true, true]);
        expect(offered()).toEqual([small.instanceId]);
    });

    it('Sabotage banishes every item with the same name', async () => {
        const [one, two, other] = [g.board(ITEM, g.opp), g.board(ITEM), g.board('Discarded Armor', g.opp)];
        g.prefer.add(one.instanceId);
        await g.play('Sabotage');
        expect(zones(one, two, other)).toEqual(['Discard', 'Discard', 'Play']);
    });

    it('Ice Spikes exerts an opposing character', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        await g.play('Ice Spikes');
        expect([mine.ready, theirs.ready]).toEqual([true, false]);
    });

    it("Pleakley - Scientific Expert puts a character of yours into the inkwell, not an opponent's", async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        g.prefer.add(mine.instanceId).add(theirs.instanceId);
        await g.play('Pleakley - Scientific Expert');
        expect(offered()).not.toContain(theirs.instanceId);
        expect(zones(mine, theirs)).toEqual(['Inkwell', 'Play']);
    });

    it('Scar - Eerily Prepared weakens an opposing character when a card is put under him, not under another', async () => {
        const [scar, theirs] = [g.board('Scar - Eerily Prepared'), g.board(BIG, g.opp)];
        await g.use(g.board(HOST));
        expect(theirs.strength).toBe(8);
        await g.use(scar);
        expect(theirs.strength).toBe(3);
    });
});
