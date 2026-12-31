import { beforeEach, describe, expect, it } from 'vitest';
import { Game, VANILLA } from './conditions/turn-history-game';
import { CardInstance, ZoneType } from '../../engine/models';
import { moveCardToZone } from '../../engine/state';

/**
 * A character that another was shifted onto is a card under it (rule 5.1.1.6), and what effects did
 * to it stays with the character on top (rule 8.10.5).
 */

let g: Game;
beforeEach(async () => { g = await Game.start(); });

const ROBOT = 'Omnidroid - V.8', V10 = 'Omnidroid - V.10';
const STITCH = 'Stitch - New Dog', ROCK_STAR = 'Stitch - Rock Star';
const shift = (name: string, target: CardInstance) => g.play(name, undefined, { shiftOnto: target });
const strength = (card: CardInstance) => g.h.turnManager.abilitySystem.getModifiedStat(card, 'strength');
const lore = (card: CardInstance) => g.h.turnManager.abilitySystem.getModifiedStat(card, 'lore');
const resist = (card: CardInstance) => g.h.turnManager.abilitySystem.getModifiedResist(card, g.me);
const keywords = (card: CardInstance) => g.h.turnManager.abilitySystem.getModifiedKeywords(card, g.me).map((k: string) => k.toLowerCase());

describe('a covered character is a card under the new one', () => {
    it('Omnidroid - V.10: Resist +2 when shifted, not when played', async () => {
        expect(resist(await g.play(V10))).toBe(0);
        expect(resist(await shift(V10, g.board(ROBOT)))).toBe(2);
    });

    it('Mickey Mouse - Brave Little Prince gets his bonus when shifted', async () => {
        const mickey = await shift('Mickey Mouse - Brave Little Prince', g.board('Mickey Mouse - True Friend'));
        expect(strength(mickey)).toBe(5);
    });

    it('Hiro Hamada - Armor Designer: only the Floodborn characters with a card under them', async () => {
        g.board('Hiro Hamada - Armor Designer');
        const alone = g.board(ROCK_STAR);
        const shifted = await shift(ROCK_STAR, g.board(STITCH));
        expect(keywords(shifted)).toEqual(expect.arrayContaining(['evasive', 'ward']));
        expect(keywords(alone)).not.toContain('ward');
    });

    it('Webby Vanderquack - Knowledge Seeker counts a shifted character', async () => {
        const webby = g.board('Webby Vanderquack - Knowledge Seeker');
        const before = lore(webby);
        await shift(ROCK_STAR, g.board(STITCH));
        expect(lore(webby)).toBe(before + 1);
    });

    it('Time to Go! draws 3 for a shifted character', async () => {
        const stitch = await shift(ROCK_STAR, g.board(STITCH));
        const before = g.me.hand.length;
        await g.play('Time to Go!', stitch);
        expect(g.me.hand.length).toBe(before + 3);
        expect(g.me.discard).toContain(stitch);
    });

    it('a stack of three comes out whole, as fresh cards', async () => {
        const v8 = g.board(ROBOT, g.me, { damage: 1 });
        const v10 = await shift(V10, v8);
        g.answer = () => ['no']; // it may return them to your hand
        const ultimate = await shift('Omnidroid - Ultimate Iteration', v10);
        g.answer = undefined;
        await g.play('Come Out and Fight!', ultimate);
        expect(g.me.deck).toEqual(expect.arrayContaining([v8, v10]));
        expect([v8.damage, v10.damage, ultimate.damage]).toEqual([0, 0, 1]);

        // V.10 comes back without a card under it
        moveCardToZone(g.me, v10, ZoneType.Play);
        g.h.turnManager.abilitySystem.registerCard(v10);
        g.h.turnManager.recalculateEffects();
        expect(resist(v10)).toBe(0);
    });

    it('Come Out and Fight! puts the covered character on the bottom of the deck', async () => {
        const dog = g.board(STITCH);
        const stitch = await shift(ROCK_STAR, dog);
        await g.play('Come Out and Fight!', stitch);
        expect(g.me.deck).toContain(dog);
        expect(g.me.play).toContain(stitch);
        await g.play('Time to Go!', stitch);
        expect(g.me.discard).not.toContain(dog);
    });

    it('Visiting Christmas Past puts it into the inkwell, exerted', async () => {
        const dog = g.board(STITCH);
        await shift(ROCK_STAR, dog);
        g.answer = c => c.options?.some((o: any) => o.id === dog.instanceId) ? [dog.instanceId] : undefined;
        await g.play('Visiting Christmas Past');
        expect(g.me.inkwell).toContain(dog);
        expect(dog.ready).toBe(false);
    });

    it('cards put under a character by Boost stay under the one shifted onto it', async () => {
        const goofy = g.board('Goofy - Ghost of Jacob Marley');
        const under = g.add(g.me, VANILLA, ZoneType.Deck);
        g.me.deck.splice(g.me.deck.indexOf(under), 1);
        (goofy as any).meta = { ...(goofy as any).meta, cardsUnder: [under] };
        (goofy as any).cardsUnder = (goofy as any).meta.cardsUnder;
        const top = await shift('Goofy - Galumphing Gumshoe', goofy);
        await g.play('Time to Go!', top);
        expect(g.me.discard).toEqual(expect.arrayContaining([top, goofy, under]));
        expect(g.me.discard.filter((c: any) => c === under)).toHaveLength(1);
    });
});

describe('effects on a covered character stay with the one on top', () => {
    it('strength and keywords this turn, and they end with it', async () => {
        const dog = g.board(STITCH);
        await g.play('Prepare to Board!', dog); // +2 this turn
        await g.play('Work Together', dog); // Support this turn
        const stitch = await shift(ROCK_STAR, dog);
        expect(strength(stitch)).toBe(5);
        expect(keywords(stitch)).toContain('support');
        await g.pass();
        expect(strength(stitch)).toBe(3);
        expect(keywords(stitch)).not.toContain('support');
    });

    it('Resist until the start of your next turn', async () => {
        const dog = g.board(STITCH);
        await g.play('Nearly Indestructible', dog);
        const stitch = await shift(ROCK_STAR, dog);
        expect(resist(stitch)).toBe(2);
        await g.pass();
        expect(resist(stitch)).toBe(2);
        await g.pass();
        expect(resist(stitch)).toBe(0);
    });

    it("I'm Stuck!: the character on top can't ready either", async () => {
        const dog = g.board(STITCH, g.me, { exerted: true });
        await g.pass();
        await g.play("I'm Stuck!", dog);
        (g.h.turnManager.game.state as any).turnPlayerId = g.me.id; // Shifted before the ready step
        const stitch = await shift(ROCK_STAR, dog);
        (g.h.turnManager.game.state as any).turnPlayerId = g.opp.id;
        await g.pass();
        expect(stitch.ready).toBe(false);
    });

    it('Hero Work: a granted trigger works once, for the character on top', async () => {
        const dog = g.board(STITCH);
        await g.play('Hero Work');
        const stitch = await shift(ROCK_STAR, dog);
        await g.challenge(stitch, g.board(ROBOT, g.opp, { exerted: true }));
        expect(g.me.lore).toBe(1);
    });

    it('Rapunzel - Ready for Adventure: the next damage is still prevented', async () => {
        const dog = g.board(STITCH);
        g.prefer.add(dog.instanceId);
        await g.quest(g.board('Rapunzel - Ready for Adventure'));
        const stitch = await shift(ROCK_STAR, dog);
        await g.play('Hot Potato', stitch); // 2 damage
        expect(stitch.damage).toBe(0);
        await g.play('Hot Potato', stitch);
        expect(stitch.damage).toBe(2);
    });

    it('Meilin Lee - Superficially Obedient: the character shifted on top gains Evasive until your next turn', async () => {
        const below = g.board('Meilin Lee - Superficially Obedient');
        expect(keywords(await shift('Meilin Lee - Popular Red Panda', below))).toContain('evasive');
        await g.pass(); // Temporary Shift: the one on top returns to the hand
        expect(keywords(below)).toContain('evasive');
        await g.pass();
        expect(keywords(below)).not.toContain('evasive');
    });

    it('Ming Lee - Overprotective Parent: a character shifted on top stops an opposing one from readying', async () => {
        const theirs = g.board(ROCK_STAR, g.opp, { exerted: true });
        await shift('Ming Lee - Giant Red Panda', g.board('Ming Lee - Overprotective Parent'));
        await g.pass();
        expect(theirs.ready).toBe(false);
    });

    it('its own text does not: Singer, Bodyguard and Resist stay below', async () => {
        const ariel = await shift('Ariel - Sonic Warrior', g.board('Ariel - Spectacular Singer')); // Singer 5
        ariel.cost = 1; // what is left is what she would have kept
        expect(g.h.turnManager.getSingingValue(ariel)).toBe(1);
        expect(keywords(await shift('Simba - Pride Protector', g.board('Simba - Protective Cub')))).not.toContain('bodyguard');
        const omnidroid = await shift(V10, g.board(ROBOT));
        expect(resist(await shift('Omnidroid - Ultimate Iteration', omnidroid))).toBe(2); // its own, not 4
    });
});
