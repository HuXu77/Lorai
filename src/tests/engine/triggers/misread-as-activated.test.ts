import { describe, expect, it } from 'vitest';
import { CardInstance, ZoneType } from '../../../engine/models';
import { Game, VANILLA } from '../conditions/turn-history-game';

/**
 * Cards whose "when", "whenever", "at the start of" or "choose one" was read as an activated ability,
 * so it never happened. Each is played here for its whole printed effect.
 */
const HERO = 'Mickey Mouse - True Friend'; // 3 ¤ 3 ⛉
const VILLAIN = 'Duke of Weselton - Opportunistic Official';
const SMALL = 'Lilo - Making a Wish'; // cost 1, 1 ¤ 1 ⛉
const BIG = 'Li Shang - Valiant Leader'; // 9 ¤ 5 ⛉
const RECKLESS = 'Gaston - Arrogant Hunter';
const ITEM = 'Dinglehopper';
const LOCATION = 'Agrabah - Marketplace';

const has = (g: Game, card: CardInstance, keyword: string): boolean =>
    g.h.turnManager.abilitySystem.getModifiedKeywords(card, g.h.getPlayer(card.ownerId))
        .some((k: string) => k.toLowerCase().startsWith(keyword.toLowerCase()));

/** Start with the answers to every choice: "option_1" for the second mode, "no" to decline. */
async function start(...answers: string[]): Promise<Game> {
    const g = await Game.start();
    answers.forEach(answer => g.prefer.add(answer));
    return g;
}
const readyInk = (p: any) => p.inkwell.filter((c: any) => c.ready).length;
const quietly = (p: Promise<unknown>) => p.then(() => true, () => false);
/** Turn-start triggers are not awaited by the turn itself. */
const passTurn = async (g: Game) => { await g.pass(); await new Promise(r => setTimeout(r, 5)); };

describe('"… chosen character gains <keyword> this turn"', () => {
    it.each([
        ['Tinker Bell - Most Helpful', 'Evasive'], ['Mickey Mouse - Leader of the Band', 'Support'],
        ['Cogsworth - Illuminary Watchman', 'Rush'], ["Mushu's Rocket", 'Rush'],
    ])('%s, when it is played', async (name, keyword) => {
        const g = await start();
        const target = g.board(BIG);
        await g.play(name, target);
        expect(has(g, target, keyword)).toBe(true);
        await passTurn(g);
        expect(has(g, target, keyword), 'only this turn').toBe(false);
    });

    it('it answers only its own card being played', async () => {
        const g = await start();
        g.board('Cogsworth - Illuminary Watchman');
        const target = g.board(VANILLA);
        await g.play(SMALL, target);
        expect(has(g, target, 'Rush')).toBe(false);
    });

    it('Rush lets a character played this turn challenge', async () => {
        const g = await start();
        const fresh = await g.play(HERO);
        const target = g.board(SMALL, g.opp, { exerted: true });
        expect(await quietly(g.challenge(fresh, target))).toBe(false);
        await g.play('Cogsworth - Illuminary Watchman', fresh);
        await g.challenge(fresh, target);
        expect(target.zone).toBe(ZoneType.Discard);
    });

    it('David Xanatos - Charismatic Leader, when he quests', async () => {
        const g = await start();
        const david = g.board('David Xanatos - Charismatic Leader');
        const target = g.board(VANILLA);
        g.prefer.add(target.instanceId);
        await g.play(SMALL);
        expect(has(g, target, 'Rush')).toBe(false);
        await g.quest(david);
        expect(has(g, target, 'Rush')).toBe(true);
    });

    it('Queen of Hearts - Impatient Traveler, only after another character was played', async () => {
        for (const played of [false, true]) {
            const g = await start();
            const queen = g.board('Queen of Hearts - Impatient Traveler');
            const target = g.board(VANILLA);
            if (played) await g.play(SMALL);
            g.prefer.add(target.instanceId);
            await g.quest(queen);
            expect(has(g, target, 'Rush')).toBe(played);
        }
    });
});

describe('"When you play this character, choose one"', () => {
    it.each(['option_0', 'option_1'])('Baloo - Carefree Bear: %s, for each player', async mode => {
        const g = await start(mode);
        const hands = [g.me, g.opp].map(p => { g.hand(SMALL, p); return [p, g.hand(BIG, p)]; });
        hands.forEach(([, card]) => g.prefer.add(card.instanceId));
        await g.play('Baloo - Carefree Bear');
        for (const [player, chosen] of hands) {
            expect(player.hand).toHaveLength(mode === 'option_0' ? 3 : 1);
            expect(player.discard.map((c: any) => c.instanceId)).toEqual(mode === 'option_0' ? [] : [chosen.instanceId]);
        }
    });

    it('Jasmine - Royal Seafarer exerts a damaged character', async () => {
        const g = await start('option_0');
        const healthy = g.board(HERO, g.opp);
        const damaged = g.board(HERO, g.opp, { damage: 1 });
        g.prefer.add(healthy.instanceId);
        await g.play('Jasmine - Royal Seafarer');
        expect([healthy.ready, damaged.ready]).toEqual([true, false]);
    });

    it('Jasmine - Royal Seafarer gives Reckless for their next turn', async () => {
        const g = await start('option_1');
        const target = g.board(HERO, g.opp);
        await g.play('Jasmine - Royal Seafarer', target);
        await passTurn(g);
        expect(has(g, target, 'Reckless')).toBe(true);
        expect(await quietly(g.quest(target))).toBe(false);
        await passTurn(g);
        expect(has(g, target, 'Reckless')).toBe(false);
        await passTurn(g);
        await g.quest(target);
    });

    it('Little John - Sir Reginald protects a Hero', async () => {
        const g = await start('option_0');
        const hero = g.board(HERO);
        g.prefer.add(g.board(VILLAIN).instanceId);
        await g.play('Little John - Sir Reginald');
        await g.play('Fire the Cannons!', hero); // 2 damage
        expect(hero.damage).toBe(0);
    });

    it('Little John - Sir Reginald damages a Villain', async () => {
        const g = await start('option_1');
        const hero = g.board(HERO, g.opp);
        const villain = g.board(VILLAIN, g.opp); // 2 ⛉
        g.prefer.add(hero.instanceId);
        await g.play('Little John - Sir Reginald');
        expect(hero.damage).toBe(0);
        expect(villain.zone).toBe(ZoneType.Discard);
    });

    it.each([0, 1, 2])('Anna - Diplomatic Queen pays 2 for mode %i', async mode => {
        const g = await start('yes', `option_${mode}`);
        const healthy = g.board(HERO, g.opp);
        const damaged = g.board(HERO, g.opp, { damage: 1 });
        g.hand(SMALL, g.opp);
        await g.play('Anna - Diplomatic Queen', mode === 1 ? healthy : undefined);
        expect(readyInk(g.me)).toBe(30 - 3 - 2);
        expect(g.opp.hand).toHaveLength(mode === 0 ? 0 : 1);
        expect(healthy.strength).toBe(mode === 1 ? 5 : 3);
        expect(damaged.zone).toBe(mode === 2 ? ZoneType.Discard : ZoneType.Play);
        expect(healthy.zone).toBe(ZoneType.Play);
    });

    it('Anna - Diplomatic Queen does nothing when you decline or cannot pay', async () => {
        for (const ink of [30, 4]) {
            const g = await start(ink === 30 ? 'no' : 'yes', 'option_0');
            g.h.setInk(g.me.id, ink);
            g.hand(SMALL, g.opp);
            await g.play('Anna - Diplomatic Queen');
            expect(readyInk(g.me)).toBe(ink - 3);
            expect(g.opp.hand).toHaveLength(1);
        }
    });
});

describe('Simba - Fighting Prince', () => {
    it('draws 2 and discards 2 when played', async () => {
        const g = await start('yes', 'option_0');
        const kept = g.hand(SMALL);
        const thrown = [g.hand(BIG), g.hand(BIG)];
        thrown.forEach(c => g.prefer.add(c.instanceId));
        await g.play('Simba - Fighting Prince');
        expect(g.me.hand).toHaveLength(3);
        expect(g.me.hand).toContain(kept);
        expect(g.me.discard).toEqual(expect.arrayContaining(thrown));
    });

    it('does it again when he banishes a character on your turn, not on theirs', async () => {
        for (const mine of [true, false]) {
            const g = await start('yes', 'option_1');
            const simba = g.board('Simba - Fighting Prince', g.me, { exerted: !mine });
            const bystander = g.board(BIG, g.opp);
            const victim = g.board(SMALL, g.opp, { exerted: mine });
            g.prefer.add(bystander.instanceId);
            if (mine) await g.challenge(simba, victim);
            else {
                await passTurn(g);
                await g.challenge(victim, simba);
            }
            expect(victim.zone).toBe(ZoneType.Discard);
            expect(bystander.damage).toBe(mine ? 2 : 0);
        }
    });

    it('can be declined', async () => {
        const g = await start('no');
        await g.play('Simba - Fighting Prince');
        expect(g.me.hand).toHaveLength(0);
        expect(g.me.discard).toHaveLength(0);
    });
});

describe('Tod - Playful Kit', () => {
    it('gains 1 lore or gives Evasive to one of your characters until your next turn', async () => {
        for (const mode of [0, 1]) {
            const g = await start(`option_${mode}`);
            const tod = g.board('Tod - Playful Kit');
            const theirs = g.board(HERO, g.opp);
            const ours = g.board(HERO);
            g.prefer.add(theirs.instanceId).add(ours.instanceId);
            await g.quest(tod);
            expect(g.me.lore).toBe(tod.lore! + (mode === 0 ? 1 : 0));
            await passTurn(g);
            expect([has(g, ours, 'Evasive'), has(g, theirs, 'Evasive')]).toEqual([mode === 1, false]);
            await passTurn(g);
            expect(has(g, ours, 'Evasive')).toBe(false);
        }
    });
});

describe('"At the start of your turn … choose one"', () => {
    it.each([0, 1])('Kuzco - Panicked Llama: mode %i, on your turn only', async mode => {
        const g = await start(`option_${mode}`);
        g.board('Kuzco - Panicked Llama');
        for (const p of [g.me, g.opp]) for (let i = 0; i < 3; i++) g.hand(SMALL, p);
        await passTurn(g); // the opponent draws for the turn
        expect([g.me.hand.length, g.opp.hand.length]).toEqual([3, 4]);
        await passTurn(g);
        expect([g.me.hand.length, g.opp.hand.length]).toEqual(mode === 0 ? [5, 5] : [3, 3]);
    });

    it('Camilo Madrigal - Prankster: +1 lore, Challenger +2, or neither', async () => {
        for (const [answers, lore, challenger] of [[['yes', 'option_0'], 1, 0], [['yes', 'option_1'], 0, 2], [['no'], 0, 0]] as const) {
            const g = await start(...answers);
            const camilo = g.board('Camilo Madrigal - Prankster');
            const printed = camilo.lore!;
            await passTurn(g);
            expect(camilo.lore, 'not on their turn').toBe(printed);
            await passTurn(g);
            expect(camilo.lore! - printed).toBe(lore);
            const target = g.board(BIG, g.opp, { exerted: true });
            await g.challenge(camilo, target);
            expect(target.damage).toBe(camilo.strength! + challenger);
        }
    });

    it('Mrs. Incredible - Super Stretchy: Evasive through their turn, or +1 lore', async () => {
        for (const mode of [0, 1]) {
            const g = await start('yes', `option_${mode}`);
            const helen = g.board('Mrs. Incredible - Super Stretchy');
            const printed = helen.lore!;
            await passTurn(g);
            expect(has(g, helen, 'Evasive')).toBe(false);
            await passTurn(g);
            expect(helen.lore! - printed).toBe(mode);
            await passTurn(g);
            expect(has(g, helen, 'Evasive')).toBe(mode === 0);
            expect(helen.lore).toBe(printed);
        }
    });
});

describe('Maui - Stubborn Trickster, when he is banished', () => {
    it.each([0, 1, 2])('mode %i', async mode => {
        const g = await start(`option_${mode}`);
        const maui = g.board('Maui - Stubborn Trickster');
        const mine = [g.board(HERO), g.board(ITEM), g.board(LOCATION)];
        const theirs = [g.board(HERO, g.opp), g.board(SMALL, g.opp), g.board(ITEM, g.opp), g.board(ITEM, g.opp), g.board(LOCATION, g.opp)];
        await g.play('Dragon Fire', maui);
        const [big, small, ...rest] = theirs;
        expect(mine.map(c => [c.zone, c.damage ?? 0])).toEqual(mine.map(() => [ZoneType.Play, 0]));
        expect(big.damage).toBe(mode === 0 ? 2 : 0);
        expect(small.zone).toBe(mode === 0 ? ZoneType.Discard : ZoneType.Play);
        const gone = rest.map(c => c.zone === ZoneType.Discard);
        expect(gone).toEqual([mode === 1, mode === 1, mode === 2]);
    });
});

describe('single triggers', () => {
    it('HeiHei - Not-So-Tricky Chicken exerts an item and keeps it exerted for a turn', async () => {
        const g = await start();
        g.board(ITEM);
        const [item, other] = [g.board(ITEM, g.opp), g.board(ITEM, g.opp, { exerted: true })];
        await g.play('HeiHei - Not-So-Tricky Chicken', item);
        expect(readyInk(g.me)).toBe(28);
        expect(item.ready).toBe(false);
        await passTurn(g);
        expect([item.ready, other.ready]).toEqual([false, true]);
        await passTurn(g);
        await passTurn(g);
        expect(item.ready).toBe(true);
    });

    it('Olaf - Helping Hand returns one of your characters however he leaves play', async () => {
        for (const [leave, answer] of [['Dragon Fire', 'yes'], ['Befuddle', 'yes'], ['Dragon Fire', 'no']] as const) {
            const g = await start(answer);
            const olaf = g.board('Olaf - Helping Hand');
            const theirs = g.board(HERO, g.opp);
            const ours = g.board(HERO);
            await g.play(SMALL);
            expect(ours.zone, 'not when something is played').toBe(ZoneType.Play);
            g.prefer.add(theirs.instanceId).add(ours.instanceId);
            // Declined by choosing nobody
            if (answer === 'no') g.answer = choice => choice.options.some((o: any) => o.id === olaf.instanceId) ? undefined : [];
            await g.play(leave, olaf);
            await new Promise(r => setTimeout(r, 5));
            expect(olaf.zone).not.toBe(ZoneType.Play);
            expect(theirs.zone).toBe(ZoneType.Play);
            expect(ours.zone === ZoneType.Play, `${leave} ${answer}`).toBe(answer === 'no');
        }
    });

    it('Mickey Mouse - Inspirational Warrior plays a character for free on your turn', async () => {
        for (const [answer, mine] of [['yes', true], ['no', true], ['yes', false]] as const) {
            const g = await start(answer);
            const mickey = g.board('Mickey Mouse - Inspirational Warrior', g.me, { exerted: !mine });
            mickey.willpower = 5;
            const victim = g.board(SMALL, g.opp, { exerted: mine });
            const [item, free] = [g.hand(ITEM), g.hand(BIG)];
            g.prefer.add(free.instanceId);
            if (answer === 'no') { // decline by choosing no card
                g.h.turnManager.registerChoiceHandler(g.me.id, async (choice: any) =>
                    ({ requestId: choice.id, playerId: g.me.id, selectedIds: choice.min === 0 ? [] : [choice.options[0].id], timestamp: 0 }) as any);
            }
            if (mine) await g.challenge(mickey, victim);
            else {
                await passTurn(g);
                await g.challenge(victim, mickey);
            }
            expect(victim.zone).toBe(ZoneType.Discard);
            expect(free.zone).toBe(answer === 'yes' && mine ? ZoneType.Play : ZoneType.Hand);
            expect(item.zone).toBe(ZoneType.Hand);
            expect(readyInk(g.me)).toBe(30);
        }
    });
});

describe('"Name a card, then reveal the top card of your deck"', () => {
    const TOP = SMALL;
    const topDeck = (g: Game) => {
        const card = g.add(g.me, TOP, ZoneType.Deck);
        return card;
    };
    it.each([true, false])('Merlin - Clever Clairvoyant, named right: %s', async right => {
        const g = await start(right ? TOP : VANILLA);
        const card = topDeck(g);
        const merlin = g.board('Merlin - Clever Clairvoyant');
        const ink = g.me.inkwell.length;
        await g.quest(merlin);
        expect(card.zone).toBe(right ? ZoneType.Inkwell : ZoneType.Deck);
        expect(g.me.inkwell.length - ink).toBe(right ? 1 : 0);
        if (right) expect(card.ready).toBe(false);
        else await passTurn(g).then(() => passTurn(g)).then(() => expect(card.zone).toBe(ZoneType.Hand)); // still on top
    });

    it.each([["The Sorcerer's Hat", 0], ['Bruno Madrigal - Undetected Uncle', 3]])('%s', async (name, lore) => {
        for (const right of [true, false]) {
            const g = await start(right ? TOP : VANILLA);
            const card = topDeck(g);
            await g.use(g.board(name));
            expect(card.zone).toBe(right ? ZoneType.Hand : ZoneType.Deck);
            expect(g.me.lore).toBe(right ? lore : 0);
        }
    });
});

describe('"Whenever … this turn"', () => {
    it("Who's With Me? answers your Reckless characters' challenges, this turn only", async () => {
        const g = await start();
        const [gaston, hero] = [g.board(RECKLESS), g.board(HERO)];
        const targets = [0, 1, 2].map(() => g.board(BIG, g.opp, { exerted: true }));
        const strength = hero.strength!;
        await g.play("Who's With Me?");
        expect(g.me.lore, 'nothing yet').toBe(0);
        expect(hero.strength).toBe(strength + 2);
        await g.challenge(hero, targets[0]);
        expect(g.me.lore).toBe(0);
        await g.challenge(gaston, targets[1]);
        expect(g.me.lore).toBe(2);
        await passTurn(g);
        await passTurn(g);
        const next = g.board(RECKLESS);
        await g.challenge(next, g.board(BIG, g.opp, { exerted: true }));
        expect(g.me.lore, 'the turn is over').toBe(2);
    });

    it("Who's With Me? counts Reckless a character was given", async () => {
        const g = await start();
        const hero = g.board(HERO);
        g.h.turnManager.addActiveEffect({
            type: 'modification', modificationType: 'grant_keyword', params: { keyword: 'Reckless' },
            targetCardIds: [hero.instanceId], duration: 'turn', sourcePlayerId: g.me.id,
        } as any);
        g.h.turnManager.recalculateEffects();
        await g.play("Who's With Me?");
        expect(g.me.lore).toBe(0);
        await g.challenge(hero, g.board(BIG, g.opp, { exerted: true }));
        expect(g.me.lore).toBe(2);
    });

    it('Restoring the Crown exerts their characters and pays for each banish', async () => {
        const g = await start();
        const [a, b, c] = [g.board(BIG), g.board(BIG), g.board(HERO)];
        const victims = [g.board(SMALL, g.opp), g.board(SMALL, g.opp)];
        const big = g.board(BIG, g.opp);
        await g.play('Restoring the Crown');
        expect([...victims, big].map(v => v.ready)).toEqual([false, false, false]);
        expect([a.ready, b.ready]).toEqual([true, true]);
        expect(g.me.lore).toBe(0);
        await g.challenge(a, victims[0]);
        await g.challenge(b, victims[1]);
        expect(g.me.lore).toBe(4);
        await g.challenge(c, big);
        expect(g.me.lore, 'nobody was banished by it').toBe(4);
    });

    it.each(['yes', 'no'])('Medallion Weights lets the chosen character\'s challenge draw: %s', async answer => {
        const g = await start(answer);
        const [weights, chosen, other] = [g.board('Medallion Weights'), g.board(HERO), g.board(HERO)];
        g.prefer.add(chosen.instanceId);
        await g.use(weights, chosen);
        expect(readyInk(g.me)).toBe(28);
        expect(weights.ready).toBe(false);
        expect(chosen.strength).toBe(5);
        await g.challenge(other, g.board(BIG, g.opp, { exerted: true }));
        expect(g.me.hand).toHaveLength(0);
        await g.challenge(chosen, g.board(BIG, g.opp, { exerted: true }));
        expect(g.me.hand).toHaveLength(answer === 'yes' ? 1 : 0);
    });

    it('"challenges another character" does not count a location', async () => {
        const g = await start('yes');
        const [weights, chosen, gaston] = [g.board('Medallion Weights'), g.board(HERO), g.board(RECKLESS)];
        await g.use(weights, chosen);
        await g.play("Who's With Me?");
        const location = () => g.board(LOCATION, g.opp);
        await g.challenge(chosen, location());
        await g.challenge(gaston, location());
        expect([g.me.hand.length, g.me.lore]).toEqual([0, 0]);
    });

    it.each([['99 Puppies', 1, 0], ['Steal from the Rich', 0, 1]])('%s', async (name, gain, loss) => {
        const g = await start();
        g.opp.lore = 5;
        const questers = [g.board(SMALL), g.board(SMALL)];
        await g.play(name);
        expect([g.me.lore, g.opp.lore], 'nothing yet').toEqual([0, 5]);
        for (const quester of questers) await g.quest(quester);
        const quested = questers.reduce((sum, c) => sum + c.lore!, 0);
        expect([g.me.lore, g.opp.lore]).toEqual([quested + 2 * gain, 5 - 2 * loss]);
        await passTurn(g);
        await g.quest(g.board(SMALL, g.opp));
        expect(g.me.lore).toBe(quested + 2 * gain);
    });
});

describe('"Choose and discard a card —" is a cost', () => {
    const QUEEN = 'The Queen - Disguised Peddler';
    it(`${QUEEN} gains the discarded character's lore`, async () => {
        const g = await start();
        const queen = g.board(QUEEN);
        g.hand(ITEM);
        const wanted = g.hand(VANILLA);
        g.hand(SMALL);
        g.prefer.add(wanted.instanceId);
        await g.use(queen);
        expect(queen.ready).toBe(false);
        expect(g.me.discard).toEqual([wanted]);
        expect(g.me.lore).toBe(wanted.lore);
        expect(wanted.lore).toBeGreaterThan(1);
    });

    it(`${QUEEN} needs a character card, and does nothing when played`, async () => {
        const g = await start();
        g.hand(ITEM);
        await g.play(QUEEN);
        expect(g.me.lore).toBe(0);
        const queen = g.board(QUEEN);
        expect(await quietly(g.use(queen))).toBe(false);
        expect(queen.ready).toBe(true);
        expect(g.me.hand).toHaveLength(1);
    });

    it.each([
        ['Madam Mim - Truly Marvelous', (g: Game) => g.me.lore === 1],
        ['The Wardrobe - Perceptive Friend', (g: Game) => g.me.hand.length === 2],
        ['Jasmine - Fearless Princess', (g: Game, card: CardInstance) => has(g, card, 'Challenger')],
        ['Monstro - Infamous Whale', (g: Game, card: CardInstance) => card.ready],
        ["RLS Legacy's Cannon", (g: Game) => g.opp.play[0].damage === 2],
        ['Half Hexwell Crown', (g: Game) => !g.opp.play[0].ready],
        ['Elsa - Fierce Protector', (g: Game) => !g.opp.play[0].ready],
    ] as const)('%s', async (name, happened) => {
        const g = await start();
        const target = g.board(BIG, g.opp);
        const card = g.board(name, g.me, { exerted: name.startsWith('Monstro') });
        const use = () => g.h.turnManager.useAbility(g.me, card.instanceId,
            card.parsedEffects!.findIndex((e: any) => /discard a/i.test(e.rawText)), { targetId: target.instanceId });
        expect(await use(), 'nothing to discard').toBe(false);
        const cost = g.hand(ITEM);
        expect(await use()).toBe(true);
        expect(cost.zone).toBe(ZoneType.Discard);
        expect(happened(g, card)).toBe(true);
        if (name.startsWith('Monstro')) expect(await quietly(g.quest(card))).toBe(false);
    });
});

it('Gaetan Moliere - Clever Burrower discards what he drew', async () => {
    const g = await start();
    await g.quest(g.board('Gaetan Moliere - Clever Burrower'));
    expect([g.me.hand.length, g.me.discard.length]).toEqual([0, 2]);
});
