import { describe, it, expect, beforeEach } from 'vitest';
import { ZoneType } from '../../../engine/models';
import { gateOpen } from '../../../engine/conditions';
import { Game, VANILLA } from './turn-history-game';

/** Real cards, real actions: each condition is checked unmet and met. */
let g: Game;
beforeEach(async () => { g = await Game.start(); });

/** Lore a card's activated "…, gain 1 lore" gives right now. */
async function loreFromUsing(name: string): Promise<number> {
    const before = g.me.lore;
    await g.use(g.board(name));
    return g.me.lore - before;
}
/** Cards an activated "…, draw a card" draws right now. */
async function drawnByUsing(name: string): Promise<number> {
    const before = g.me.deck.length;
    await g.use(g.board(name));
    return before - g.me.deck.length;
}
/**
 * Whether a card's gate holds. For cards whose effect cannot be observed: getModifiedKeywords reads
 * a card's own parsedEffects without checking gates, and Basil's and Pocahontas's effects are not
 * parsed into anything that runs.
 */
function gateHolds(card: any): boolean {
    const ability = card.parsedEffects.find((e: any) => e.gate);
    expect(ability, `${card.name} has no gated ability`).toBeDefined();
    return gateOpen(ability.gate, { turnManager: g.h.turnManager, player: g.h.getPlayer(card.ownerId), card });
}
const TOUGH = 'Elsa - Queen Regent'; // 4/4, no abilities
const WEAK = 'Lilo - Making a Wish'; // 1/1, no abilities

describe('cards played this turn', () => {
    it("Airfoil: 2 or more actions; other cards and last turn's do not count", async () => {
        const target = g.board(VANILLA, g.opp);
        await g.play('Fire the Cannons!', target);
        await g.play(WEAK);
        expect(await drawnByUsing('Airfoil')).toBe(0);
        await g.play('Gathering Knowledge and Wisdom');
        expect(await drawnByUsing('Airfoil')).toBe(1);
        await g.pass();
        await g.pass();
        expect(await drawnByUsing('Airfoil')).toBe(0);
    });

    it('Enigmatic Inkcaster: counts cards of any type', async () => {
        await g.play(WEAK);
        expect(await loreFromUsing('Enigmatic Inkcaster')).toBe(0);
        await g.play('Dinglehopper');
        expect(await loreFromUsing('Enigmatic Inkcaster')).toBe(1);
    });

    it("Enigmatic Inkcaster: cards discarded or played by the opponent are not cards you played", async () => {
        await g.pass();
        await g.play(WEAK);
        await g.play(WEAK);
        const inkcaster = g.board('Enigmatic Inkcaster', g.me);
        await g.pass();
        const before = g.me.lore;
        g.hand(VANILLA); g.hand(VANILLA);
        await g.play('Simba - Future King'); // draws, then discards from hand
        await g.use(inkcaster);
        expect(g.me.lore).toBe(before);
    });

    it('Powerline: a song counts, sung or paid for, but not from another action', async () => {
        const powerline = g.board('Powerline - Musical Superstar');
        await g.play('Gathering Knowledge and Wisdom');
        expect(gateHolds(powerline)).toBe(false);
        await g.play('Sudden Chill', undefined, { singer: g.board(TOUGH) });
        expect(gateHolds(powerline)).toBe(true);
        await g.pass();
        expect(gateHolds(powerline)).toBe(false);
    });

    it('Ming Lee: costs 1 less after a song', async () => {
        const ming = g.hand('Ming Lee - Proud Parent');
        expect(g.cost(ming)).toBe(3);
        await g.play('Sudden Chill');
        expect(g.cost(ming)).toBe(2);
    });

    it('Super Suit: needs a Hero character', async () => {
        await g.play('Minnie Mouse - Beloved Princess');
        expect(await drawnByUsing('Super Suit')).toBe(0);
        await g.play(WEAK);
        expect(await drawnByUsing('Super Suit')).toBe(1);
    });

    it('Ichabod Crane: needs a character with cost 5 or more', async () => {
        const inkFromQuest = async () => {
            const before = g.me.inkwell.length;
            await g.quest(g.board('Ichabod Crane - Bookish Schoolmaster'));
            return g.me.inkwell.length - before;
        };
        await g.play(TOUGH);
        expect(await inkFromQuest()).toBe(0);
        await g.play(VANILLA);
        expect(await inkFromQuest()).toBe(1);
    });
});

describe('cards put into your discard', () => {
    const HELGA = 'Helga Sinclair - No Backup Needed'; // costs 2 less

    it('counts cards milled from the deck', async () => {
        const helga = g.hand(HELGA);
        expect(g.cost(helga)).toBe(4);
        await g.play('Preston Whitmore - Expedition Financier');
        expect(g.me.discard).toHaveLength(2);
        expect(g.cost(helga)).toBe(2);
        await g.pass();
        expect(g.cost(helga)).toBe(4);
    });

    it('counts played actions, discards and banished cards together', async () => {
        const helga = g.hand(HELGA);
        await g.play('Gathering Knowledge and Wisdom');
        expect(g.cost(helga)).toBe(4);
        await g.use(g.board('Frying Pan'), g.board(TOUGH, g.opp)); // banishes itself as a cost
        expect(g.cost(helga)).toBe(2);
    });

    it("ignores cards put into the opponent's discard", async () => {
        const helga = g.hand(HELGA);
        await g.play('Bruno Madrigal - Unspeakable Seer');
        expect(g.opp.discard).toHaveLength(3);
        expect(g.cost(helga)).toBe(4);
    });

    it("counts my cards milled by the opponent, on the opponent's turn", async () => {
        const helga = g.hand(HELGA);
        await g.pass();
        await g.play('Bruno Madrigal - Unspeakable Seer');
        expect(g.cost(helga)).toBe(2);
    });

    it('every "at the end of your turn" trigger sees the turn that ended', async () => {
        // passTurn starts the next turn before the second trigger is checked.
        g.board('Lyle Tiberius Rourke - Adventurer for Hire');
        g.board('Lyle Tiberius Rourke - Adventurer for Hire');
        g.opp.lore = 5;
        await g.pass();
        expect(g.opp.lore).toBe(5);
        await g.pass();
        await g.play('Preston Whitmore - Expedition Financier');
        await g.pass();
        expect(g.opp.lore).toBe(3);
    });
});

describe('discarding', () => {
    it('Maximus: milling and playing an action are not discarding; discarding from hand is', async () => {
        const maximus = g.board('Maximus - Relentless Stallion');
        await g.play('Preston Whitmore - Expedition Financier');
        await g.play('Gathering Knowledge and Wisdom');
        expect(gateHolds(maximus)).toBe(false);
        await g.play('Simba - Future King');
        expect(gateHolds(maximus)).toBe(true);
    });

    it("Maximus: my discard to an opponent's effect counts, the opponent's own does not", async () => {
        const maximus = g.board('Maximus - Relentless Stallion');
        g.hand(VANILLA, g.opp);
        await g.play('You Have Forgotten Me');
        expect(g.opp.discard.length).toBeGreaterThan(0);
        expect(gateHolds(maximus)).toBe(false);
        await g.pass();
        g.hand(VANILLA);
        await g.play('You Have Forgotten Me');
        expect(gateHolds(maximus)).toBe(true);
    });
});

it("The Horned King: a card left a player's discard", async () => {
    const king = g.board('The Horned King - Triumphant Ghoul');
    const lore = () => g.h.turnManager.abilitySystem.getModifiedStat(king, 'lore');
    g.add(g.me, WEAK, ZoneType.Discard);
    await g.play('Gathering Knowledge and Wisdom');
    expect(lore()).toBe(1);
    await g.play('Part of Your World'); // return a character card from your discard to your hand
    expect(lore()).toBe(3);
});

describe('banished this turn', () => {
    it('Mother Gothel: any character, by any means, but not an item', async () => {
        const gothel = g.board('Mother Gothel - Underhanded Schemer');
        const base = gothel.strength!;
        await g.play('Break', g.board('Dinglehopper', g.opp));
        expect(gothel.strength).toBe(base);
        await g.play('Fire the Cannons!', g.board(WEAK, g.opp));
        expect(gothel.strength).toBe(base + 2);
        await g.pass();
        expect(gothel.strength).toBe(base);
    });

    it('Wind-Up Frog: only one of YOUR TOY characters', async () => {
        const TOY = 'Wind-Up Frog - Sid\'s Toy';
        const frog = g.hand(TOY);
        await g.play('Dragon Fire', g.board(TOY, g.opp));
        await g.play('Dragon Fire', g.board(WEAK));
        expect(g.cost(frog)).toBe(2);
        await g.play('Dragon Fire', g.board(TOY));
        expect(g.cost(frog)).toBe(0);
    });

    it('Chief and The Thunderquack: damage from an effect is not a challenge', async () => {
        await g.play('Fire the Cannons!', g.board(WEAK, g.opp));
        expect(await drawnByUsing('Chief - Seasoned Tracker')).toBe(0);
        expect(await loreFromUsing('The Thunderquack')).toBe(0);
        await g.challenge(g.board(TOUGH), g.board(WEAK, g.opp, { exerted: true }));
        expect(await drawnByUsing('Chief - Seasoned Tracker')).toBe(1);
        expect(await loreFromUsing('The Thunderquack')).toBe(1);
    });

    it('Chief: my own character banished in a challenge does not count; The Thunderquack counts it', async () => {
        await g.challenge(g.board(WEAK), g.board(TOUGH, g.opp, { exerted: true }));
        expect(await drawnByUsing('Chief - Seasoned Tracker')).toBe(0);
        expect(await drawnByUsing('Absorbing Bloom')).toBe(1);
        expect(await loreFromUsing('The Thunderquack')).toBe(1);
    });
});

describe('damage this turn', () => {
    const SILVER = 'John Silver - Vengeful Pirate';

    it('John Silver: an opposing character, from an effect', async () => {
        const silver = g.hand(SILVER);
        await g.play('Fire the Cannons!', g.board(TOUGH));
        expect(g.cost(silver)).toBe(8);
        await g.play('Fire the Cannons!', g.board(TOUGH, g.opp));
        expect(g.cost(silver)).toBe(6);
        await g.pass();
        expect(g.cost(silver)).toBe(8);
    });

    it("Devil's Eye Diamond: old damage does not count, challenge damage does", async () => {
        g.board(TOUGH, g.me, { damage: 2 });
        expect(await loreFromUsing("Devil's Eye Diamond")).toBe(0);
        await g.challenge(g.board(TOUGH), g.board(WEAK, g.opp, { exerted: true }));
        expect(await loreFromUsing("Devil's Eye Diamond")).toBe(1);
    });

    it('John Silver: damage moved onto an opposing character counts', async () => {
        const silver = g.hand(SILVER);
        const mine = g.board(TOUGH, g.me, { damage: 1 });
        const theirs = g.board(TOUGH, g.opp);
        g.prefer.add(mine.instanceId).add(theirs.instanceId);
        await g.play('Belle - Untrained Mystic');
        expect(theirs.damage).toBe(1);
        expect(g.cost(silver)).toBe(6);
    });
});

describe('damage removed this turn', () => {
    it("Julieta's Arepas: from any character, only if damage came off, only by me", async () => {
        await g.play('Healing Glow', g.board(TOUGH));
        expect(await loreFromUsing("Julieta's Arepas")).toBe(0);
        await g.play('Healing Glow', g.board(TOUGH, g.opp, { damage: 2 }));
        expect(await loreFromUsing("Julieta's Arepas")).toBe(1);
        await g.pass();
        await g.play('Healing Glow', g.board(TOUGH, g.me, { damage: 2 }));
        const before = g.me.lore;
        const arepas = g.board("Julieta's Arepas");
        // Not my turn, so resolve the ability directly.
        await (g.h.turnManager as any).resolveEffect(g.me, arepas.parsedEffects!.find((e: any) => e.gate), arepas);
        expect(g.me.lore).toBe(before);
    });

    it('Isabela Madrigal: from one of MY characters', async () => {
        const lore = async () => {
            const before = g.me.lore;
            await g.play('Isabela Madrigal - Such a Lovely Voice');
            return g.me.lore - before;
        };
        await g.play('Healing Glow', g.board(TOUGH, g.opp, { damage: 2 }));
        expect(await lore()).toBe(0);
        await g.play('Healing Glow', g.board(TOUGH, g.me, { damage: 2 }));
        expect(await lore()).toBe(1);
    });
});

describe('questing and challenging', () => {
    it('Fflewddur Fflam: a character of mine quested', async () => {
        const drawn = async () => {
            const before = g.me.deck.length;
            await g.play('Fflewddur Fflam - Luckless Bard');
            return before - g.me.deck.length;
        };
        expect(await drawn()).toBe(0);
        await g.quest(g.board(TOUGH));
        expect(await drawn()).toBe(1);
        await g.pass();
        await g.quest(g.board(TOUGH, g.opp));
        await g.pass();
        expect(await drawn()).toBe(0);
    });

    it('Isabela Madrigal - Golden Child: +3 lore only if she quests first', async () => {
        const isabela = g.board('Isabela Madrigal - Golden Child');
        const lore = () => g.h.turnManager.abilitySystem.getModifiedStat(isabela, 'lore');
        expect(lore()).toBe(4);
        await g.quest(g.board(TOUGH));
        expect(lore()).toBe(1);
    });

    it('Fa Zhou: exactly the second challenge', async () => {
        g.board('Fa Zhou - War Hero');
        const loreFromChallenge = async () => {
            const before = g.me.lore;
            await g.challenge(g.board(TOUGH), g.board(WEAK, g.opp, { exerted: true }));
            return g.me.lore - before;
        };
        expect(await loreFromChallenge()).toBe(0);
        expect(await loreFromChallenge()).toBe(3);
        expect(await loreFromChallenge()).toBe(0);
    });

    it("Mother's Necklace: triggers only when none of my characters challenged", async () => {
        const granted = async (challengeFirst: boolean) => {
            g = await Game.start();
            g.board("Mother's Necklace");
            const mine = g.board(VANILLA);
            if (challengeFirst) await g.challenge(mine, g.board(WEAK, g.opp, { exerted: true }));
            await g.pass();
            return g.h.game.state.activeEffects.length;
        };
        expect(await granted(true)).toBe(0);
        expect(await granted(false)).toBeGreaterThan(0);
    });
});

describe('which turn it is', () => {
    it.each([
        'Angel - Siren Singer', 'Christopher Robin - Joining the Fun', 'White Rabbit - Late Again',
        'Liquidator - Iced Over', 'Splatter Phoenix - Rejected Artist', 'Judy Hopps - Snowball Patrol',
    ])("%s: cheaper only on the second player's first turn", async name => {
        const mine = g.hand(name);
        const theirs = g.hand(name, g.opp);
        expect(g.cost(mine, g.me)).toBe(2);
        expect(g.cost(theirs, g.opp)).toBe(2);
        await g.pass();
        expect(g.cost(mine, g.me)).toBe(2);
        expect(g.cost(theirs, g.opp)).toBe(1);
        await g.pass();
        expect(g.cost(mine, g.me)).toBe(2);
        await g.pass();
        expect(g.cost(theirs, g.opp)).toBe(2);
    });
});

it('Basil: used Shift to play him', async () => {
    const BASIL = 'Basil - Great Mouse Detective';
    expect(gateHolds(await g.play(BASIL))).toBe(false);
    const basil = await g.play(BASIL, undefined, { shiftOnto: g.board(BASIL) });
    expect(gateHolds(basil)).toBe(true);
    await g.play(BASIL);
    expect(gateHolds(basil)).toBe(true);
});
