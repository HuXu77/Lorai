import { beforeEach, describe, expect, it } from 'vitest';
import { CardInstance, ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Who an effect may choose, how often an ability works, and what characters with Singer are for. Every card is played. */

const PLAIN = 'Magic Broom - Lively Sweeper'; // 2 ¤, 4 ⛉, no abilities
const SINGER = 'Ariel - Spectacular Singer'; // Singer 5, 3 ⛉
const SONG = 'A Very Merry Unbirthday'; // cost 1
const ACTION = 'Smash';
const PLACE = 'Never Land - Mermaid Lagoon'; // 4 ⛉

let g: Game;
beforeEach(async () => { g = await Game.start(); });

/** Answer yes to questions, and these cards to everything else, as many of them as are offered. */
const pick = (...cards: CardInstance[]) => {
    g.answer = choice => {
        const offered = (choice.options ?? []).map((o: any) => o.id);
        const ids = cards.map(card => card.instanceId).filter(id => offered.includes(id)).slice(0, choice.max ?? 1);
        return ids.length > 0 ? ids : offered.includes('yes') ? ['yes'] : undefined;
    };
};
const decline = () => { g.answer = choice => (choice.options ?? []).some((o: any) => o.id === 'no') ? ['no'] : []; };
const has = (card: CardInstance, keyword: string) => g.h.turnManager.abilitySystem.hasKeyword(card, keyword);
const lore = (card: CardInstance) => g.h.turnManager.abilitySystem.getModifiedStat(card, 'lore') - card.baseLore!;
const zones = (...cards: CardInstance[]) => cards.map(card => card.zone);
const { Play, Discard } = ZoneType;

describe('Singer', () => {
    it('Ancestral Guitar: Singer and +2 cost to sing, this turn', async () => {
        const guitar = await g.play('Ancestral Guitar');
        expect(g.me.hand).toHaveLength(1);
        const [singer, other] = [g.board(PLAIN), g.board(PLAIN)];
        const value = (card: CardInstance) => g.h.turnManager.getSingingValue(card);
        const before = value(singer);
        await g.use(guitar, singer);
        expect([value(singer), value(other)]).toEqual([before + 2, before]);
        expect([has(singer, 'Singer'), has(other, 'Singer')]).toEqual([true, false]);
        await g.pass();
        expect([value(singer), has(singer, 'Singer')]).toEqual([before, false]);
    });

    it('Ernesto de la Cruz - Ruthless Musician banishes only a character with Singer', async () => {
        const [singer, plain] = [g.board(SINGER, g.opp), g.board(PLAIN, g.opp)];
        pick(plain, singer);
        await g.play('Ernesto de la Cruz - Ruthless Musician');
        expect(zones(singer, plain)).toEqual([Discard, Play]);
    });

    it('Ernesto may banish nobody', async () => {
        const singer = g.board(SINGER, g.opp);
        decline();
        await g.play('Ernesto de la Cruz - Ruthless Musician');
        expect(zones(singer)).toEqual([Play]);
    });

    describe('Lady Tremaine - Scornful Snob', () => {
        it('takes 1 damage for a card, for one song a turn', async () => {
            const lady = g.board('Lady Tremaine - Scornful Snob');
            await g.play(ACTION, g.board(PLAIN, g.opp));
            expect(lady.damage).toBe(0);
            pick();
            await g.play(SONG);
            await g.play(SONG);
            expect([lady.damage, g.me.hand.length]).toEqual([1, 1]);
        });
        it('need not', async () => {
            const lady = g.board('Lady Tremaine - Scornful Snob');
            decline();
            await g.play(SONG);
            expect([lady.damage, g.me.hand.length]).toEqual([0, 0]);
        });
        it('opposing characters with Singer enter play with 1 damage', async () => {
            const lady = g.board('Lady Tremaine - Scornful Snob');
            expect((await g.play(SINGER)).damage).toBe(0); // her own player's
            await g.pass();
            expect((await g.play(SINGER)).damage).toBe(1);
            expect((await g.play(PLAIN)).damage).toBe(0);
            await g.play('Dragon Fire', lady);
            expect((await g.play(SINGER)).damage).toBe(0);
        });
        it('banishes one with 1 ⛉', async () => {
            g.board('Lady Tremaine - Scornful Snob');
            await g.pass();
            expect((await g.play('Héctor Rivera - Street Musician')).zone).toBe(Discard);
        });
    });
});

describe('once a turn, and counted', () => {
    it('Goliath - Transformed Warrior moves up to 2 damage for a card, once a turn', async () => {
        const goliath = g.board('Goliath - Transformed Warrior', g.me, { damage: 3 });
        const [theirs, mine] = [g.board(PLAIN, g.opp), g.board(PLAIN)];
        const [first, second] = [g.hand(PLAIN), g.hand(PLAIN)];
        pick(mine, theirs, first);
        await g.use(goliath);
        expect([goliath.damage, theirs.damage, mine.damage]).toEqual([1, 2, 0]);
        expect(zones(first, second)).toEqual([Discard, ZoneType.Hand]);
        await expect(g.use(goliath)).rejects.toThrow();
    });

    it('Goliath moves nothing without a card to discard', async () => {
        const goliath = g.board('Goliath - Transformed Warrior', g.me, { damage: 3 });
        const theirs = g.board(PLAIN, g.opp);
        await g.use(goliath).catch(() => {});
        expect([goliath.damage, theirs.damage]).toEqual([3, 0]);
    });

    it('Goliath readies only with fewer than 3 cards in hand', async () => {
        const goliath = g.board('Goliath - Transformed Warrior', g.me, { exerted: true });
        for (let i = 0; i < 3; i++) g.hand(PLAIN);
        await g.pass(); await g.pass();
        expect(goliath.ready).toBe(false);
        g.me.hand.splice(0, 3);
        await g.pass(); await g.pass();
        expect(goliath.ready).toBe(true);
    });

    it('Belle - Exceptional Writer gains 3 lore for the third action of the turn only', async () => {
        g.board('Belle - Exceptional Writer');
        const gained: number[] = [];
        for (let i = 0; i < 4; i++) {
            const before = g.me.lore;
            await g.play(SONG);
            if (i === 1) await g.play(PLAIN); // not an action
            gained.push(g.me.lore - before);
        }
        expect(gained).toEqual([0, 0, 3, 0]);
        await g.pass(); await g.pass();
        const before = g.me.lore;
        await g.play(SONG);
        expect(g.me.lore).toBe(before);
    });

    it('Belle pays 2 less for the next action this turn when she exerts', async () => {
        const belle = g.board('Belle - Exceptional Writer');
        const action = g.hand(ACTION);
        await g.quest(belle);
        expect(g.cost(action)).toBe(1);
        await g.play(ACTION, g.board(VANILLA, g.opp));
        expect(g.cost(action)).toBe(3);
    });
});

describe('targets', () => {
    it.each([1, 2, 3])('Lionheart - Incumbent Mayor: +1 ◊ this turn for up to 2 characters (%i wanted)', async wanted => {
        const cards = [g.board(PLAIN), g.board(PLAIN), g.board(PLAIN)];
        pick(...cards.slice(0, wanted));
        await g.play('Lionheart - Incumbent Mayor');
        expect(cards.map(lore)).toEqual([1, wanted > 1 ? 1 : 0, 0]);
        await g.pass();
        expect(cards.map(lore)).toEqual([0, 0, 0]);
    });

    it('Lionheart - Cleaning Up the City heals a character or a location', async () => {
        const lionheart = g.board('Lionheart - Cleaning Up the City');
        const [place, hurt] = [g.board(PLACE, g.me, { damage: 3 }), g.board(PLAIN, g.me, { damage: 3 })];
        await g.use(lionheart, place);
        expect([place.damage, hurt.damage]).toEqual([0, 3]);
        await g.use(lionheart, hurt);
        expect(hurt.damage).toBe(0);
    });

    describe('Hiro Hamada - Versatile Inventor', () => {
        it('pays 1 ⬡ to give Evasive until the start of your next turn', async () => {
            const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
            pick(theirs, mine);
            const ready = () => g.me.inkwell.filter((card: CardInstance) => card.ready).length;
            const before = ready();
            await g.play('Hiro Hamada - Versatile Inventor');
            expect(before - ready()).toBe(3); // 2 for him
            await g.pass();
            expect([has(mine, 'Evasive'), has(theirs, 'Evasive')]).toEqual([true, false]);
            await g.pass();
            expect(has(mine, 'Evasive')).toBe(false);
        });
        it('may decline', async () => {
            const mine = g.board(PLAIN);
            decline();
            await g.play('Hiro Hamada - Versatile Inventor');
            expect(has(mine, 'Evasive')).toBe(false);
        });
    });

    it('Celia Mae - Friendly Receptionist readies only yours, which then can neither quest nor challenge', async () => {
        const [mine, theirs] = [g.board(PLAIN, g.me, { exerted: true }), g.board(PLAIN, g.opp, { exerted: true })];
        pick(theirs, mine);
        await g.play('Celia Mae - Friendly Receptionist');
        expect([mine.ready, theirs.ready]).toEqual([true, false]);
        expect(g.h.turnManager.canChallenge(mine, theirs)).toBe(false);
        await expect(g.quest(mine)).rejects.toThrow();
    });

    it('Mulan - Martial Arts Master gives +2 ¤ and the ability to the chosen character, this turn', async () => {
        const [fighter, other] = [g.board(PLAIN), g.board(PLAIN)];
        const targets = [1, 2, 3].map(() => g.board(PLAIN, g.opp, { exerted: true }));
        const mulan = g.board('Mulan - Martial Arts Master');
        await g.play('Mulan - Martial Arts Master', fighter);
        expect([fighter.strength, other.strength]).toEqual([4, 2]);
        await g.challenge(other, targets[0]);
        await g.challenge(mulan, targets[1]);
        expect(g.me.hand).toHaveLength(0);
        await g.challenge(fighter, targets[2]);
        expect(g.me.hand).toHaveLength(1);
    });

    it('Mulan: it ends with the turn', async () => {
        const fighter = g.board(VANILLA); // 5 ¤
        const target = g.board(PLAIN, g.opp);
        await g.play('Mulan - Martial Arts Master', fighter);
        expect(fighter.strength).toBe(7);
        await g.pass(); await g.pass();
        target.ready = false;
        const cards = g.me.hand.length;
        await g.challenge(fighter, target);
        expect([fighter.strength, g.me.hand.length]).toEqual([5, cards]);
    });

    it('Mulan gives Rush this turn when she quests', async () => {
        const mulan = g.board('Mulan - Martial Arts Master');
        const target = g.board(PLAIN, g.opp, { exerted: true });
        const drying = await g.play(PLAIN);
        expect(g.h.turnManager.canChallenge(drying, target)).toBe(false);
        g.prefer.add(drying.instanceId);
        await g.quest(mulan);
        expect(g.h.turnManager.canChallenge(drying, target)).toBe(true);
    });

    it("Chief Bogo - Police Commissioner: the chosen character can't challenge until the start of your next turn", async () => {
        const bogo = g.board('Chief Bogo - Police Commissioner');
        const mine = g.board(PLAIN, g.me, { exerted: true });
        const [stopped, other] = [g.board(PLAIN, g.opp), g.board(PLAIN, g.opp)];
        await g.use(bogo, stopped);
        await g.pass();
        expect([stopped, other].map(card => g.h.turnManager.canChallenge(card, mine))).toEqual([false, true]);
        await g.pass(); await g.pass();
        mine.ready = false;
        expect(g.h.turnManager.canChallenge(stopped, mine)).toBe(true);
    });

    describe("If She Doesn't Scare You", () => {
        it('banishes one of yours, then any character', async () => {
            const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
            pick(theirs, mine);
            await g.play("If She Doesn't Scare You");
            expect(zones(mine, theirs)).toEqual([Discard, Discard]);
        });
        it('does nothing without one of yours', async () => {
            const theirs = g.board(PLAIN, g.opp);
            pick(theirs);
            await g.play("If She Doesn't Scare You");
            expect(zones(theirs)).toEqual([Play]);
        });
    });

    describe('Chemical Reaction', () => {
        it('draws, and an item of yours costs the opponent a card', async () => {
            const [mine, theirs] = [g.board('Lantern'), g.board('Lantern', g.opp)];
            const [kept, given] = [g.hand(PLAIN, g.opp), g.hand(PLAIN, g.opp)];
            pick(theirs, mine, given);
            await g.play('Chemical Reaction');
            expect(zones(mine, theirs, kept, given)).toEqual([Discard, Play, ZoneType.Hand, Discard]);
            expect(g.me.hand).toHaveLength(1);
        });
        it('only draws if you keep your items', async () => {
            const [mine, card] = [g.board('Lantern'), g.hand(PLAIN, g.opp)];
            decline();
            await g.play('Chemical Reaction');
            expect(zones(mine, card)).toEqual([Play, ZoneType.Hand]);
            expect(g.me.hand).toHaveLength(1);
        });
    });

    it('Air Drop deals 5 damage to a character that has damage already, else 3', async () => {
        const BIG = 'Hades - Infernal Schemer'; // 6 ⛉
        const [whole, hurt] = [0, 1].map(damage => g.board(BIG, g.opp, { damage }));
        await g.play('Air Drop', whole);
        await g.play('Air Drop', hurt);
        expect([whole.damage, whole.zone, hurt.zone]).toEqual([3, Play, Discard]);
    });

    it('Flippant Taunt: Reckless for an opposing character until the start of your next turn', async () => {
        const [mine, chosen, other] = [g.board(PLAIN, g.me, { exerted: true }), g.board(PLAIN, g.opp), g.board(PLAIN, g.opp)];
        pick(mine, chosen);
        await g.play('Flippant Taunt');
        expect([mine, chosen, other].map(card => has(card, 'Reckless'))).toEqual([false, true, false]);
        await g.pass();
        await expect(g.quest(chosen)).rejects.toThrow();
        // With one opponent it can challenge yours, and must
        expect(g.h.turnManager.canChallenge(chosen, mine)).toBe(true);
        await g.challenge(chosen, mine);
        await g.pass();
        expect(has(chosen, 'Reckless')).toBe(false);
    });
});
