import { describe, it, expect } from 'vitest';
import { ZoneType } from '../../../engine/models';
import { Game, VANILLA } from './turn-history-game';

/**
 * Conditions about what an ability just did, played through the real engine: each card pays out
 * when its condition is met and does not when it is unmet.
 */

const ALADDIN = 'Aladdin - Fearless Navigator'; // 2/3
const VILLAIN = 'Scar - Fiery Usurper'; // 5/3
const PRINCESS = 'Minnie Mouse - Beloved Princess'; // 2/3
const PIRATE = 'Mr. Smee - Loyal First Mate';
const ILLUSION = 'Abu - Cheeky Phantasm';
const TOD = 'Tod - All Alone';
const KEVIN = 'Kevin - Flightless Bird';
const ITEM = 'Dinglehopper';
const ACTION = 'Dragon Fire';
const LOCATION = 'Agrabah - Marketplace';

const top = (g: Game, name: string, player = g.me) => g.add(player, name, ZoneType.Deck);
const topOf = (player: any) => player.deck[player.deck.length - 1];
const putCardUnder = (card: any) => { card.meta.cardsUnder = card.cardsUnder = [{ instanceId: 'under' }]; };
const settle = () => new Promise(resolve => setTimeout(resolve, 10));

describe('"If X is chosen, … instead" gives one amount, never both', () => {
    /** Strength gained by `target` when the item's ability picks it. */
    async function gain(item: string, target: string) {
        const g = await Game.start();
        const source = g.board(item);
        const card = g.board(target);
        const before = card.strength!;
        await g.use(source, card);
        return card.strength! - before;
    }

    it('Stolen Scimitar: +1, or +2 for Aladdin', async () => {
        expect(await gain('Stolen Scimitar', VANILLA)).toBe(1);
        expect(await gain('Stolen Scimitar', ALADDIN)).toBe(2);
    });

    it('Stolen Scimitar: wears off at the end of the turn', async () => {
        const g = await Game.start();
        const [scimitar, card] = [g.board('Stolen Scimitar'), g.board(ALADDIN)];
        await g.use(scimitar, card);
        await g.pass();
        expect(card.strength).toBe(2);
    });

    it('Potion of Might: +3, or +4 for a Villain', async () => {
        expect(await gain('Potion of Might', VANILLA)).toBe(3);
        expect(await gain('Potion of Might', VILLAIN)).toBe(4);
    });

    it('Panic - Underworld Imp: +2, or +4 for Pain', async () => {
        for (const [target, expected] of [[VANILLA, 2], ['Pain - Immortal Sidekick', 4]] as const) {
            const g = await Game.start();
            const card = g.board(target);
            const before = card.strength!;
            await g.play('Panic - Underworld Imp', card);
            expect(card.strength! - before, target).toBe(expected);
        }
    });

    it("Darkwing's Chair Set: heals 2, or 4 from Darkwing Duck", async () => {
        for (const [target, left] of [[VANILLA, 2], ['Darkwing Duck - Darkwarrior', 0]] as const) {
            const g = await Game.start();
            const card = g.board(target, g.me, { damage: 4 });
            await g.use(g.board("Darkwing's Chair Set"), card);
            expect(card.damage, target).toBe(left);
        }
    });
});

describe('"If there\'s a card under that character"', () => {
    it("Hana's Inkcaster: Resist +1 only with a card under it, until your next turn", async () => {
        for (const under of [false, true]) {
            const g = await Game.start();
            const card = g.board(VANILLA, g.me, { damage: 3 });
            if (under) putCardUnder(card);
            await g.use(g.board("Hana's Inkcaster"), card);
            expect(card.damage).toBe(1);

            await g.pass();
            g.h.turnManager.recalculateEffects();
            g.h.turnManager.applyDamage(g.me, card, 2);
            expect(card.damage, `card under: ${under}`).toBe(under ? 2 : 3);

            await g.pass();
            g.h.turnManager.recalculateEffects();
            const before = card.damage;
            g.h.turnManager.applyDamage(g.me, card, 1);
            expect(card.damage - before).toBe(1);
        }
    });
});

describe('"If that card is …" after returning a card from your discard', () => {
    async function play(name: string, returned: string) {
        const g = await Game.start();
        const card = g.add(g.me, returned, ZoneType.Discard);
        g.add(g.opp, PRINCESS, ZoneType.Discard);
        await g.play(name);
        return { g, card };
    }

    it('Wreck-It Ralph - Admiral Underpants: 2 lore for a Princess', async () => {
        const other = await play('Wreck-It Ralph - Admiral Underpants', VANILLA);
        expect(other.card.zone).toBe(ZoneType.Hand);
        expect(other.g.me.lore).toBe(0);
        const princess = await play('Wreck-It Ralph - Admiral Underpants', PRINCESS);
        expect(princess.card.zone).toBe(ZoneType.Hand);
        expect(princess.g.me.lore).toBe(2);
    });

    it('Widow Tweed - Kindly Soul: plays only Tod', async () => {
        expect((await play('Widow Tweed - Kindly Soul', VANILLA)).card.zone).toBe(ZoneType.Hand);
        const { g, card } = await play('Widow Tweed - Kindly Soul', TOD);
        expect(card.zone).toBe(ZoneType.Play);
        expect(g.me.inkwell.filter((c: any) => !c.ready)).toHaveLength(6); // Widow Tweed's own cost
    });

    it('Widow Tweed - Kindly Soul: Tod stays in hand if you decline', async () => {
        const g = await Game.start();
        const tod = g.add(g.me, TOD, ZoneType.Discard);
        g.prefer.add('no');
        await g.play('Widow Tweed - Kindly Soul');
        expect(tod.zone).toBe(ZoneType.Hand);
    });
});

describe('"If you removed damage this way"', () => {
    it('Julieta Madrigal - Excellent Cook: draws only if damage came off', async () => {
        for (const damage of [0, 1]) {
            const g = await Game.start();
            const card = g.board(VANILLA, g.me, { damage });
            await g.play('Julieta Madrigal - Excellent Cook', card);
            expect(card.damage).toBe(0);
            expect(g.me.hand).toHaveLength(damage ? 1 : 0);
        }
    });

    it('Antonio Madrigal - Animal Doctor: inks only if damage came off', async () => {
        for (const damage of [0, 1]) {
            const g = await Game.start();
            const card = g.board(VANILLA, g.me, { damage });
            const ink = g.me.inkwell.length;
            await g.play('Antonio Madrigal - Animal Doctor', card);
            expect(g.me.inkwell.length - ink).toBe(damage ? 1 : 0);
        }
    });

    it('Antonio Madrigal - Animal Doctor: cannot heal an opposing character', async () => {
        const g = await Game.start();
        const theirs = g.board(VANILLA, g.opp, { damage: 2 });
        const ink = g.me.inkwell.length;
        await g.play('Antonio Madrigal - Animal Doctor');
        expect(theirs.damage).toBe(2);
        expect(g.me.inkwell).toHaveLength(ink);
    });
});

describe('Maurice - Unconventional Inventor', () => {
    async function play(item?: string, decline = false) {
        const g = await Game.start();
        const weak = g.board(PRINCESS, g.opp);
        const strong = g.board(VANILLA, g.opp);
        const theirItem = g.board(ITEM, g.opp);
        if (item) g.board(item);
        if (decline) g.prefer.add('no');
        await g.play('Maurice - Unconventional Inventor');
        expect(strong.zone).toBe(ZoneType.Play);
        expect(theirItem.zone).toBe(ZoneType.Play);
        return { drew: g.me.hand.length, banished: weak.zone === ZoneType.Discard };
    }

    it("banishes a character only if the item was Maurice's Machine", async () => {
        expect(await play(ITEM)).toEqual({ drew: 1, banished: false });
        expect(await play("Maurice's Machine")).toEqual({ drew: 1, banished: true });
    });

    it('does nothing without banishing an item', async () => {
        expect(await play()).toEqual({ drew: 0, banished: false });
        expect(await play("Maurice's Machine", true)).toEqual({ drew: 0, banished: false });
    });
});

describe('"If you discarded …"', () => {
    /** Quest with `name`, discarding `discarded`. */
    async function quest(name: string, discarded: string, decline = false) {
        const g = await Game.start();
        const card = g.hand(discarded);
        const target = g.board(VANILLA, g.opp);
        for (const id of [card.instanceId, target.instanceId]) g.prefer.add(id);
        if (decline) g.prefer.add('no');
        await g.quest(g.board(name));
        return { g, card, target };
    }

    it('Kakamora - Pirate Chief: 1 damage, or 3 for a Pirate', async () => {
        expect((await quest('Kakamora - Pirate Chief', PRINCESS)).target.damage).toBe(1);
        expect((await quest('Kakamora - Pirate Chief', PIRATE)).target.damage).toBe(3);
    });

    it('Kakamora - Pirate Chief: no damage if you decline', async () => {
        const { card, target } = await quest('Kakamora - Pirate Chief', PIRATE, true);
        expect(card.zone).toBe(ZoneType.Hand);
        expect(target.damage).toBe(0);
    });

    it('Jafar - High Sultan of Lorcana: plays only an Illusion', async () => {
        expect((await quest('Jafar - High Sultan of Lorcana', PRINCESS)).card.zone).toBe(ZoneType.Discard);
        const { g, card } = await quest('Jafar - High Sultan of Lorcana', ILLUSION);
        expect(card.zone).toBe(ZoneType.Play);
        expect(g.me.inkwell.every((c: any) => c.ready)).toBe(true);
    });
});

describe('The Queen - Jealous Beauty', () => {
    async function use(...discard: string[]) {
        const g = await Game.start();
        const cards = discard.map(name => g.add(g.opp, name, ZoneType.Discard));
        await g.use(g.board('The Queen - Jealous Beauty'));
        return { lore: g.me.lore, moved: g.opp.deck.filter((c: any) => cards.includes(c)).length };
    }

    it('gains 3 lore, or 4 (not 7) if a Princess was moved', async () => {
        expect(await use(VANILLA, ITEM, ACTION)).toEqual({ lore: 3, moved: 3 });
        expect(await use(VANILLA, PRINCESS, ACTION)).toEqual({ lore: 4, moved: 3 });
    });

    it('ignores a Princess left in the discard, and needs 3 cards', async () => {
        expect(await use(VANILLA, ITEM, ACTION, PRINCESS)).toEqual({ lore: 3, moved: 3 });
        expect((await use(VANILLA, PRINCESS)).lore).toBe(0);
    });
});

describe('Charles Muntz - Obsessive Explorer', () => {
    async function quest(topCard: string, prefer: string[] = []) {
        const g = await Game.start();
        const muntz = g.board('Charles Muntz - Obsessive Explorer');
        const card = top(g, topCard);
        prefer.forEach(id => g.prefer.add(id));
        await g.quest(muntz);
        return { g, card, bonus: g.me.lore - muntz.lore! };
    }

    it('gains 3 lore only for Kevin', async () => {
        const kevin = await quest(KEVIN);
        expect(kevin.bonus).toBe(3);
        expect(kevin.card.zone).toBe(ZoneType.Hand);
        const other = await quest(VANILLA, ['bottom']);
        expect(other.bonus).toBe(0);
        expect(other.g.me.deck[0]).toBe(other.card);
        expect(other.g.me.hand).toHaveLength(0);
    });

    it('puts a declined Kevin on the top or the bottom', async () => {
        const { g, card, bonus } = await quest(KEVIN, ['no', 'bottom']);
        expect(bonus).toBe(0);
        expect(g.me.deck[0]).toBe(card);
    });
});

describe('Fairy Godmother - Magical Benefactor', () => {
    async function boost(topCard: string, victim = true) {
        const g = await Game.start();
        const godmother = g.board('Fairy Godmother - Magical Benefactor');
        const target = victim ? g.board(VANILLA, g.opp) : undefined;
        const card = top(g, topCard, g.opp);
        const mine = topOf(g.me);
        await g.use(godmother);
        await settle();
        expect(godmother.meta!.cardsUnder).toEqual([mine]);
        return { g, card, target };
    }

    it('lets their player play a character or item, and bottoms anything else', async () => {
        for (const name of [PRINCESS, ITEM]) {
            const { g, card, target } = await boost(name);
            expect(target!.zone).toBe(ZoneType.Discard);
            expect(g.opp.play).toContain(card);
        }
        const { g, card, target } = await boost(ACTION);
        expect(target!.zone).toBe(ZoneType.Discard);
        expect(g.opp.deck[0]).toBe(card);
    });

    it('reveals nothing when nobody was banished', async () => {
        const { g, card } = await boost(PRINCESS, false);
        expect(topOf(g.opp)).toBe(card);
    });
});

describe('Jack-Jack Parr - Incredible Potential', () => {
    async function startTurn(topCard: string, decline = false) {
        const g = await Game.start();
        const jack = g.board('Jack-Jack Parr - Incredible Potential');
        const victim = g.board(VANILLA, g.opp);
        await g.pass();
        // Two copies: set-phase does not wait for start-of-turn triggers, so the turn's draw comes first.
        const card = top(g, topCard);
        top(g, topCard);
        const base = { strength: jack.strength!, lore: jack.lore! };
        g.prefer.add(victim.instanceId);
        if (decline) g.prefer.add('no');
        await g.pass();
        await settle();
        return {
            milled: card.zone === ZoneType.Discard,
            strength: jack.strength! - base.strength,
            lore: jack.lore! - base.lore,
            banished: victim.zone === ZoneType.Discard,
        };
    }

    it('gives the one reward that matches the card type', async () => {
        const nothing = { milled: true, strength: 0, lore: 0, banished: false };
        expect(await startTurn(PRINCESS)).toEqual({ ...nothing, strength: 2 });
        expect(await startTurn(ACTION)).toEqual({ ...nothing, lore: 2 });
        expect(await startTurn(ITEM)).toEqual({ ...nothing, lore: 2 });
        expect(await startTurn(LOCATION)).toEqual({ ...nothing, banished: true });
    });

    it('gives nothing if you decline', async () => {
        expect(await startTurn(PRINCESS, true)).toEqual({ milled: false, strength: 0, lore: 0, banished: false });
    });
});

describe('Hand limits at the end of a turn', () => {
    /** End `turns` turns, starting with mine, with the given hand sizes. */
    async function handsAfter(name: string, mine: number, theirs: number, turns: number) {
        const g = await Game.start();
        g.board(name);
        for (let i = 0; i < mine; i++) g.hand(PRINCESS);
        for (let i = 0; i < theirs; i++) g.hand(PRINCESS, g.opp);
        for (let i = 0; i < turns; i++) { await g.pass(); await settle(); }
        return { mine: g.me.hand.length, theirs: g.opp.hand.length };
    }

    it("Prince John's Mirror: opponents discard to 3, on their own turn only", async () => {
        // The opponent draws 1 at the start of their turn, and I draw 1 at the start of mine.
        expect(await handsAfter("Prince John's Mirror", 5, 5, 1)).toEqual({ mine: 5, theirs: 6 });
        expect(await handsAfter("Prince John's Mirror", 5, 5, 2)).toEqual({ mine: 6, theirs: 3 });
        expect(await handsAfter("Prince John's Mirror", 5, 1, 2)).toEqual({ mine: 6, theirs: 2 });
    });

    it('Goliath - Clan Leader: whoever ends their turn goes to 2', async () => {
        expect(await handsAfter('Goliath - Clan Leader', 5, 5, 1)).toEqual({ mine: 2, theirs: 6 });
        expect(await handsAfter('Goliath - Clan Leader', 0, 5, 1)).toEqual({ mine: 2, theirs: 6 });
        expect(await handsAfter('Goliath - Clan Leader', 2, 5, 2)).toEqual({ mine: 3, theirs: 2 });
    });

    it('lets the player choose what to discard', async () => {
        const g = await Game.start();
        g.board('Goliath - Clan Leader');
        const cards = [1, 2, 3].map(() => g.hand(PRINCESS));
        g.prefer.add(cards[1].instanceId);
        await g.pass();
        await settle();
        expect(g.me.hand).toEqual([cards[0], cards[2]]);
    });
});

describe('Merlin - Completing His Research', () => {
    it('draws 2 when banished in a challenge only if he had a card under him', async () => {
        for (const under of [false, true]) {
            const g = await Game.start();
            const attacker = g.board(VANILLA, g.opp);
            await g.pass();
            const merlin = g.board('Merlin - Completing His Research', g.me, { exerted: true });
            if (under) putCardUnder(merlin);
            await g.challenge(attacker, merlin);
            await settle();
            expect(merlin.zone).toBe(ZoneType.Discard);
            expect(g.me.hand).toHaveLength(under ? 2 : 0);
        }
    });
});
