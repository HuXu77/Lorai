import { describe, it, expect, beforeEach } from 'vitest';
import { ActionType, ZoneType } from '../../../engine/models';
import { Game } from './turn-history-game';

/**
 * Roadmap 2.17: action cards whose second sentence has a condition. They used to do the first or the
 * last sentence only, or ignore the condition. Every card is played twice: clause unmet and met.
 */

const HERO = 'Simba - Protective Cub'; // 2 ¤ / 3 ⛉
const VILLAIN = 'Captain Hook - Forceful Duelist'; // also a Pirate
const DWARF = 'Doc - Leader of the Seven Dwarfs';
const PRINCESS = 'Ariel - On Human Legs';
const SONG = 'Friends on the Other Side';
const LOCATION = 'Never Land - Mermaid Lagoon'; // cost 1
const BRIDGE = 'Sleepy Hollow - The Bridge';

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 5; });

const abilities = () => g.h.turnManager.abilitySystem;
const strength = (card: any) => abilities().getModifiedStat(card, 'strength');
/** Keywords given to this card by a resolved effect. (getModifiedKeywords does not report these yet.) */
const granted = (card: any): string[] => g.h.game.state.activeEffects
    .filter((e: any) => e.modificationType === 'grant_keyword' && e.targetCardIds.includes(card.instanceId))
    .map((e: any) => e.params.keyword);
const drew = async (run: () => Promise<unknown>) => {
    const hand = g.me.hand.length;
    await run();
    return g.me.hand.length - hand;
};
const giveCardUnder = (host: any) => {
    const card = g.me.deck.pop();
    host.meta = { ...host.meta, cardsUnder: [card] };
    host.cardsUnder = host.meta.cardsUnder;
};
const stackDeck = (name: string) => {
    // Whichever end the engine calls the top, it is this card.
    g.me.deck.length = 0;
    for (let i = 0; i < 5; i++) g.add(g.me, name, ZoneType.Deck);
};
const canChallenge = (attacker: any, target: any) => g.challenge(attacker, target).then(() => true, () => false);

describe('about the chosen character', () => {
    it.each([
        ['Vicious Betrayal', HERO, 2], ['Vicious Betrayal', VILLAIN, 3],
        ['Prepare to Board!', HERO, 2], ['Prepare to Board!', VILLAIN, 3],
    ])('%s on %s: +%i ¤', async (action, name, bonus) => {
        const target = g.board(name);
        const before = strength(target);
        await g.play(action, target);
        expect(strength(target) - before).toBe(bonus);
    });

    it.each([[VILLAIN, false], [HERO, true]])('One Last Hope on %s: Resist +2, challenges ready characters: %s', async (name, allowed) => {
        const chosen = g.board(name);
        const ready = g.board('Maui - Demigod', g.opp);
        expect(await canChallenge(chosen, ready)).toBe(false);
        await g.play('One Last Hope', chosen);
        expect(granted(chosen)).toEqual(['Resist +2']);
        expect(await canChallenge(chosen, ready)).toBe(allowed);
    });

    it('One Last Hope: only the chosen Hero, and only this turn', async () => {
        const chosen = g.board(HERO);
        const other = g.board(PRINCESS);
        const ready = g.board('Maui - Demigod', g.opp);
        await g.play('One Last Hope', chosen);
        expect(await canChallenge(other, ready)).toBe(false);
        await g.pass();
        await g.pass();
        ready.ready = true;
        expect(await canChallenge(chosen, ready)).toBe(false);
    });

    it.each([[HERO, 0], [VILLAIN, 1]])('Evil Comes Prepared on %s: readies it, %i lore', async (name, lore) => {
        const chosen = g.board(name, g.me, { exerted: true });
        await g.play('Evil Comes Prepared', chosen);
        expect(chosen.ready).toBe(true);
        expect(g.me.lore).toBe(lore);
        await expect(g.quest(chosen)).rejects.toThrow();
    });

    it.each([[VILLAIN, 1], [HERO, 3]])('Super Relocation Program returning %s: hand +%i', async (name, cards) => {
        const chosen = g.board(name);
        expect(await drew(() => g.play('Super Relocation Program', chosen))).toBe(cards);
        expect(g.me.hand).toContain(chosen);
    });

    it.each([[false, 2], [true, 3]])('Time to Go! with a card under the character: %s → draws %i', async (cardUnder, cards) => {
        const chosen = g.board(HERO);
        if (cardUnder) giveCardUnder(chosen);
        expect(await drew(() => g.play('Time to Go!', chosen))).toBe(cards);
        expect(g.me.play).not.toContain(chosen);
    });

    it('Time to Go! draws nothing with no character of yours to banish', async () => {
        const theirs = g.board(HERO, g.opp);
        expect(await drew(() => g.play('Time to Go!'))).toBe(0);
        expect(g.opp.play).toContain(theirs);
    });
});

describe('about the board', () => {
    it.each([[LOCATION, 0], [BRIDGE, 1]])('Get to Safety! plays %s from the discard and draws %i', async (name, cards) => {
        const location = g.add(g.me, name, ZoneType.Discard);
        expect(await drew(() => g.play('Get to Safety!', location))).toBe(cards);
        expect(g.me.play.map((c: any) => c.instanceId)).toContain(location.instanceId);
    });

    it.each([
        ['a Seven Dwarfs character only', [DWARF], false],
        ['a Seven Dwarfs and a Princess character', [DWARF, PRINCESS], true],
    ])('Right Behind You with %s: free Seven Dwarfs character: %s', async (_label, board, free) => {
        for (const name of board as string[]) g.board(name);
        const dwarf = g.hand(DWARF);
        g.prefer.add(dwarf.instanceId);
        const ink = g.me.inkwell.filter((c: any) => c.ready).length;
        const deck = g.me.deck.length;
        const action = await g.play('Right Behind You');
        expect(deck - g.me.deck.length).toBe(1);
        expect(g.me.play.some((c: any) => c.instanceId === dwarf.instanceId)).toBe(free);
        expect(ink - g.me.inkwell.filter((c: any) => c.ready).length).toBe(action.cost);
    });

    it.each([[false], [true]])('When You Need Help, Just Call with an opponent ahead on characters: %s', async ahead => {
        if (ahead) g.board(HERO, g.opp);
        const character = g.hand(HERO);
        g.prefer.add(character.instanceId);
        await g.play('When You Need Help, Just Call');
        expect(g.me.play.some((c: any) => c.instanceId === character.instanceId)).toBe(ahead);
    });
});

describe('about how the song was sung', () => {
    const sing = async (name: string, singers: any[]) => {
        const song = g.hand(name);
        const ok = await g.h.turnManager.resolveAction({
            type: ActionType.PlayCard, playerId: g.me.id, cardId: song.instanceId, singerIds: singers.map(s => s.instanceId),
        } as any);
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(ok).toBe(true);
    };

    it('What Else Can I Do? gives Ward when sung, not when paid for', async () => {
        const singer = g.board('Maui - Demigod');
        await g.play('What Else Can I Do?');
        expect(granted(singer)).toEqual([]);
        await sing('What Else Can I Do?', [singer]);
        expect(granted(singer)).toEqual(['Ward']);
    });

    it('I2I: each player draws 2 and gains 2 lore; paid for, nobody readies', async () => {
        const bystander = g.board('Maui - Demigod', g.me, { exerted: true });
        const theirs = g.opp.hand.length;
        expect(await drew(() => g.play('I2I'))).toBe(2);
        expect(g.opp.hand.length - theirs).toBe(2);
        expect([g.me.lore, g.opp.lore]).toEqual([2, 7]);
        expect(bystander.ready).toBe(false);
    });

    it('I2I sung by 2 characters readies those two, and they cannot quest', async () => {
        const singers = [g.board('Maui - Demigod'), g.board('Maui - Demigod')];
        const bystander = g.board('Maui - Demigod', g.me, { exerted: true });
        await sing('I2I', singers);
        expect(singers.map(s => s.ready)).toEqual([true, true]);
        expect(bystander.ready).toBe(false);
        await expect(g.quest(singers[0])).rejects.toThrow();
    });
});

describe('Prophetic Vision', () => {
    it('an action on top is played for free, and no lore changes hands', async () => {
        stackDeck(SONG); // draws 2
        const deck = g.me.deck.length;
        await g.play('Prophetic Vision');
        expect(deck - g.me.deck.length).toBe(3);
        expect([g.me.lore, g.opp.lore]).toEqual([0, 5]);
    });

    it('anything else goes to the bottom: each opponent loses 1 lore, you gain 1', async () => {
        stackDeck(HERO);
        const deck = g.me.deck.length;
        await g.play('Prophetic Vision');
        expect(g.me.deck.length).toBe(deck);
        expect([g.me.lore, g.opp.lore]).toEqual([1, 4]);
    });
});

describe('a condition inside "Choose one"', () => {
    it.each(['Firefly Swarm', "Baymax's Healthcare Chip"])('%s keeps the condition on its mode', name => {
        const card: any = name === 'Firefly Swarm' ? g.hand(name) : g.board(name);
        const text = JSON.stringify(card.parsedEffects ?? (g.h.getCard(name) as any).parsedEffects);
        expect(text).toContain('"type":"gate"');
    });
});
