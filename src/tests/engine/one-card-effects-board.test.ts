import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';
import { putCardUnder } from '../../engine/effects/put-card-under';
import { Game, VANILLA } from './conditions/turn-history-game';

/**
 * Damage, choice and stat cards whose text parsed to an effect no code handled, so playing them did
 * nothing, or only half of what is printed on them (roadmap 2.23b).
 */

const BIG = 'Maui - Demigod'; // 8 ¤, 8 ⛉, 3 ◊
const SMALL = 'Goons - Maleficent\'s Underlings'; // 2 ¤, 2 ⛉
const TOUGH = 'Eudora - Accomplished Seamstress'; // 1 ¤, 9 ⛉
const ITEM = 'Eye of the Fates'; // cost 4
const PLACE = 'Pride Lands - Pride Rock';
const ALWAYS_READY = 'Mickey Mouse - Steamboat Pilot'; // 3 ¤, 4 ⛉

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });

const deck = (name: string, player = g.me) => g.add(player, name, ZoneType.Deck); // on top
const zones = (...cards: CardInstance[]) => cards.map(c => c.zone);
const top = (player = g.me) => player.deck[player.deck.length - 1];
const readyInk = (player = g.me) => player.inkwell.filter((c: any) => c.ready).length;
const setReadyInk = (player: any, count: number) => player.inkwell.forEach((c: any, i: number) => { c.ready = i < count; });
/** Pick exactly these wherever they are offered, and decline whatever offers none of them. */
const pick = (...cards: (CardInstance | string)[]) => {
    const ids = cards.map(c => typeof c === 'string' ? c : c.instanceId);
    g.answer = choice => (choice.options ?? []).map((o: any) => o.id).filter((id: string) => ids.includes(id));
};
const offered = () => g.asked.flatMap(c => c.options ?? []).map((o: any) => o.id);

describe('Double Trouble', () => {
    it('deals 1 damage to each of two characters', async () => {
        const [a, b, c] = [g.board(SMALL, g.opp), g.board(TOUGH, g.opp), g.board(TOUGH, g.opp)];
        pick(a, b);
        await g.play('Double Trouble');
        expect([a.damage, b.damage, c.damage]).toEqual([1, 1, 0]);
    });
});

describe('Fiery Basin', () => {
    it("at the start of your turn, has the opponent choose one of their characters to deal 4 damage to", async () => {
        const basin = g.board('Fiery Basin');
        const [mine, theirs, other] = [g.board(TOUGH), g.board(TOUGH, g.opp), g.board(BIG, g.opp)];
        pick(theirs, mine);
        await g.pass();
        expect(basin.zone).toBe(ZoneType.Play); // the opponent's turn
        await g.pass();
        expect(basin.zone).toBe(ZoneType.Discard);
        expect([mine.damage, theirs.damage, other.damage]).toEqual([0, 4, 0]);
        expect(g.asked.find(c => c.options?.some((o: any) => o.id === theirs.instanceId)).playerId).toBe(g.opp.id);
    });
});

describe('Disastrous Sandstorm', () => {
    it('has the opponent choose which of their items or locations is banished', async () => {
        const [item, place, character, mine] = [g.board(ITEM, g.opp), g.board(PLACE, g.opp), g.board(SMALL, g.opp), g.board(ITEM)];
        pick(place, mine, character);
        await g.play('Disastrous Sandstorm');
        expect(zones(item, place, character, mine)).toEqual([ZoneType.Play, ZoneType.Discard, ZoneType.Play, ZoneType.Play]);
    });
});

describe('Deepwell Labyrinth - Mystifying Halls', () => {
    it('makes the challenging player discard one card of their choice', async () => {
        const place = g.board('Deepwell Labyrinth - Mystifying Halls');
        await g.pass();
        const [kept, lost] = [g.hand(BIG, g.opp), g.hand(SMALL, g.opp)];
        pick(lost);
        const before = g.opp.hand.length;
        await g.challenge(g.board(SMALL, g.opp), place);
        expect(g.opp.hand).toHaveLength(before - 1);
        expect(zones(kept, lost)).toEqual([ZoneType.Hand, ZoneType.Discard]);
    });
});

describe("Ursula's Plan", () => {
    it('exerts the character the opponent chooses, which stays exerted through their next turn', async () => {
        const [chosen, other] = [g.board(BIG, g.opp), g.board(SMALL, g.opp)];
        pick(chosen);
        await g.play("Ursula's Plan");
        expect([chosen.ready, other.ready]).toEqual([false, true]);
        await g.pass();
        expect(chosen.ready).toBe(false);
        await g.pass(); await g.pass();
        expect(chosen.ready).toBe(true);
    });
});

describe('The Family Scattered', () => {
    it("sends three of the opponent's characters to their hand, deck bottom and deck top", async () => {
        const [a, b, c, d] = [BIG, SMALL, TOUGH, ALWAYS_READY].map(name => g.board(name, g.opp));
        const picks = [b, d, a];
        g.answer = () => [picks.shift()!.instanceId];
        await g.play('The Family Scattered');
        expect(b.zone).toBe(ZoneType.Hand);
        expect(g.opp.deck[0]).toBe(d);
        expect(top(g.opp)).toBe(a);
        expect(c.zone).toBe(ZoneType.Play);
        expect(g.asked.every(choice => choice.playerId === g.opp.id)).toBe(true);
    });
});

describe('One and Only', () => {
    it('banishes every other character with the chosen name, on both sides', async () => {
        const chosen = g.board('Mickey Mouse - True Friend');
        const same = [g.board(VANILLA, g.opp), g.board(ALWAYS_READY)];
        const other = g.board('Minnie Mouse - Always Classy', g.opp);
        await g.play('One and Only', chosen);
        expect(zones(chosen, ...same, other)).toEqual([ZoneType.Play, ZoneType.Discard, ZoneType.Discard, ZoneType.Play]);
    });
});

describe('Madame Medusa - Diamond Lover', () => {
    it("damages another character of yours to mill 3 of the chosen player's cards", async () => {
        const [medusa, mine, theirs] = [g.board('Madame Medusa - Diamond Lover'), g.board(TOUGH), g.board(TOUGH, g.opp)];
        const size = g.opp.deck.length;
        pick(mine, medusa, theirs, g.opp.id);
        await g.quest(medusa);
        expect([mine.damage, medusa.damage, theirs.damage]).toEqual([2, 0, 0]);
        expect([g.opp.deck.length, g.opp.discard.length, g.me.discard.length]).toEqual([size - 3, 3, 0]);
    });

    it('mills nothing when you deal no damage', async () => {
        g.board(TOUGH);
        pick(g.opp.id);
        await g.quest(g.board('Madame Medusa - Diamond Lover'));
        expect(g.opp.discard).toHaveLength(0);
    });
});

describe('Stratos - Tornado Titan', () => {
    it('gains lore for each Titan you have, himself included', async () => {
        const stratos = g.board('Stratos - Tornado Titan');
        g.board('Arges - The Cyclops'); g.board('Arges - The Cyclops', g.opp); g.board(SMALL);
        await g.use(stratos);
        expect(g.me.lore).toBe(2);
    });
});

describe('Zeus - Mr. Lightning Bolts', () => {
    it("gets the chosen character's strength before he deals damage, this turn only", async () => {
        const [zeus, strong, target] = [g.board('Zeus - Mr. Lightning Bolts'), g.board(BIG), g.board(TOUGH, g.opp, { exerted: true })];
        g.prefer.add(strong.instanceId);
        await g.challenge(zeus, target);
        expect(target.damage).toBe(8);
        expect(zeus.strength).toBe(8);
        await g.pass();
        expect(zeus.strength).toBe(0);
    });

    it('not when he is challenged, when another character challenges, or against a location', async () => {
        const [zeus, strong, place] = [g.board('Zeus - Mr. Lightning Bolts'), g.board(BIG), g.board(PLACE, g.opp)];
        g.prefer.add(strong.instanceId);
        await g.challenge(zeus, place);
        await g.challenge(g.board(SMALL), g.board(TOUGH, g.opp, { exerted: true }));
        expect(zeus.strength).toBe(0);
        await g.pass();
        await g.challenge(g.board(SMALL, g.opp), zeus);
        expect(zeus.strength).toBe(0);
    });
});

describe('Tiana - Restaurant Owner', () => {
    const challenged = async (tianaExerted: boolean, ink: number, ...answers: string[]) => {
        g.board('Tiana - Restaurant Owner', g.me, { exerted: tianaExerted });
        const target = g.board(TOUGH, g.me);
        await g.pass();
        target.ready = false;
        if (tianaExerted) g.me.play[0].ready = false;
        const attacker = g.board(BIG, g.opp);
        setReadyInk(g.opp, ink);
        pick(...answers);
        await g.challenge(attacker, target);
        return { target, ink: readyInk(g.opp) };
    };

    it('takes 3 ¤ from the challenger unless its player pays', async () => {
        const { target, ink } = await challenged(true, 4);
        expect([target.damage, ink]).toEqual([5, 4]);
        expect(g.asked.some(c => c.playerId === g.opp.id)).toBe(true);
    });

    it('does nothing when they pay 3 ink', async () => {
        const { target, ink } = await challenged(true, 4, 'yes');
        expect([target.damage, ink]).toEqual([8, 1]);
    });

    it('does not let them pay with 2 ink, and needs her exerted', async () => {
        expect((await challenged(true, 2, 'yes')).target.damage).toBe(5);
        g = await Game.start();
        expect((await challenged(false, 2, 'yes')).target.damage).toBe(8);
    });
});

describe('Performance Review', () => {
    it("exerts a ready character of yours and draws cards equal to its lore", async () => {
        const [ready, exerted, theirs] = [g.board(BIG), g.board(SMALL, g.me, { exerted: true }), g.board(SMALL, g.opp)];
        g.answer = undefined;
        await g.play('Performance Review');
        expect(ready.ready).toBe(false);
        expect(g.me.hand).toHaveLength(3);
        expect(offered()).not.toContain(exerted.instanceId);
        expect(offered()).not.toContain(theirs.instanceId);
    });

    it('draws nothing without one', async () => {
        g.board(SMALL, g.me, { exerted: true });
        await g.play('Performance Review');
        expect(g.me.hand).toHaveLength(0);
    });
});

describe.each([['The Magic Feather', BIG], ['Bunch of Balloons', PLACE]])('%s', (name, target) => {
    it('gives Evasive for as long as it is in play', async () => {
        const [chosen, other] = [g.board(target), g.board(target)];
        const item = await g.play(name, chosen);
        await g.pass();
        chosen.ready = other.ready = false;
        await expect(g.challenge(g.board(SMALL, g.opp), chosen)).rejects.toThrow();
        await g.challenge(g.board(SMALL, g.opp), other);
        await g.pass();
        expect(chosen.keywords).toContain('Evasive');
        await g.use(item); // 3 ⬡ — Return this item to your hand.
        expect(item.zone).toBe(ZoneType.Hand);
        expect(chosen.keywords).not.toContain('Evasive');
    });
});

describe("Elsa's Ice Palace - Place of Solitude", () => {
    it('keeps an exerted character from readying for as long as it is in play', async () => {
        const [chosen, ready] = [g.board(BIG, g.opp, { exerted: true }), g.board(SMALL, g.opp)];
        const palace = await g.play("Elsa's Ice Palace - Place of Solitude");
        expect(offered()).not.toContain(ready.instanceId);
        for (let turn = 0; turn < 3; turn++) await g.pass();
        expect(chosen.ready).toBe(false);
        await g.challenge(g.board(TOUGH, g.opp), palace); // 1 damage
        await g.challenge(g.board(BIG, g.opp), palace);
        expect(palace.zone).toBe(ZoneType.Discard);
        await g.pass(); await g.pass();
        expect(chosen.ready).toBe(true);
    });
});

describe('Rapunzel - Ready for Adventure', () => {
    const supported = async () => {
        const [helped, other] = [g.board(TOUGH), g.board(TOUGH)];
        pick(helped, 'yes');
        await g.quest(g.board('Rapunzel - Ready for Adventure'));
        await g.pass();
        helped.ready = other.ready = false;
        return { helped, other };
    };

    it("prevents the next damage to the supported character during the opponent's turn, once", async () => {
        const { helped, other } = await supported();
        await g.challenge(g.board(SMALL, g.opp), helped);
        await g.challenge(g.board(SMALL, g.opp), other);
        expect([helped.damage, other.damage]).toEqual([0, 2]);
        await g.challenge(g.board(SMALL, g.opp), helped);
        expect(helped.damage).toBe(2);
    });

    it('is over at the start of your next turn', async () => {
        const { helped } = await supported();
        await g.pass();
        await g.challenge(helped, g.board(SMALL, g.opp, { exerted: true }));
        expect(helped.damage).toBe(2);
    });
});

describe("Naveen's Ukulele", () => {
    it('lets a cheaper character sing a song, this turn only', async () => {
        const singer = g.board('Pain - Immortal Sidekick'); // cost 3
        const song = 'Be King Undisputed'; // cost 4
        await expect(g.play(song, undefined, { singer })).rejects.toThrow();
        const ukulele = g.board("Naveen's Ukulele");
        await g.use(ukulele, singer);
        expect(ukulele.zone).toBe(ZoneType.Discard);
        expect(g.h.turnManager.getSingingValue(singer)).toBe(6);
        const ink = readyInk();
        await g.play(song, undefined, { singer });
        expect([singer.ready, readyInk()]).toEqual([false, ink]);
        await g.pass();
        expect(g.h.turnManager.getSingingValue(singer)).toBe(3);
    });
});

describe('actions that say what they cost, then what they do', () => {
    it('Seeking the Half Crown costs 1 less for each Sorcerer, and draws 2 cards', async () => {
        g.board('The Queen - Diviner'); g.board('Rafiki - Shaman of the Savanna'); g.board(SMALL);
        const ink = readyInk();
        await g.play('Seeking the Half Crown');
        expect([readyInk(), g.me.hand.length]).toEqual([ink - 3, 2]);
    });

    it('Next Stop, Olympus readies a character, which gains you 1 lore for its next challenge', async () => {
        const [target, other] = [g.board(BIG, g.me, { exerted: true }), g.board(BIG)];
        const ink = readyInk();
        await g.play('Next Stop, Olympus', target); // free with 5 ¤ in play
        expect([target.ready, readyInk()]).toEqual([true, ink]);
        expect(g.cost(g.hand(BIG))).toBe(8); // the discount was its own
        await expect(g.quest(target)).rejects.toThrow();
        await g.challenge(other, g.board(SMALL, g.opp, { exerted: true }));
        expect(g.me.lore).toBe(0);
        await g.challenge(target, g.board(SMALL, g.opp, { exerted: true }));
        expect(g.me.lore).toBe(1);
        target.ready = true;
        await g.challenge(target, g.board(SMALL, g.opp, { exerted: true }));
        expect(g.me.lore).toBe(1);
    });
});

describe("The Game's Afoot!", () => {
    it('moves two characters for free, and the location resists 2 until your next turn', async () => {
        const [a, b, place, other] = [g.board(SMALL), g.board(BIG), g.board(PLACE), g.board(PLACE)];
        pick(a, b, place);
        const ink = readyInk();
        await g.play("The Game's Afoot!");
        expect([a.locationId, b.locationId]).toEqual([place.instanceId, place.instanceId]);
        expect(readyInk()).toBe(ink - 2);
        await g.pass();
        await g.challenge(g.board(ALWAYS_READY, g.opp), place);
        await g.challenge(g.board(ALWAYS_READY, g.opp), other);
        expect([place.damage, other.damage]).toEqual([1, 3]);
        await g.pass(); await g.pass();
        await g.challenge(g.board(ALWAYS_READY, g.opp), place);
        expect(place.damage).toBe(4);
    });
});

describe("Powhatan's Staff", () => {
    it('makes only the next character enter exerted, with Bodyguard until your next turn', async () => {
        await g.use(g.board("Powhatan's Staff"));
        const item = await g.play(ITEM);
        const [next, after] = [await g.play(SMALL), await g.play(SMALL)];
        expect([item.ready, next.ready, after.ready]).toEqual([true, false, true]);
        expect([next.keywords?.includes('Bodyguard'), after.keywords?.includes('Bodyguard')]).toEqual([true, false]);
        await g.pass();
        after.ready = false;
        await expect(g.challenge(g.board(BIG, g.opp), after)).rejects.toThrow();
        await g.pass();
        expect(next.keywords).not.toContain('Bodyguard');
    });

    it('is over at the end of the turn', async () => {
        await g.use(g.board("Powhatan's Staff"));
        await g.pass(); await g.pass();
        expect((await g.play(SMALL)).ready).toBe(true);
    });
});

describe('Magical Hunny Staff', () => {
    it('gives the Hunny classification until your next turn, which its other ability asks for', async () => {
        const [staff, target] = [g.board('Magical Hunny Staff'), g.board(BIG)];
        const evasive = () => g.h.turnManager.resolveAction({
            playerId: g.me.id, type: ActionType.UseAbility, cardId: staff.instanceId, abilityIndex: 1, targetId: target.instanceId,
        } as any);
        const printed = [...target.subtypes!];
        g.prefer.add(target.instanceId);
        await g.use(staff);
        expect(target.subtypes).toEqual([...printed, 'Hunny']);
        await evasive();
        expect(target.keywords).toContain('Evasive');
        await g.pass();
        expect(target.subtypes).toContain('Hunny');
        await g.pass();
        expect(target.subtypes).toEqual(printed);
    });
});

describe('Hades - Looking for a Deal', () => {
    it('draws 2 cards when the opponent keeps the character', async () => {
        const target = g.board(BIG, g.opp);
        pick(target);
        await g.play('Hades - Looking for a Deal');
        expect([target.zone, g.me.hand.length]).toEqual([ZoneType.Play, 2]);
        expect(g.asked[g.asked.length - 1].playerId).toBe(g.opp.id);
    });

    it('draws nothing when they put it on the bottom of their deck', async () => {
        const target = g.board(BIG, g.opp);
        pick(target, 'yes');
        await g.play('Hades - Looking for a Deal');
        expect(g.opp.deck[0]).toBe(target);
        expect(g.me.hand).toHaveLength(0);
    });

    it('draws nothing when you choose nobody', async () => {
        g.board(BIG, g.opp);
        pick();
        await g.play('Hades - Looking for a Deal');
        expect(g.me.hand).toHaveLength(0);
    });
});

describe('Mike Wazowski - Heroic Climber', () => {
    const reveal = async (how: 'play' | 'quest') => {
        const [mine, theirs] = [deck(SMALL), deck(ITEM, g.opp)];
        if (how === 'play') await g.play('Mike Wazowski - Heroic Climber');
        else await g.quest(g.board('Mike Wazowski - Heroic Climber'));
        return { mine, theirs };
    };

    it.each(['play', 'quest'] as const)('each player reveals: a character may go to hand, another card goes to the bottom (%s)', async how => {
        pick('yes');
        const { mine, theirs } = await reveal(how);
        expect(mine.zone).toBe(ZoneType.Hand);
        expect(g.opp.deck[0]).toBe(theirs);
    });

    it('puts a character that is not taken on the bottom', async () => {
        pick();
        const { mine } = await reveal('play');
        expect(g.me.deck[0]).toBe(mine);
    });
});

describe('Yokai - Enigmatic Inventor', () => {
    it('returns an item to make only the next item cost 2 less', async () => {
        const [yokai, item] = [g.board('Yokai - Enigmatic Inventor'), g.board('Lantern')];
        const [character, next] = [g.hand(BIG), g.hand(ITEM)];
        pick(item);
        await g.quest(yokai);
        expect(item.zone).toBe(ZoneType.Hand);
        expect([g.cost(character), g.cost(next)]).toEqual([8, 2]);
        await g.play(ITEM);
        expect(g.cost(next)).toBe(4);
    });

    it('reduces nothing when no item is returned', async () => {
        g.board('Lantern');
        const next = g.hand(ITEM);
        pick();
        await g.quest(g.board('Yokai - Enigmatic Inventor'));
        expect(g.cost(next)).toBe(4);
    });
});

const under = (host: any): CardInstance[] => host.meta?.cardsUnder ?? [];
/** Put a card under `host` with an effect of the game, not by hand. */
const stash = async (host: CardInstance, ...names: string[]) => {
    const cards = names.map(name => deck(name));
    for (const _ of cards) await putCardUnder(g.h.turnManager, host, top());
    return cards;
};

describe('Mickey Mouse - Bob Cratchit', () => {
    const banished = async (...picked: CardInstance[]) => {
        const bob = g.board('Mickey Mouse - Bob Cratchit');
        const card = top();
        await g.quest(bob);
        expect(under(bob)).toEqual([card]);
        await g.pass();
        pick(...picked);
        await g.challenge(g.board(BIG, g.opp), bob);
        expect(bob.zone).toBe(ZoneType.Discard);
        return { bob, card };
    };

    it('gets a card under him when he quests, which he passes on when banished in a challenge', async () => {
        const [mine, theirs] = [g.board(PLACE), g.board(SMALL, g.opp)];
        const { bob, card } = await banished(mine);
        expect(under(mine)).toEqual([card]);
        expect(g.me.discard).toEqual([bob]);
        expect(offered()).not.toContain(theirs.instanceId);
        expect(offered()).not.toContain(bob.instanceId);
    });

    it('takes it along to the discard if you choose nobody', async () => {
        const mine = g.board(SMALL);
        const { card } = await banished();
        expect(under(mine)).toEqual([]);
        expect(card.zone).toBe(ZoneType.Discard);
    });
});

describe('Visiting Christmas Past', () => {
    it('puts the chosen cards from under your characters and locations into your inkwell, exerted', async () => {
        const [character, place, theirs] = [g.board(BIG), g.board(PLACE), g.board(BIG, g.opp)];
        const [a, b] = await stash(character, SMALL, SMALL);
        const [c] = await stash(place, SMALL);
        const other = top(g.opp);
        await putCardUnder(g.h.turnManager, theirs, other);
        const ink = readyInk();
        pick(a, c, other);
        await g.play('Visiting Christmas Past');
        expect(zones(a, c)).toEqual([ZoneType.Inkwell, ZoneType.Inkwell]);
        expect([a.ready, c.ready, readyInk()]).toEqual([false, false, ink - 3]);
        expect([under(character), under(place), under(theirs)]).toEqual([[b], [], [other]]);
    });
});

describe('The Black Cauldron', () => {
    const second = async (cauldron: CardInstance) => g.h.turnManager.resolveAction({
        playerId: g.me.id, type: ActionType.UseAbility, cardId: cauldron.instanceId, abilityIndex: 1,
    } as any);

    it('puts characters from your discard under it, and plays them from there for their cost', async () => {
        const cauldron = g.board('The Black Cauldron');
        const [character, item, theirs] = [
            g.add(g.me, SMALL, ZoneType.Discard), g.add(g.me, ITEM, ZoneType.Discard), g.add(g.opp, SMALL, ZoneType.Discard)];
        await g.use(cauldron);
        expect(offered()).toEqual([character.instanceId]);
        expect(under(cauldron)).toEqual([character]);
        expect((character as any).facedown).toBe(false);
        expect(zones(item, theirs)).toEqual([ZoneType.Discard, ZoneType.Discard]);

        await g.pass(); await g.pass();
        const ink = readyInk();
        await second(cauldron);
        expect(character.zone).toBe(ZoneType.Play);
        expect(readyInk()).toBe(ink - 1 - character.cost);
        expect(under(cauldron)).toEqual([]);
    });

    it('plays only what you want and can pay for', async () => {
        const cauldron = g.board('The Black Cauldron');
        const [big] = await stash(cauldron, BIG);
        const [small] = await stash(cauldron, SMALL);
        setReadyInk(g.me, 3);
        g.asked = [];
        pick();
        await second(cauldron);
        expect(offered()).toEqual([small.instanceId]);
        expect(under(cauldron)).toEqual([big, small]);
    });
});

describe('Roo - Little Helper', () => {
    it('goes facedown under one of your characters with Boost', async () => {
        const [roo, boost, plain] = [g.board('Roo - Little Helper'), g.board('Flynn Rider - Spectral Scoundrel'), g.board(SMALL)];
        await g.use(roo);
        expect(under(boost)).toEqual([roo]);
        expect(g.me.play).not.toContain(roo);
        expect(offered()).not.toContain(plain.instanceId);
        expect([boost.strength, boost.lore]).toEqual([3, 2]);
    });
});

describe('Graveyard of Christmas Future - Lonely Resting Place', () => {
    it('collects a card for each character moved there, and gives them back for itself', async () => {
        const [place, character] = [g.board('Graveyard of Christmas Future - Lonely Resting Place'), g.board(SMALL)];
        const card = top();
        await g.move(character, place);
        expect(under(place)).toEqual([card]);
        await g.pass();
        pick('yes');
        await g.pass();
        expect(card.zone).toBe(ZoneType.Hand);
        expect(place.zone).toBe(ZoneType.Discard);
    });
});
