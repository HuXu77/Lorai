import { beforeEach, describe, expect, it } from 'vitest';
import { ActionType, CardInstance } from '../../engine/models';
import { HeuristicBot } from '../../ai/heuristic-bot';
import { Game } from './conditions/turn-history-game';

/**
 * "Must challenge if able" (Reckless) and "must quest if able": the turn can't end while a ready
 * character is able to do what it must (Comprehensive Rules 8.7.3 and 8.16.3). Then how long the cards that say so last.
 */

const PLAIN = 'Magic Broom - Lively Sweeper'; // 2 ¤, 4 ⛉, no abilities
const RECKLESS = 'Gaston - Arrogant Hunter';
const LOCATION = 'Pride Lands - Pride Rock';

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const tm = () => g.h.turnManager;
const offered = () => tm().getValidActions(g.active.id);
const offers = (type: ActionType, card?: CardInstance) =>
    offered().some((a: any) => a.type === type && (!card || a.cardId === card.instanceId));
/** Try to end the turn; whether it ended. The reason and the bots' list must agree with that. */
async function ends(): Promise<boolean> {
    const player = g.active;
    const [problem, listed] = [tm().passProblem(player.id), offers(ActionType.PassTurn)];
    await g.pass();
    const ended = g.active !== player;
    expect([!problem, listed]).toEqual([ended, ended]);
    return ended;
}
const grant = (card: CardInstance, keyword: string) => tm().addActiveEffect({
    type: 'modification', modificationType: 'grant_keyword', params: { keyword },
    targetCardIds: [card.instanceId], duration: 'turn', sourceCardId: card.instanceId,
} as any);
const act = async (type: ActionType, card: CardInstance, target?: CardInstance) => {
    const ok = await tm().resolveAction({ type, playerId: g.active.id, cardId: card.instanceId, targetId: target?.instanceId } as any);
    await new Promise(resolve => setTimeout(resolve, 0)); // inking does not wait for what it triggers
    return ok;
};

describe('Reckless: must challenge if able', () => {
    it('holds the turn until it has challenged, and says why', async () => {
        const gaston = g.board(RECKLESS);
        const target = g.board(PLAIN, g.opp, { exerted: true });
        expect(tm().passProblem(g.me.id)).toBe(`${RECKLESS} has Reckless and must challenge before you can end your turn.`);
        expect(await tm().passTurn(g.me.id)).toBe(false);
        expect(await ends()).toBe(false);
        expect(offers(ActionType.Challenge, gaston)).toBe(true);
        await g.challenge(gaston, target);
        expect(await ends()).toBe(true);
    });

    it('a location counts, ready or not', async () => {
        const gaston = g.board(RECKLESS);
        const location = g.board(LOCATION, g.opp);
        expect(await ends()).toBe(false);
        await g.challenge(gaston, location);
        expect(await ends()).toBe(true);
    });

    it('exerting it some other way is enough', async () => {
        const gaston = g.board(RECKLESS);
        g.board(PLAIN, g.opp, { exerted: true });
        gaston.ready = false; // sang, or used an ability
        expect(await ends()).toBe(true);
    });

    it.each<[string, () => void]>([
        ['no one to challenge', () => { g.board(RECKLESS); g.board(PLAIN, g.opp); }],
        ['only someone Evasive', () => { g.board(RECKLESS); g.board('Peter Pan - Never Landing', g.opp, { exerted: true }); }],
        ['drying', () => { g.board(RECKLESS).turnPlayed = 0; g.h.game.state.turnCount = 0; g.board(PLAIN, g.opp, { exerted: true }); }],
        ['the opponent\'s Reckless character', () => { g.board(RECKLESS, g.opp); g.board(PLAIN, g.me, { exerted: true }); }],
        ['can\'t challenge', () => {
            const card = g.board(RECKLESS);
            g.board(PLAIN, g.opp, { exerted: true });
            tm().addActiveEffect({ type: 'cant_challenge', targetCardIds: [card.instanceId], duration: 'turn', sourceCardId: card.instanceId } as any);
        }],
    ])('not able: %s', async (_why, setUp) => {
        setUp();
        expect(await ends()).toBe(true);
    });

    it('is not offered a quest it would be refused', async () => {
        const gaston = g.board(RECKLESS);
        expect([offers(ActionType.Quest, gaston), await act(ActionType.Quest, gaston)]).toEqual([false, false]);
    });

    it('a character with no strength must challenge too', async () => {
        const weak = g.board('Mickey Mouse - Wayward Sorcerer');
        g.board(PLAIN, g.opp, { exerted: true });
        grant(weak, 'Reckless');
        weak.strength = weak.baseStrength = 0;
        expect(await ends()).toBe(false);
    });
});

it('only characters can quest', async () => {
    const cards = [g.board(LOCATION), g.board('Dinglehopper')];
    for (const card of cards) expect([offers(ActionType.Quest, card), await act(ActionType.Quest, card)]).toEqual([false, false]);
    expect(g.me.lore).toBe(0);
});

it('Adventurous is the mirror image: can\'t challenge, must quest if able', async () => {
    const card = g.board(PLAIN);
    const target = g.board(PLAIN, g.opp, { exerted: true });
    grant(card, 'Adventurous');
    expect([offers(ActionType.Challenge, card), await act(ActionType.Challenge, card, target)]).toEqual([false, false]);
    expect(await ends()).toBe(false);
    await g.quest(card);
    expect(await ends()).toBe(true);
});

it('both at once: neither can be done, so the turn can end', async () => {
    const card = g.board(PLAIN);
    g.board(PLAIN, g.opp, { exerted: true });
    grant(card, 'Reckless');
    grant(card, 'Adventurous');
    expect(await ends()).toBe(true);
});

describe('chosen opposing character can\'t challenge and must quest during their next turn', () => {
    const sources: [string, () => Promise<unknown>][] = [
        ['This Growing Pressure', () => g.play('This Growing Pressure')],
        ['Cobra Bubbles - Dedicated Official', () => g.quest(g.board('Cobra Bubbles - Dedicated Official'))],
        ['Gaston - Frightful Bully', async () => {
            const gaston = g.board('Gaston - Frightful Bully');
            const boost = gaston.parsedEffects!.findIndex((e: any) => e.keyword === 'boost');
            await tm().resolveAction({ type: ActionType.UseAbility, playerId: g.me.id, cardId: gaston.instanceId, abilityIndex: boost } as any);
            await g.quest(gaston);
        }],
        ['Ariel - Curious Traveler', async () => {
            const ariel = g.board('Ariel - Curious Traveler');
            await g.play(PLAIN);
            await g.quest(ariel);
        }],
        ['Woody - Town Sheriff', () => g.play('Woody - Town Sheriff')],
    ];

    it.each(sources)('%s', async (_name, use) => {
        const other = g.board(PLAIN, g.opp);
        const chosen = g.board(PLAIN, g.opp);
        const target = g.board(PLAIN, g.me, { exerted: true });
        g.prefer.add(chosen.instanceId);
        await use();
        expect(await ends()).toBe(true);

        expect(tm().passProblem(g.opp.id)).toBe(`${PLAIN} must quest before you can end your turn.`);
        expect([tm().canChallenge(chosen, target), tm().canChallenge(other, target)]).toEqual([false, true]);
        expect(await ends()).toBe(false);
        await g.quest(chosen);
        expect([other.ready, await ends()]).toEqual([true, true]); // the other one is free not to

        expect(await ends()).toBe(true);
        target.ready = false;
        expect([chosen.ready, tm().canChallenge(chosen, target)]).toEqual([true, true]);
        expect(await ends()).toBe(true);
    });

    it('Gaston without a card under him and Ariel without another character played do nothing', async () => {
        g.board(PLAIN, g.opp);
        await g.quest(g.board('Gaston - Frightful Bully'));
        await g.quest(g.board('Ariel - Curious Traveler'));
        await g.pass();
        expect(await ends()).toBe(true);
    });

    it('asks for one character, not one for each half', async () => {
        let asked = 0;
        tm().registerChoiceHandler(g.me.id, async (choice: any) => {
            asked++;
            const ids = choice.options.map((o: any) => o.id);
            return { requestId: choice.id, playerId: choice.playerId, selectedIds: [ids[(asked - 1) % ids.length]], timestamp: 0 } as any;
        });
        g.board(PLAIN, g.opp);
        g.board(PLAIN, g.opp);
        for (const [, use] of sources) {
            asked = 0;
            await use();
            expect(asked).toBe(1);
        }
    });

    it('is not able: it can\'t quest, it is exerted, or it is drying', async () => {
        const chosen = g.board(PLAIN, g.opp);
        await g.play('This Growing Pressure', chosen);
        await g.play('Heffalumps and Woozles', chosen);
        await g.pass();
        expect(await ends()).toBe(true);

        await g.play('This Growing Pressure', chosen);
        await g.pass();
        expect(tm().passProblem(g.opp.id)).toBeDefined();
        chosen.turnPlayed = g.h.game.state.turnCount; // drying
        expect(await ends()).toBe(true);
    });

    it('is over with that turn even if the character could not quest in it', async () => {
        const chosen = g.board(PLAIN, g.opp);
        await g.play('This Growing Pressure', chosen);
        await g.pass();
        chosen.ready = false;
        expect(await ends()).toBe(true);
        await g.pass();
        expect([chosen.ready, await ends()]).toEqual([true, true]);
    });
});

describe('chosen opposing character can\'t quest during their next turn', () => {
    it.each<[string, () => Promise<unknown>]>([
        ['Heffalumps and Woozles', () => g.play('Heffalumps and Woozles')],
        ['Jasper - Common Crook', () => g.quest(g.board('Jasper - Common Crook'))],
        ['Dr. Facilier - Fortune Teller', () => g.quest(g.board('Dr. Facilier - Fortune Teller'))],
        ['Rapunzel - High Climber', () => g.quest(g.board('Rapunzel - High Climber'))],
        ['Mickey Mouse - Artful Rogue', async () => { g.board('Mickey Mouse - Artful Rogue'); await g.play('Healing Glow'); }],
    ])('%s', async (_name, use) => {
        const chosen = g.board(PLAIN, g.opp);
        g.prefer.add(chosen.instanceId);
        await use();
        await g.pass();
        expect([offers(ActionType.Quest, chosen), await act(ActionType.Quest, chosen)]).toEqual([false, false]);
        await g.pass();
        await g.pass();
        await g.quest(chosen);
    });
});

describe('Reckless during their next turn', () => {
    const opposing: [string, () => Promise<unknown>][] = [
        ['John Silver - Alien Pirate', () => g.play('John Silver - Alien Pirate')],
        ['John Silver - Alien Pirate', () => g.quest(g.board('John Silver - Alien Pirate'))],
        ['Don Karnage - Air Pirate Leader', async () => { g.board('Don Karnage - Air Pirate Leader'); await g.play('Healing Glow'); }],
        ['Chaca - Junior Chipmunk', async () => { g.board('Tipo - Growing Son'); await g.play('Chaca - Junior Chipmunk'); }],
        ['Basil - Secret Informer', () => g.quest(g.board('Basil - Secret Informer'))],
        ['The Beast is Mine!', () => g.play('The Beast is Mine!')],
        ['Night Howler Rage', () => g.play('Night Howler Rage')],
        ['Lyle Tiberius Rourke - Cunning Mercenary', () => g.play('Lyle Tiberius Rourke - Cunning Mercenary')],
        ['Jaq - Connoisseur of Climbing', () => g.play('Jaq - Connoisseur of Climbing')],
        ['Louis - Endearing Alligator', () => g.play('Louis - Endearing Alligator')],
        ['Kaa - Hypnotizing Python', () => g.quest(g.board('Kaa - Hypnotizing Python'))],
        ['Stitch - Naughty Experiment', () => g.use(g.board('Stitch - Naughty Experiment'))],
        ['Bellwether - Assistant Mayor', async () => {
            g.board('Bellwether - Assistant Mayor');
            await act(ActionType.InkCard, g.hand(PLAIN));
        }],
    ];

    it.each(opposing)('%s', async (_name, use) => {
        const chosen = g.board(PLAIN, g.opp, { damage: 1 });
        g.board(PLAIN, g.me, { exerted: true });
        g.prefer.add(chosen.instanceId);
        await use();
        const mine = g.me.play.filter((c: any) => c.type === 'Character');
        await g.pass();
        expect(tm().questProblem(chosen)).toContain('Reckless');
        expect(await ends()).toBe(false);
        chosen.ready = false;
        expect(await ends()).toBe(true);
        await g.pass();
        mine.forEach((c: any) => { c.ready = false; });
        expect([tm().questProblem(chosen), await ends()]).toEqual([undefined, true]);
    });

    it('Basil leaves undamaged and your own characters alone', async () => {
        const [healthy, mine] = [g.board(PLAIN, g.opp), g.board(PLAIN, g.me, { damage: 1 })];
        await g.quest(g.board('Basil - Secret Informer'));
        expect(tm().questProblem(mine)).toBeUndefined();
        await g.pass();
        expect(tm().questProblem(healthy)).toBeUndefined();
    });

    it.each([['The Beast is Mine!'], ['Night Howler Rage']])('%s on your own character is about your next turn, not this one', async name => {
        const mine = g.board(PLAIN);
        const target = g.board(PLAIN, g.opp, { exerted: true });
        await g.play(name, mine);
        expect(tm().questProblem(mine)).toBeUndefined();
        expect(await ends()).toBe(true);
        await g.pass();
        target.ready = false;
        expect(tm().questProblem(mine)).toContain('Reckless');
        expect(await ends()).toBe(false);
        await g.challenge(mine, target);
        expect(await ends()).toBe(true);
        await g.pass();
        expect(tm().questProblem(mine)).toBeUndefined();
    });
});

it('Tropical Rainforest: only damaged opposing characters have Reckless', () => {
    const [hurt, healthy] = [g.board(PLAIN, g.opp, { damage: 1 }), g.board(PLAIN, g.opp)];
    g.board('Tropical Rainforest - Jaguar Lair');
    expect([hurt, healthy].map(c => tm().abilitySystem.hasKeyword(c, 'Reckless'))).toEqual([true, false]);
});

it("We've Got Company! readies your characters, and they have Reckless this turn", async () => {
    const mine = g.board(PLAIN, g.me, { exerted: true });
    const target = g.board(PLAIN, g.opp, { exerted: true });
    await g.play("We've Got Company!");
    expect([mine.ready, !!tm().questProblem(mine), await ends()]).toEqual([true, true, false]);
    await g.challenge(mine, target);
    await g.pass();
    await g.pass();
    expect(tm().questProblem(mine)).toBeUndefined();
});

it('Mirabel Madrigal - Family Guardian: the readied character can\'t quest or challenge this turn', async () => {
    g.board('Mirabel Madrigal - Family Guardian');
    const healed = g.board(PLAIN, g.me, { exerted: true, damage: 1 });
    const target = g.board(PLAIN, g.opp, { exerted: true });
    await g.play('Healing Glow', healed);
    expect([healed.damage, healed.ready]).toEqual([0, true]);
    expect([tm().questProblem(healed), tm().canChallenge(healed, target)]).toEqual([`${healed.name} cannot quest due to an effect.`, false]);
    await g.pass();
    await g.pass();
    expect(tm().questProblem(healed)).toBeUndefined();
});

it('a bot whose characters must act does so and then passes', async () => {
    const [gaston, quester] = [g.board(RECKLESS), g.board(PLAIN)];
    grant(quester, 'Adventurous');
    g.board(PLAIN, g.opp, { exerted: true });
    g.opp.lore = 19; // facing a loss the bot would rather not quest
    g.board(PLAIN, g.opp);
    const bot = new HeuristicBot(tm());
    bot.onGameStart(g.me.id, g.h.game.state);
    for (let i = 0; i < 10 && g.active === g.me; i++) {
        const action = await bot.decideAction(g.h.game.state);
        expect(await tm().resolveAction(action), action.type).toBe(true);
    }
    expect([g.active === g.opp, quester.ready && gaston.ready]).toEqual([true, false]);
});
