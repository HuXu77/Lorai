import { describe, it, expect } from 'vitest';
import { Game, VANILLA } from './conditions/turn-history-game';
import { ActionType, CardInstance, ZoneType } from '../../engine/models';

/** Task 2.23a: "loses N lore" was parsed as losing a keyword called "N lore", which did nothing. */

async function withLore(mine: number, theirs: number) {
    const g = await Game.start();
    g.me.lore = mine;
    g.opp.lore = theirs;
    return g;
}
const PLAIN = 'Virana - Fang Chief'; // no abilities, 5/5
const HERO = 'Winnie the Pooh - Hunny Wizard'; // no abilities, 5/5
const lore = (g: Game) => [g.me.lore, g.opp.lore];

/** Use the activated ability whose text matches. */
async function use(g: Game, card: CardInstance, text: RegExp, target?: CardInstance) {
    const abilityIndex = card.parsedEffects!.findIndex((e: any) => e.type === 'activated' && text.test(e.rawText));
    if (target) g.prefer.add(target.instanceId);
    const ok = await g.h.turnManager.resolveAction({
        type: ActionType.UseAbility, playerId: g.active.id, cardId: card.instanceId, abilityIndex, targetId: target?.instanceId,
    } as any);
    if (!ok) throw new Error(`Could not use ${card.name}`);
}
const canChallenge = (g: Game, attacker: CardInstance, target: CardInstance) =>
    g.h.turnManager.resolveAction({
        type: ActionType.Challenge, playerId: g.active.id, cardId: attacker.instanceId, targetId: target.instanceId,
    } as any);

describe('Lore loss', () => {
    it.each([['Lightning Storm', 3], ['Minnie Mouse - Wild-Eyed Diver', 2], ['Tangle', 1]])(
        '%s: each opponent loses %i lore, and its player loses none', async (name, amount) => {
            const g = await withLore(8, 8);
            await g.play(name as string);
            expect(lore(g)).toEqual([8, 8 - (amount as number)]);
        });

    it('does not go below 0', async () => {
        const g = await withLore(0, 1);
        await g.play('Lightning Storm');
        expect(lore(g)).toEqual([0, 0]);
    });

    it.each([[3, 4, 3], [4, 4, 4], [5, 4, 4]])(
        'Lady Tremaine with %i lore against %i: only an opponent with more loses 1', async (mine, theirs, left) => {
            const g = await withLore(mine, theirs);
            await g.play('Lady Tremaine - Overbearing Matriarch');
            expect(lore(g)).toEqual([mine, left]);
        });

    it.each([[0, 9, 7], [9, 5, 5]])('Prince John quests at %i lore against %i', async (mine, theirs, left) => {
        const g = await withLore(mine, theirs);
        await g.quest(g.board('Prince John - Phony King'));
        expect(g.opp.lore).toBe(left);
    });

    it.each([[2, 2], [6, 4], [0, 0]])('Nani\'s Payback: %i damage costs them %i lore, and draws a card', async (damage, lost) => {
        const g = await withLore(7, 7);
        const mine = g.board('Maui - Demigod', g.me, { damage });
        const theirs = g.board(VANILLA, g.opp, { damage: 3 });
        g.prefer.add(theirs.instanceId); // not a character of yours
        await g.play('Nani\'s Payback');
        expect(mine.zone).toBe(ZoneType.Play);
        expect(lore(g)).toEqual([7, 7 - lost]);
        expect(g.me.hand).toHaveLength(1);
    });

    it('Lucky Dime gains the ◊ of the chosen character', async () => {
        const g = await Game.start();
        const character = g.board(VANILLA);
        await g.use(g.board('Lucky Dime'), character);
        expect(lore(g)).toEqual([character.lore, 0]);
        expect(character.lore).toBeGreaterThan(0);
    });

    it('"… and you gain 1 lore" is not dropped', async () => {
        const g = await withLore(3, 3);
        await g.play('Gloyd Orangeboar - Fierce Competitor');
        expect(lore(g)).toEqual([4, 2]);
    });

    it('Gyro-Evac: each player loses 2', async () => {
        const g = await withLore(5, 5);
        const item = g.board('Gyro-Evac');
        await use(g, item, /loses 2 lore/);
        expect(lore(g)).toEqual([3, 3]);
        expect(item.zone).toBe(ZoneType.Discard);
    });
});

describe('Minnie Mouse - Storyteller', () => {
    it('takes ¤ equal to her ◊ from an opposing character until the start of your next turn', async () => {
        const g = await Game.start();
        const minnie = g.board('Minnie Mouse - Storyteller');
        const [mine, theirs] = [g.board(VANILLA), g.board(VANILLA, g.opp)];
        await g.play(PLAIN); // she gets +1 ◊
        const [full, amount] = [theirs.strength!, minnie.lore!];
        expect(amount).toBeGreaterThan(0);
        g.prefer.add(mine.instanceId);
        await g.quest(minnie);
        expect([mine.strength, theirs.strength]).toEqual([full, full - amount]);
        await g.pass();
        expect(theirs.strength).toBe(full - amount);
        await g.pass();
        expect(theirs.strength).toBe(full);
    });
});

describe('"⟳ — Chosen character gains …" is an ability you can use', () => {
    const EVASIVE_TARGET = 'Peter Pan - Never Landing'; // Evasive

    it('Gyro-Evac gives Evasive to a character of yours until your next turn', async () => {
        const g = await Game.start();
        const [mine, theirs] = [g.board(PLAIN, g.me, { exerted: true }), g.board(PLAIN, g.opp)];
        g.prefer.add(theirs.instanceId);
        await use(g, g.board('Gyro-Evac'), /gains Evasive/);
        await g.pass();
        expect(await canChallenge(g, theirs, mine)).toBe(false);
        await g.pass();
        await g.pass();
        mine.ready = false;
        expect(await canChallenge(g, theirs, mine)).toBe(true);
    });

    it('…and without it that challenge is allowed', async () => {
        const g = await Game.start();
        const [mine, theirs] = [g.board(PLAIN, g.me, { exerted: true }), g.board(PLAIN, g.opp)];
        await g.pass();
        expect(await canChallenge(g, theirs, mine)).toBe(true);
    });

    it('Imperial Bow: Challenger +2 and Evasive, for a Hero, this turn', async () => {
        const g = await Game.start();
        const [hero, villain] = [g.board(HERO), g.board(PLAIN)];
        const target = g.board(EVASIVE_TARGET, g.opp, { exerted: true });
        target.willpower = target.baseWillpower = 20;
        g.prefer.add(villain.instanceId);
        expect(await canChallenge(g, hero, target)).toBe(false);
        await g.use(g.board('Imperial Bow'));
        expect(await canChallenge(g, hero, target)).toBe(true);
        expect(target.damage).toBe(hero.strength! + 2);
        await g.pass();
        expect(g.h.turnManager.abilitySystem.getModifiedKeywords(hero, g.me)).not.toContain('Evasive');
    });

    it('Plate Armor: Resist +2 lasts through the opponent\'s turn, then ends', async () => {
        const g = await Game.start();
        const [mine, theirs] = [g.board('Maui - Half-Shark', g.me, { exerted: true }), g.board(VANILLA, g.opp)];
        await g.use(g.board('Plate Armor'), mine);
        await g.pass();
        await g.challenge(theirs, mine);
        expect(mine.damage).toBe(theirs.strength! - 2);
        await g.pass();
        expect(mine.meta?.resist ?? 0).toBe(0);
    });
});

describe('Destructive Misstep', () => {
    const WARDED = 'Clockwork Sawblades - Treacherous Trap';

    it('lets the opponent banish one of its player\'s locations, Ward or not', async () => {
        const g = await Game.start();
        const [warded, theirs] = [g.board(WARDED), g.board('Never Land - Mermaid Lagoon', g.opp)];
        await g.play('Destructive Misstep');
        expect([warded.zone, theirs.zone]).toEqual([ZoneType.Discard, ZoneType.Play]);
    });

    it('is up to the opponent, and Ward is back on the next turn', async () => {
        const g = await Game.start();
        const [one, two] = [g.board(WARDED), g.board('Never Land - Mermaid Lagoon')];
        const asked: string[] = [];
        g.h.turnManager.registerChoiceHandler(g.opp.id, async (choice: any) => {
            asked.push(choice.playerId);
            return { requestId: choice.id, playerId: choice.playerId, selectedIds: ['no'], timestamp: 0 } as any;
        });
        await g.play('Destructive Misstep');
        expect(new Set(asked)).toEqual(new Set([g.opp.id]));
        expect([one.zone, two.zone]).toEqual([ZoneType.Play, ZoneType.Play]);

        const executor = (g.h.turnManager.abilitySystem as any).executor;
        const asOpponent = { player: g.opp, card: one, eventContext: {} };
        expect(executor.opponentCannotChoose(one, asOpponent)).toBe(false);
        await g.pass();
        await g.pass();
        expect(executor.opponentCannotChoose(one, asOpponent)).toBe(true);
    });
});
