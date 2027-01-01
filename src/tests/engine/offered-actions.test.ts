import { beforeEach, describe, expect, it } from 'vitest';
import { Game, VANILLA } from './conditions/turn-history-game';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';
import { getValidActions } from '../../engine/ai/valid-actions';
import { activationCost } from '../../engine/game-actions/use-ability';
import { shiftOptions } from '../../engine/turn-manager/card-play-helpers';
import { describeCost, getActivatedAbilities } from '../../utils/ability-helpers';
import { playBotTurn } from '../../ai/bot-turn';
import { HeuristicBot } from '../../ai/heuristic-bot';

/** What the bots and the card menu are offered is what the engine allows, and the other way round. */

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const offered = (type: ActionType, card: CardInstance) =>
    getValidActions(g.h.turnManager, g.active.id).filter(a => a.type === type && a.cardId === card.instanceId);
const offersAbility = (card: CardInstance) => offered(ActionType.UseAbility, card).length > 0;
const readyInk = () => g.me.inkwell.filter((c: any) => c.ready).length;

describe('what an ability costs', () => {
    it.each([
        ['Tinker Bell - Tiny Tactician', '⟳'],
        ['Dragon Gem', '⟳, 3◆'],
        ["Merida's Bow", '1◆, banish this item'],
        ['Goofy - Klutzy Skier', '⟳, banish this character'],
        ['Hades - Double Dealer', '⟳, banish one of your other characters'],
        ['Triton - Discerning King', '⟳, banish one of your items'],
        ['The Wardrobe - Perceptive Friend', '⟳, discard an item card'],
        ['Shere Khan - Fierce and Furious', '1◆, deal 1 damage to this character'],
        ['The Glass Slipper', '⟳ one of your Prince characters, banish this item'],
        ['Binding Contract', '⟳, ⟳ one of your characters'],
        ['Aurora - Lore Guardian', '⟳ one of your items'],
    ])('%s: %s', (name, cost) => {
        expect(getActivatedAbilities(g.board(name)).map(a => a.cost)).toEqual([cost]);
    });

    it.each(['Goofy - Klutzy Skier', 'Namaari - Nemesis'])('%s is banished to pay for their ability', async name => {
        const card = g.board(name);
        const target = g.board(VANILLA, g.opp);
        g.prefer.add(target.instanceId);
        await g.use(card);
        expect(g.me.discard).toContain(card);
        expect(g.opp.discard).toContain(target);
    });

    it('is empty for a free ability', () => {
        expect(describeCost(activationCost({}))).toBe('');
    });
});

describe('"⟳ one of your …" as a cost', () => {
    const PRINCE = 'Prince Phillip - Dragonslayer';

    it('The Glass Slipper: the player picks which Prince to exert', async () => {
        const slipper = g.board('The Glass Slipper');
        const [first, second] = [g.board(PRINCE), g.board(PRINCE)];
        const princess = g.add(g.me, 'Cinderella - Gentle and Kind', ZoneType.Deck);
        g.prefer.add(second.instanceId).add(princess.instanceId);
        await g.use(slipper);
        expect([first.ready, second.ready]).toEqual([true, false]);
        expect(g.me.discard).toContain(slipper);
        expect(g.me.hand).toContain(princess);
    });

    it('The Glass Slipper: only a ready, dry Prince of yours will do', async () => {
        const slipper = g.board('The Glass Slipper');
        g.board(VANILLA);
        g.board(PRINCE, g.opp);
        g.board(PRINCE, g.me, { exerted: true });
        g.board(PRINCE).turnPlayed = g.h.game.state.turnCount;
        expect(offersAbility(slipper)).toBe(false);
        await expect(g.use(slipper)).rejects.toThrow();
        expect(g.me.play).toContain(slipper);
        g.board(PRINCE);
        expect(offersAbility(slipper)).toBe(true);
    });

    it.each([
        ['Scrump', VANILLA, true],
        ['Aurora - Lore Guardian', 'Dragon Gem', true],
        ['Binding Contract', VANILLA, false],
        ['The Sword of Shan-Yu', VANILLA, false],
    ])('%s: exerts %s', async (name, payerName, staysReady) => {
        const card = g.board(name);
        g.board(VANILLA, g.opp);
        expect(offersAbility(card)).toBe(false);
        const payer = g.board(payerName);
        // The Sword readies its target: not the one that paid
        const other = g.board(VANILLA, g.me, { exerted: true });
        g.prefer.add(payer.instanceId);
        g.answer = c => c.id.startsWith('cost_') ? [payer.instanceId] : c.options?.some((o: any) => o.id === other.instanceId) ? [other.instanceId] : undefined;
        await g.use(card);
        expect(payer.ready).toBe(false);
        expect(card.ready).toBe(staysReady);
    });
});

describe('abilities used this turn', () => {
    it.each([
        'Pongo - Determined Father', 'Angel - Experiment 624', 'Magical Hunny Staff',
        'Rapunzel - Escaping the Tower', 'Kronk - Meat Hut Cook',
    ])('%s: once during your turn', async name => {
        const card = g.board(name);
        g.board(VANILLA);
        for (let i = 0; i < 4; i++) g.hand(VANILLA);
        const uses = () => offered(ActionType.UseAbility, card).length;
        const before = uses();
        await g.use(card);
        expect(uses()).toBeLessThan(before);
        await expect(g.use(card)).rejects.toThrow();
        await g.pass();
        await g.pass();
        await g.use(card);
    });

    it('without "once", an ability works for as long as it can be paid for', async () => {
        const [mim, stitch] = [g.board('Madam Mim - Truly Marvelous'), g.board('Stitch - Little Trickster')];
        const [lore, strength] = [g.me.lore, stitch.strength!];
        for (let i = 0; i < 2; i++) g.hand(VANILLA);
        await g.use(mim);
        await g.use(mim);
        expect(g.me.lore).toBe(lore + 2);
        await expect(g.use(mim)).rejects.toThrow(); // no card left to discard
        await g.use(stitch);
        await g.use(stitch);
        expect(stitch.strength).toBe(strength + 2);
    });

    it('a bot is offered such an ability only once a turn', async () => {
        const stitch = g.board('Stitch - Little Trickster');
        expect(offersAbility(stitch)).toBe(true);
        await g.use(stitch);
        expect(offersAbility(stitch)).toBe(false);
    });

    it('Boost: not offered again', async () => {
        const card = g.board('Genie - Magical Researcher');
        expect(offersAbility(card)).toBe(true);
        await g.use(card);
        expect(offersAbility(card)).toBe(false);
        await expect(g.use(card)).rejects.toThrow();
    });

    it('Recovered Page: a card put under a character does not use up its Boost', async () => {
        const genie = g.board('Genie - Magical Researcher');
        g.prefer.add(genie.instanceId);
        await g.use(g.board('Recovered Page'));
        expect((genie as any).meta.cardsUnder).toHaveLength(1);
        expect(offersAbility(genie)).toBe(true);
        await g.use(genie);
        expect((genie as any).meta.cardsUnder).toHaveLength(2);
    });
});

describe('Shift variants', () => {
    const MICKEY = 'Mickey Mouse - True Friend', MINNIE = 'Minnie Mouse - Beloved Princess';
    const DUO = 'Mickey Mouse & Minnie Mouse - Adventuring Duo';

    /** What the menu, the bot and the engine each say about shifting `name` onto `target`. */
    const verdicts = async (name: string, target: CardInstance) => {
        const card = g.hand(name);
        const menu = shiftOptions(g.h.turnManager, g.me, card)!.targets.includes(target);
        const bot = offered(ActionType.PlayCard, card).some(a => a.shiftTargetId === target.instanceId);
        const engine = await g.h.turnManager.resolveAction({
            type: ActionType.PlayCard, playerId: g.me.id, cardId: card.instanceId, shiftTargetId: target.instanceId,
        });
        return { menu, bot, engine };
    };
    const yes = { menu: true, bot: true, engine: true }, no = { menu: false, bot: false, engine: false };

    it.each([
        ['Sulley & Boo - Scare Buddies', 'Sulley - The New Boss'],
        ['The Madrigal Family - Every Generation', 'Agustin Madrigal - Clumsy Dad'],
        ['Posey - Vampire Potato', 'Potato'],
        ['Baymax - Giant Robot', VANILLA],
        ['Stitch - Rock Star', 'Stitch - New Dog'],
        ['Stitch - Rock Star', 'Morph - Space Goo'],
        ['Stitch - Rock Star', 'Morph - Little Imitator'],
        ['Posey - Vampire Potato', 'Morph - Little Imitator'],
        ['Thunderbolt - Wonder Dog', 'Patch - Playful Pup'],
        ['The Vine - Towering Stalk', 'Stitch - Rock Star'],
        ["Chip 'n' Dale - Recovery Rangers", 'Chip - Friend Indeed'],
        ['Pocahontas & Meeko - Adventurous Friends', 'Meeko - Lucky Raccoon'],
        ['HeiHei - Expanded Consciousness', 'HeiHei - Boat Snack'],
        ['Fix-It Felix, Jr. - Niceland Steward', 'Fix-It Felix, Jr. - Trusty Builder'],
        ['Sun Yee - Red Panda Spirit', 'Grandma Wu - Fierce Red Panda'],
    ])('%s goes on %s', async (name, target) => {
        expect(await verdicts(name, g.board(target))).toEqual(yes);
    });

    it.each([
        ['Sulley & Boo - Scare Buddies', VANILLA],
        ['The Madrigal Family - Every Generation', VANILLA],
        ['Baymax - Giant Robot', 'Dragon Gem'],
        ['Thunderbolt - Wonder Dog', VANILLA],
        ['The Vine - Towering Stalk', VANILLA],
        ['The Madrigal Family - Every Generation', 'Morph - Space Goo'],
        [DUO, MICKEY],
    ])('%s does not go on %s', async (name, target) => {
        expect(await verdicts(name, g.board(target))).toEqual(no);
    });

    it('Duo Shift needs both characters in play', async () => {
        const mickey = g.board(MICKEY);
        g.board(MINNIE);
        expect(await verdicts(DUO, mickey)).toEqual(yes);
    });
});

it('Sing Together: the two singers the bot is offered sing, and no ink is paid', async () => {
    const song = g.hand('Second Star to the Right');
    const singers = [g.board(VANILLA), g.board(VANILLA)];
    const action = offered(ActionType.SingSong, song).find(a => a.singerIds)!;
    const ink = readyInk();
    expect(await g.h.turnManager.resolveAction(action)).toBe(true);
    expect(singers.map(c => c.ready)).toEqual([false, false]);
    expect(readyInk()).toBe(ink);
});

describe("the bot's turn ends", () => {
    const RECKLESS = 'Gaston - Arrogant Hunter';
    const pass = () => ({ type: ActionType.PassTurn, playerId: g.me.id });

    it('when it would go on forever', async () => {
        const decideAction = async () => {
            g.me.inkedThisTurn = false;
            return { type: ActionType.InkCard, playerId: g.me.id, cardId: g.hand(VANILLA).instanceId };
        };
        await playBotTurn(g.h.turnManager, { decideAction });
        expect(g.active).toBe(g.opp);
    });

    it.each([
        ['it chooses something the engine refuses', async () => ({ type: ActionType.Quest, playerId: 'nobody' })],
        ['it throws', async () => { throw new Error('no idea'); }],
    ])('when %s', async (_why, decideAction) => {
        await playBotTurn(g.h.turnManager, { decideAction });
        expect(g.active).toBe(g.opp);
    });

    it('after a character that must challenge has done so', async () => {
        g.board(RECKLESS);
        const target = g.board('Cinderella - Gentle and Kind', g.opp, { exerted: true });
        expect(g.h.turnManager.passProblem(g.me.id)).toBeTruthy();
        const taken: string[] = [];
        await playBotTurn(g.h.turnManager, { decideAction: async () => pass() }, action => { taken.push(action.type); });
        expect(taken).toEqual([ActionType.Challenge, ActionType.PassTurn]);
        expect(target.damage > 0 || g.opp.discard.includes(target)).toBe(true);
        expect(g.active).toBe(g.opp);
    });
});

describe('moving to a location', () => {
    const TOWER = "The Sorcerer's Tower - Wondrous Workspace"; // move 2, +1 ◊ while here
    const PLAIN = 'Agrabah - Marketplace'; // move 1, no text
    const setReadyInk = (n: number) => g.me.inkwell.forEach((c: any, i: number) => { c.ready = i < n; });
    const botTurn = async () => {
        const bot = new HeuristicBot(g.h.turnManager);
        bot.onGameStart(g.me.id, g.h.turnManager.game.state);
        await playBotTurn(g.h.turnManager, bot);
        expect(g.active).toBe(g.opp);
    };

    it('offers what can be paid for, but not the location the character is at', async () => {
        const character = g.board('Stitch - New Dog');
        const [tower, plain] = [g.board(TOWER), g.board(PLAIN)];
        const targets = () => offered(ActionType.Move, character).map(a => a.destinationId);
        expect(targets()).toEqual([tower.instanceId, plain.instanceId]);
        await g.move(character, plain);
        expect(targets()).toEqual([tower.instanceId]);
        setReadyInk(1);
        expect(targets()).toEqual([]);
        expect(offered(ActionType.Move, tower)).toEqual([]);
        await expect(g.move(character, plain)).rejects.toThrow();
    });

    it('the bot goes where it gains something before it quests, and stays away otherwise', async () => {
        const character = g.board('Stitch - New Dog');
        const [tower] = [g.board(TOWER), g.board(PLAIN)];
        await botTurn();
        expect(character.locationId).toBe(tower.instanceId);
        expect(g.me.lore).toBe(2); // 1 of its own
    });

    it('the bot doesn\'t pay for a location that gives the character nothing', async () => {
        const character = g.board('Stitch - New Dog');
        g.board(PLAIN);
        g.board("Bad-Anon - Villain Support Center"); // Villains only
        await botTurn();
        expect(character.locationId).toBeUndefined();
    });
});
