import { describe, it, expect } from 'vitest';
import { Game } from './turn-history-game';
import { HeuristicBot } from '../../../ai/heuristic-bot';
import { ActionType, CardInstance, ZoneType } from '../../../engine/models';

/** Cards the engine read only in part. */

const PLAIN = 'Triton - The Sea King'; // 5 ¤, 9 ⛉

const offers = (g: Game, card: CardInstance, type: ActionType) =>
    g.h.turnManager.getValidActions(g.active.id).some(a => a.type === type && a.cardId === card.instanceId);

describe('Whole texts of actions that were read in part', () => {
    it.each(['Bestow a Gift', 'Making Magic'])('%s moves the damage', async name => {
        const g = await Game.start();
        const mine = g.board(PLAIN, g.me, { damage: 2 });
        const theirs = g.board(PLAIN, g.opp);
        g.prefer.add(mine.instanceId).add(theirs.instanceId);
        await g.play(name);
        expect([mine.damage, theirs.damage]).toEqual([1, 1]);
        expect(g.me.hand).toHaveLength(name === 'Making Magic' ? 1 : 0);
    });

    it.each([['Heal What Has Been Hurt', 3], ['Healing Touch', 2]])('%s heals once and draws', async (name, left) => {
        const g = await Game.start();
        const mine = g.board(PLAIN, g.me, { damage: 6 });
        await g.play(name, mine);
        expect(mine.damage).toBe(left);
        expect(g.me.hand).toHaveLength(1);
    });

    it('Try Everything readies the healed character, which can then neither quest nor challenge', async () => {
        const g = await Game.start();
        const mine = g.board(PLAIN, g.me, { damage: 6, exerted: true });
        g.board(PLAIN, g.opp, { exerted: true });
        await g.play('Try Everything', mine);
        expect([mine.damage, mine.ready]).toEqual([3, true]);
        expect(offers(g, mine, ActionType.Quest)).toBe(false);
        expect(offers(g, mine, ActionType.Challenge)).toBe(false);
    });
});

describe('The 2.10 list', () => {
    it('Figaro - Tuxedo Cat: opposing items enter play exerted, nothing else does', async () => {
        const g = await Game.start();
        g.board('Figaro - Tuxedo Cat', g.opp);
        expect((await g.play('Dinglehopper')).ready).toBe(false);
        expect((await g.play(PLAIN)).ready).toBe(true);
    });

    it("We Don't Talk About Bruno: one character, and its player discards", async () => {
        const g = await Game.start();
        const [a, b] = [g.board(PLAIN, g.opp), g.board(PLAIN, g.opp)];
        await g.play("We Don't Talk About Bruno", a);
        expect(g.opp.play).toEqual([b]);
        expect(g.opp.discard.length + g.opp.hand.length).toBe(1);
        expect(g.opp.discard).toHaveLength(1);
    });

    it.each([false, true])('Launchpad - Trusty Sidekick: discards unless Darkwing Duck is there (%s)', async there => {
        const g = await Game.start();
        const launchpad = g.board('Launchpad - Trusty Sidekick');
        if (there) g.board('Darkwing Duck - Cool Under Pressure');
        await g.use(launchpad);
        expect(g.me.hand).toHaveLength(there ? 1 : 0);
        expect(g.me.discard).toHaveLength(there ? 0 : 1);
    });

    it.each([false, true])('Mystical Rose: Beast +2 ◊ this turn, and moves damage only with Belle (%s)', async belle => {
        const g = await Game.start();
        const rose = g.board('Mystical Rose');
        const beast = g.board('Beast - Wolfsbane', g.me, { damage: 2 });
        if (belle) g.board('Belle - Strange but Special');
        const victim = g.board(PLAIN, g.opp);
        const lore = beast.lore!;
        g.prefer.add(beast.instanceId).add(victim.instanceId);
        await g.use(rose);
        expect(beast.lore).toBe(lore + 2);
        expect([beast.damage, victim.damage]).toEqual(belle ? [0, 2] : [2, 0]);
        await g.pass();
        expect(beast.lore).toBe(lore);
    });
});

describe('Known bugs of the roadmap (2.10)', () => {
    const B = 'Pumbaa - Friendly Warthog', E5 = 'Li Shang - Imperial Captain'; // 5 ⛉ and 5 ¤
    const names = (cards: any[]) => cards.map(c => c.fullName);
    const decline = (g: Game) => { g.answer = choice => (choice.options ?? []).some((o: any) => o.id === 'no') ? ['no'] : choice.min === 0 ? [] : undefined; };

    it.each([[false], [true]])('Genie - Supportive Friend asks before shuffling himself away (declined: %s)', async declined => {
        const g = await Game.start();
        if (declined) decline(g); else g.prefer.add('yes');
        const genie = g.board('Genie - Supportive Friend');
        await g.quest(genie);
        // He may be among the cards he draws
        expect([genie.zone === ZoneType.Play, g.me.hand.length]).toEqual(declined ? [true, 0] : [false, 3]);
    });

    it('Preston Whitmore, Roller Bob and Dormouse can be declined', async () => {
        const g = await Game.start();
        decline(g);
        const theirs = g.board(B, g.opp);
        g.add(g.me, B, ZoneType.Discard); g.add(g.me, B, ZoneType.Discard);
        for (const name of ['Preston Whitmore - Expedition Financier', "Roller Bob - Sid's Toy", 'Dormouse - Easily Agitated']) await g.play(name);
        expect([g.me.discard.length, theirs.damage]).toEqual([2, 0]);
    });

    it('Jessie: only for 2 ⬡ or less paid, and only when you play', async () => {
        const g = await Game.start();
        g.board('Jessie - Lively Cowgirl');
        const theirs = g.board(B, g.opp);
        const before = theirs.strength;
        await g.play(E5);
        expect(theirs.strength).toBe(before);
        await g.play('Dinglehopper');
        expect(theirs.strength).toBe(before - 1);
    });

    it('Bambi - Little Prince goes back only when the opponent plays a character', async () => {
        const g = await Game.start();
        const bambi = g.board('Bambi - Little Prince');
        await g.play(B);
        expect(bambi.zone).toBe(ZoneType.Play);
        await g.pass();
        await g.play(B);
        expect(bambi.zone).toBe(ZoneType.Hand);
    });

    it('Support adds nothing when its ¤ is negative', async () => {
        const g = await Game.start();
        const [helper, helped] = [g.board('Philoctetes - Trainer of Heroes'), g.board(B)];
        g.h.turnManager.game.state.activeEffects.push({ type: 'modify_strength', value: -9, sourceCardId: 'x', targetCardId: helper.instanceId, duration: 'until_end_of_turn' } as any);
        g.h.turnManager.recalculateEffects();
        const before = helped.strength;
        await g.quest(helper);
        expect([helper.strength! < 0, helped.strength]).toEqual([true, before]);
    });

    it('Royal Tantrum banishes any number of your items and draws for each', async () => {
        const g = await Game.start();
        const [a, b, theirs] = [g.board('Dinglehopper'), g.board('Dinglehopper'), g.board('Dinglehopper', g.opp)];
        g.answer = choice => (choice.options ?? []).map((o: any) => o.id).filter((id: string) => id === a.instanceId || id === b.instanceId);
        await g.play('Royal Tantrum');
        expect([a.zone, b.zone, theirs.zone, g.me.hand.length]).toEqual([ZoneType.Discard, ZoneType.Discard, ZoneType.Play, 2]);
    });

    it('The Terror That Flaps in the Night offers only opposing characters', async () => {
        const g = await Game.start();
        const mine = g.board(B); g.board(B, g.opp);
        await g.play('The Terror That Flaps in the Night');
        expect(g.asked.flatMap(c => c.options.map((o: any) => o.id))).not.toContain(mine.instanceId);
    });

    it('Gazelle - Ballad Singer puts a song from your discard on the top of your deck', async () => {
        const g = await Game.start();
        const song = g.add(g.me, 'Part of Your World', ZoneType.Discard);
        await g.play('Gazelle - Ballad Singer');
        expect(g.me.deck.at(-1)?.instanceId).toBe(song.instanceId);
    });

    it('Cinderella - Gentle and Kind heals only a Princess', async () => {
        const g = await Game.start();
        const cinderella = g.board('Cinderella - Gentle and Kind');
        const other = g.board(B, g.me, { damage: 3 });
        const princess = g.board('Moana - Of Motunui', g.me, { damage: 3 });
        g.prefer.add(other.instanceId).add(princess.instanceId);
        await g.use(cinderella);
        expect([other.damage, princess.damage]).toEqual([3, 0]);
    });

    it('The Queen - Mirror Seeker puts the cards back on the top, none on the bottom', async () => {
        const g = await Game.start();
        const seen = [B, E5, 'Dinglehopper'].map(name => g.add(g.me, name, ZoneType.Deck).instanceId);
        await g.quest(g.board('The Queen - Mirror Seeker'));
        expect(g.me.deck.slice(-3).map((c: any) => c.instanceId).sort()).toEqual([...seen].sort());
    });

    it('Zipper - Big Helper adds his ⛉ to another character', async () => {
        const g = await Game.start();
        const [zipper, helped] = [g.board('Zipper - Big Helper'), g.board(B)];
        const before = helped.strength!;
        await g.quest(zipper);
        expect(helped.strength).toBe(before + zipper.willpower!);
    });

    const boost = async (g: Game, card: any) => g.h.turnManager.resolveAction({
        type: ActionType.UseAbility, playerId: g.me.id, cardId: card.instanceId, abilityIndex: card.parsedEffects.findIndex((e: any) => e.keyword === 'boost'),
    } as any);

    it('Donald Duck - Fred Honeywell puts one more under it; Alice takes them all', async () => {
        const g = await Game.start();
        g.prefer.add('yes');
        const alice = g.board('Alice - Well-Read Whisper');
        g.board('Donald Duck - Fred Honeywell');
        await boost(g, alice);
        expect(alice.meta!.cardsUnder).toHaveLength(2);
        await g.quest(alice);
        expect([g.me.hand.length, alice.meta!.cardsUnder?.length ?? 0]).toEqual([2, 0]);
    });

    it('Omnidroid - Ultimate Iteration returns what it was shifted onto, and stays', async () => {
        const g = await Game.start();
        g.prefer.add('yes');
        const below = g.board('Omnidroid - V.10');
        const top = await g.play('Omnidroid - Ultimate Iteration', undefined, { shiftOnto: below });
        expect([top.zone, below.zone]).toEqual([ZoneType.Play, ZoneType.Hand]);
    });

    it.each([['yes', ZoneType.Play], ['no', ZoneType.Discard]])('Sulley & Boo: the characters under them are played when they are banished (%s)', async (answer, zone) => {
        const g = await Game.start();
        g.prefer.add(answer);
        const below = g.board('Sulley - Protective Monster', g.me);
        const top = await g.play('Sulley & Boo - Scare Buddies', undefined, { shiftOnto: below });
        await g.h.turnManager.banishCard(g.me, top);
        await new Promise(r => setTimeout(r, 5));
        expect([top.zone, below.zone]).toEqual([ZoneType.Discard, zone]);
    });

    it('The Black Cauldron: a character under it can be played later in the turn, not the next', async () => {
        const g = await Game.start();
        const cauldron = g.board('The Black Cauldron');
        const [first, second] = [g.add(g.me, B, ZoneType.Discard), g.add(g.me, E5, ZoneType.Discard)];
        const use = async (abilityIndex: number) => { cauldron.ready = true; return g.h.turnManager.resolveAction({ type: ActionType.UseAbility, playerId: g.me.id, cardId: cauldron.instanceId, abilityIndex } as any); };
        await use(0); await use(0);
        g.answer = () => []; // nothing yet
        await use(1);
        expect(names([first, second].filter(c => c.zone === ZoneType.Play))).toEqual([]);
        g.answer = undefined;
        expect([await use(2), await use(2), await use(2)]).toEqual([true, true, false]);
        expect([first.zone, second.zone]).toEqual([ZoneType.Play, ZoneType.Play]);
        await g.pass(); await g.pass();
        expect(cauldron.parsedEffects).toHaveLength(2);
    });

    it('the bot uses an additional ink', async () => {
        const g = await Game.start();
        const bot = new HeuristicBot(g.h.turnManager);
        bot.onGameStart(g.me.id, g.h.game.state as any);
        for (let i = 0; i < 6; i++) g.hand(B);
        Object.assign(g.me, { inkedThisTurn: true, inkwell: [], additionalInks: 1, additionalInksUsed: 0 });
        expect((await bot.decideAction(g.h.game.state as any)).type).toBe(ActionType.InkCard);
        g.me.additionalInksUsed = 1;
        expect((await bot.decideAction(g.h.game.state as any)).type).not.toBe(ActionType.InkCard);
    });
});
