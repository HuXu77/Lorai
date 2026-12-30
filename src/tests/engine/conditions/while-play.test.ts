import { describe, it, expect, beforeEach } from 'vitest';
import { ZoneType } from '../../../engine/models';
import { Game, VANILLA } from './turn-history-game';

/**
 * Roadmap 2.7: "While …" and "unless …" clauses that used to be dropped, so the effect was always on.
 * Every card is asked twice: with the clause unmet (nothing) and met (the effect).
 */

const allCards = require('../../../../allCards.json').cards as any[];
const HERO = 'Lilo - Making a Wish';
const PIRATE = 'Captain Hook - Forceful Duelist';
const HUNNY = 'Owl - Hunny Ranger';
const STRONG = 'Triton - The Sea King';
const SMALL = 'Simba - Protective Cub'; // 2 ¤, no Evasive (VANILLA has 5 ¤ and Evasive)
const ITEM = 'Dinglehopper';
const LOCATION = 'Pride Lands - Pride Rock';

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; });

const abilities = () => g.h.turnManager.abilitySystem;
const stat = (card: any, name: 'strength' | 'willpower' | 'lore') => abilities().getModifiedStat(card, name) as number;
const keywords = (card: any) => abilities().getModifiedKeywords(card, g.me);
const inkwell = (count: number, exerted = false, player = g.me) => {
    g.h.setInk(player.id, count);
    player.inkwell.forEach((c: any) => { c.ready = !exerted; });
};
/** The first printing with this name that belongs to `set`: other printings can be worded differently. */
const printing = (name: string, set: string) => {
    const data = allCards.find(c => c.fullName === name && c.setCode === set);
    const text = { abilities: data.abilities, fullText: data.fullText, fullTextSections: data.fullTextSections };
    const card = g.me.addCardToZone({ ...g.h.getCard(name), ...text, parsedEffects: undefined }, ZoneType.Play);
    card.turnPlayed = -1;
    abilities().registerCard(card);
    g.h.turnManager.recalculateEffects();
    return card;
};
const under = (host: any) => {
    const card = g.add(g.me, VANILLA, ZoneType.Deck);
    g.me.deck.splice(g.me.deck.indexOf(card), 1);
    host.meta = { ...host.meta, cardsUnder: [card] };
    host.cardsUnder = host.meta.cardsUnder;
};

type Stat = 'strength' | 'willpower' | 'lore';
type Row = [card: string, bonus: Partial<Record<Stat, number>>, unmet: () => void, met: () => void];

const nothing = () => {};
const STATS: Row[] = [
    ["Belle - Strange but Special", { lore: 4 }, () => inkwell(9), () => inkwell(10)],
    ["Boo - Human Child", { lore: 2 }, () => inkwell(4), () => inkwell(5)],
    ["Starkey - Hook's Henchman", { lore: 1 }, () => g.board(HERO), () => g.board('Captain Hook - Forceful Duelist')],
    ['Belle - Bookworm', { lore: 2 }, () => g.hand(VANILLA, g.opp), nothing],
    ['Gaston - Scheming Suitor', { strength: 3 }, () => g.hand(VANILLA, g.opp), nothing],
    ['Piglet - Pooh Pirate Captain', { lore: 2 }, () => g.board(VANILLA), () => { g.board(VANILLA); g.board(HERO); }],
    ['Ariel - Treasure Collector', { lore: 2 }, () => { g.board(ITEM); g.board(ITEM, g.opp); }, () => { g.board(ITEM); g.board(ITEM); g.board(ITEM, g.opp); }],
    ['Luisa Madrigal - Rock of the Family', { strength: 2 }, () => g.board(VANILLA, g.opp), () => g.board(VANILLA)],
    ['Donald Duck - Pie Slinger', { strength: 6 }, () => { g.me.lore = 10; g.opp.lore = 9; }, () => { g.opp.lore = 10; }],
    ['Wendy Darling - Courageous Captain', { strength: 1, lore: 1 }, () => g.board(HERO), () => g.board(PIRATE)],
    ['Nick Wilde - Soggy Fox', { strength: 2 }, () => g.board(VANILLA), () => g.board('Philoctetes - Trainer of Heroes')],
    ['Pacha - Trekmate', { lore: 2 }, () => { g.hand(VANILLA); g.hand(VANILLA, g.opp); }, () => g.hand(VANILLA)],
    ['Card Soldiers - Royal Troops', { strength: 2 }, () => g.board(VANILLA), () => g.board(VANILLA, g.opp, { damage: 1 })],
    ['Cogsworth - Climbing Clock', { strength: 2 }, () => g.add(g.me, VANILLA, ZoneType.Discard), () => g.add(g.me, ITEM, ZoneType.Discard)],
    ['Queen of Hearts - Haughty Monarch', { lore: 3 },
        () => { for (let i = 0; i < 4; i++) g.board(VANILLA, g.opp, { damage: 1 }); },
        () => { for (let i = 0; i < 4; i++) g.board(VANILLA, g.opp, { damage: 1 }); g.board(VANILLA, g.me, { damage: 1 }); }],
    ['Cri-Kee - Part of the Team', { lore: 2 },
        () => { g.board(VANILLA, g.me, { exerted: true }); g.board(VANILLA); },
        () => { g.board(VANILLA, g.me, { exerted: true }); g.board(VANILLA, g.me, { exerted: true }); }],
    ['Faline - Playful Fawn', { lore: 2 }, () => { g.board(STRONG); g.board(STRONG, g.opp); }, () => { g.board(STRONG); g.board(SMALL, g.opp); }],
    ['Timothy Q. Mouse - Flight Instructor', { lore: 1 }, () => g.board(SMALL), () => g.board('Pegasus - Flying Steed')],
    ['Roxanne - Powerline Fan', { strength: 1, lore: 1 }, () => g.board(VANILLA), () => g.board('Ariel - Spectacular Singer')],
    ['Webby Vanderquack - Knowledge Seeker', { lore: 1 }, () => g.board(LOCATION), () => under(g.board(LOCATION))],
    ['Megara - Secret Keeper', { lore: 1 }, nothing, () => under(g.me.play[0])],
    ['Elisa Maza - Intrepid Investigator', { lore: 2 }, () => { g.board(STRONG); g.board(SMALL); }, () => { g.board(STRONG); g.board(STRONG); }],
    ['The Queen - Evil Ruler', { strength: 2 }, () => g.board(VANILLA, g.me, { damage: 1 }), () => g.board(VANILLA, g.opp, { damage: 1 })],
    ['The Queen - Devious Disguise', { lore: 2 }, () => { g.me.lore = 3; g.opp.lore = 3; }, () => { g.me.lore = 3; g.opp.lore = 4; }],
    ['Winnie the Pooh - Hunny Archmage', { lore: 2 }, () => g.board(HUNNY), () => { g.board(HUNNY); g.board(HUNNY); }],
    ['Randall Boggs - Envious Coworker', { lore: 2 }, () => inkwell(3), () => inkwell(3, true)],
    ['Henry J. Waternoose III - Chief Executive Officer', { lore: 2 }, () => { inkwell(3); inkwell(3, false, g.opp); }, () => { inkwell(4); inkwell(3, false, g.opp); }],
];

describe('"While …, this character gets +N"', () => {
    it.each(STATS)('%s', (name, bonus, unmet, met) => {
        const check = async (setUp: () => void, on: boolean) => {
            const card: any = g.board(name);
            setUp();
            g.h.turnManager.recalculateEffects();
            for (const [key, amount] of Object.entries(bonus) as [Stat, number][]) {
                const base = card[`base${key[0].toUpperCase()}${key.slice(1)}`] ?? g.h.getCard(name)![key];
                expect(stat(card, key), `${key} when ${on ? 'met' : 'unmet'}`).toBe(base + (on ? amount : 0));
            }
        };
        return check(unmet, false)
            .then(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 0; })
            .then(() => check(met, true));
    });
});

const KEYWORDS: [card: string, keyword: RegExp, unmet: () => void, met: () => void][] = [
    ["Pascal - Rapunzel's Companion", /^Evasive$/, () => g.board(VANILLA, g.opp), () => g.board(VANILLA)],
    ['Penny the Orphan - Clever Child', /^Ward$/, () => g.board(PIRATE), () => g.board(HERO)],
    ['Tick-Tock - Relentless Crocodile', /^Evasive$/, () => g.board(HERO), () => g.board(PIRATE, g.opp)],
    ['Bill the Lizard - Chimney Sweep', /^Evasive$/, () => { g.me.play[0].damage = 1; g.board(VANILLA); }, () => g.board(VANILLA, g.opp, { damage: 1 })],
    ['Lumiere - Nimble Candelabra', /^Evasive$/, nothing, () => g.add(g.me, ITEM, ZoneType.Discard)],
    ['The Coachman - Greedy Deceiver', /^Evasive$/, () => g.board(VANILLA, g.me, { exerted: true }),
        () => { g.board(VANILLA, g.me, { exerted: true }); g.board(VANILLA, g.me, { exerted: true }); }],
    // Ink colour, not a subtype.
    ['Mickey Mouse - Amber Champion', /^Singer/, () => { g.board('Maui - Demigod'); g.board('Maui - Demigod'); },
        () => { g.board('Ariel - On Human Legs'); g.board('Simba - Protective Cub'); }],
    ['Owl - Hunny Ranger', /^Resist/, () => g.board(HERO), () => g.board('Winnie the Pooh - Hunny Archmage')],
    ['Sulley - Protective Monster', /^Rush$/, () => inkwell(2), () => inkwell(2, true)],
];

describe('"While …, this character gains <keyword>"', () => {
    it.each(KEYWORDS)('%s', async (name, keyword, unmet, met) => {
        for (const [setUp, on] of [[unmet, false], [met, true]] as [() => void, boolean][]) {
            g = await Game.start();
            const card = g.board(name);
            setUp();
            g.h.turnManager.recalculateEffects();
            expect(keywords(card).some((k: string) => keyword.test(k)), on ? 'met' : 'unmet').toBe(on);
        }
    });
});

describe('Anna - Braving the Storm: both wordings ("If you have" in set 4, "While you have" in set 9)', () => {
    it.each(['4', '9'])('set %s quests for 1 more only with another Hero', async set => {
        const anna = printing('Anna - Braving the Storm', set);
        await g.quest(anna);
        expect(g.me.lore).toBe(anna.baseLore);

        anna.ready = true;
        g.board(HERO);
        await g.quest(anna);
        expect(g.me.lore).toBe(2 * anna.baseLore + 1);
    });
});

describe('Triggers governed by "while …"', () => {
    it.each([[false, 0], [true, 1]])('Shenzi - Hyena Pack Leader at a location: %s → draws %i', async (atLocation, drawn) => {
        const shenzi = g.board('Shenzi - Hyena Pack Leader');
        if (atLocation) shenzi.locationId = g.board(LOCATION).instanceId;
        const target = g.board('Maui - Demigod', g.opp, { exerted: true });
        const hand = g.me.hand.length;
        await g.challenge(shenzi, target);
        expect(g.me.hand.length - hand).toBe(drawn);
    });

    it.each([[false, 0], [true, -2]])('Mickey Mouse - Expedition Leader exerted: %s → %i ¤', async (exerted, change) => {
        g.board('Mickey Mouse - Expedition Leader', g.me, { exerted });
        const target = g.board(STRONG, g.opp);
        const before = stat(target, 'strength');
        await g.quest(g.board(VANILLA));
        expect(stat(target, 'strength') - before).toBe(change);
    });

    it('Vanellope von Schweetz - Gutsy Go-Getter draws at the start of your turn only at a location', async () => {
        // The turn's own draw is the first card. ("and gain 1 lore" is lost by the parser: a separate bug.)
        for (const [atLocation, drawn] of [[false, 1], [true, 2]] as [boolean, number][]) {
            g = await Game.start();
            const vanellope = g.board('Vanellope von Schweetz - Gutsy Go-Getter');
            if (atLocation) vanellope.locationId = g.board('Never Land - Mermaid Lagoon').instanceId;
            const before = g.me.hand.length;
            await g.pass();
            await g.pass();
            expect(g.me.hand.length - before).toBe(drawn);
        }
    });
});

describe('"at a location" picks out the character it is about', () => {
    it('Grumpy - Skeptical Knight: only the Knight at a location takes 2 less damage', async () => {
        for (const [atLocation, damage] of [[false, 5], [true, 3]] as [boolean, number][]) {
            g = await Game.start();
            const grumpy = g.board('Grumpy - Skeptical Knight', g.opp, { exerted: true });
            grumpy.willpower = grumpy.baseWillpower = 9;
            if (atLocation) grumpy.locationId = g.board(LOCATION, g.opp).instanceId;
            g.h.turnManager.recalculateEffects();
            await g.challenge(g.board(VANILLA), grumpy); // on your turn Grumpy has no Evasive; VANILLA has it anyway
            expect(grumpy.damage).toBe(damage);
        }
    });

    it('Raya - Guardian of the Dragon Gem readies only a character at a location', async () => {
        const away = g.board(HERO, g.me, { exerted: true });
        const there = g.board(HERO, g.me, { exerted: true });
        there.locationId = g.board(LOCATION).instanceId;
        await g.play('Raya - Guardian of the Dragon Gem');
        expect([away.ready, there.ready]).toEqual([false, true]);
    });
});

describe('Start-of-turn clauses about the board', () => {
    const loreAtStart = async () => {
        const before = g.me.lore;
        await g.pass();
        await g.pass();
        return g.me.lore - before;
    };

    it('Flynn Rider - Frenemy gains 3 lore only with the strongest character in play', async () => {
        g.board('Flynn Rider - Frenemy');
        const rival = g.board(STRONG, g.opp);
        expect(await loreAtStart()).toBe(0);
        g.h.turnManager.abilitySystem.unregisterCard(rival);
        g.opp.play.splice(g.opp.play.indexOf(rival), 1);
        g.board('Simba - Protective Cub', g.opp);
        g.board(STRONG);
        expect(await loreAtStart()).toBe(3);
    });

    it("Mystical Tree gains lore only for a Mama Odie who is here", async () => {
        const tree = g.board("Mystical Tree - Mama Odie's Home");
        const own = tree.lore ?? 0;
        g.board(VANILLA).locationId = tree.instanceId;
        const odie = g.board('Mama Odie - Mystical Maven');
        expect(await loreAtStart()).toBe(own);
        odie.locationId = tree.instanceId;
        expect(await loreAtStart()).toBe(own + 1);
    });

    it('Casa Madrigal - Casita (set 4 wording, without the comma) needs a character here', async () => {
        const casita = printing('Casa Madrigal - Casita', '4');
        const own = casita.lore ?? 0;
        const character = g.board(VANILLA);
        expect(await loreAtStart()).toBe(own);
        character.locationId = casita.instanceId;
        expect(await loreAtStart()).toBe(own + 1);
    });
});

describe('"… unless …"', () => {
    it.each([[false, false], [true, true]])('Dale - Friend in Need with Chip: %s → enters ready: %s', async (chip, ready) => {
        if (chip) g.board('Chip - Friend Indeed');
        expect((await g.play('Dale - Friend in Need')).ready).toBe(ready);
    });

    it.each([[false, 0], [true, 1]])('Launchpad - Trusty Sidekick with Darkwing Duck: %s → keeps %i card', async (duck, kept) => {
        const launchpad = g.board('Launchpad - Trusty Sidekick');
        if (duck) g.board('Darkwing Duck - Cool Under Pressure');
        const hand = g.me.hand.length;
        await g.use(launchpad);
        expect(g.me.hand.length - hand).toBe(kept);
    });
});
