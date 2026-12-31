import { beforeEach, describe, expect, it } from 'vitest';
import { CardInstance } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/** When what a card does ends, and who can sing meanwhile. Every card is played. */

const PLAIN = 'Magic Broom - Lively Sweeper'; // 2 ¤, 4 ⛉, no abilities
const SONG_3 = 'Friends on the Other Side'; // draw 2 cards
const SONG_1 = 'A Very Merry Unbirthday'; // each opponent mills 2

let g: Game;
beforeEach(async () => { g = await Game.start(); });

/** Decline whatever is asked. */
const decline = () => { g.answer = () => []; };
const sings = (singer: CardInstance, song: string) => g.play(song, undefined, { singer }).then(() => true, () => false);

describe('a stat change "until the start of your next turn"', () => {
    /** 5 ¤, chosen by `act`: what it is after that, on the opponent's turn, and on your next one. */
    const strengths = async (act: (chosen: CardInstance) => Promise<unknown>) => {
        const chosen = g.board(VANILLA, g.opp);
        g.prefer.add(chosen.instanceId);
        await act(chosen);
        const now = chosen.strength;
        await g.pass();
        const theirTurn = chosen.strength;
        await g.pass();
        return [now, theirTurn, chosen.strength];
    };

    it.each(['Priya Mangal - Immovable Fan', 'Roo - Littlest Pirate'])('%s, when played', async name => {
        expect(await strengths(chosen => g.play(name, chosen))).toEqual([3, 3, 5]);
    });
    it('Cogsworth - Majordomo, when he quests', async () => {
        const cogsworth = g.board('Cogsworth - Majordomo');
        expect(await strengths(() => g.quest(cogsworth))).toEqual([3, 3, 5]);
    });
    it('Record Player, when you play a song', async () => {
        g.board('Record Player');
        expect(await strengths(() => g.play(SONG_3))).toEqual([3, 3, 5]);
    });
    it('Jessie - Lively Cowgirl, when you pay 2 or less for a card', async () => {
        g.board('Jessie - Lively Cowgirl');
        expect(await strengths(() => g.play('Pawpsicle'))).toEqual([4, 4, 5]);
    });
    it('Vanellope von Schweetz - Sugar Rush Princess, on all opposing characters', async () => {
        g.board('Vanellope von Schweetz - Sugar Rush Princess');
        expect(await strengths(() => g.play('Ariel - Spectacular Singer'))).toEqual([4, 4, 5]);
    });
    it('Dopey - Always Playful, when he is banished', async () => {
        const dopey = g.board('Dopey - Always Playful');
        const other = g.board('Doc - Leader of the Seven Dwarfs');
        const before = other.strength!;
        await g.play('Dragon Fire', dopey);
        expect(other.strength).toBe(before + 2);
        await g.pass();
        expect(other.strength).toBe(before + 2);
        await g.pass();
        expect(other.strength).toBe(before);
    });

    it.each([
        ['Priya Mangal - Immovable Fan'], ['Roo - Littlest Pirate'],
    ])('%s: "you may" is declined by choosing nobody', async name => {
        const theirs = g.board(VANILLA, g.opp);
        decline();
        const played = await g.play(name);
        expect([theirs.strength, played.strength]).toEqual([5, 1]);
    });
    it('"this turn" still ends with the turn (Marie - Favored Kitten)', async () => {
        const marie = g.board('Marie - Favored Kitten');
        expect(await strengths(() => g.quest(marie))).toEqual([3, 5, 5]);
    });
    it('Grandmother Fa - Spirited Elder chooses only characters of yours', async () => {
        g.board(PLAIN, g.opp);
        await g.quest(g.board('Grandmother Fa - Spirited Elder'));
        expect(g.asked.flatMap(choice => choice.options).filter(o => o.card?.ownerId === g.opp.id && o.valid !== false)).toEqual([]);
    });
});

it('Gantu - Experienced Enforcer: nobody sings until the start of your next turn, those who come later neither', async () => {
    const mine = g.board(PLAIN);
    const theirs = g.board(PLAIN, g.opp);
    await g.play('Gantu - Experienced Enforcer');
    expect(await sings(mine, SONG_1)).toBe(false);
    await g.pass();
    expect(await sings(theirs, SONG_1)).toBe(false);
    expect(await sings(g.board(PLAIN, g.opp), SONG_1)).toBe(false);
    await g.pass();
    expect(await sings(mine, SONG_1)).toBe(true);
});

describe('Singer N while …', () => {
    it.each([
        // the card, the N, its cost, what turns it on
        ['Miguel Rivera - Street Musician', 3, 1, () => g.me.addCardToZone(g.hand(SONG_1), 'Discard')],
        ['Chief Bogo - Gazelle Fan', 6, 4, () => g.board('Gazelle - Pop Star')],
        ['Mickey Mouse - Amber Champion', 8, 4, () => { g.board('Ariel - Spectacular Singer'); g.board('Ariel - Spectacular Singer'); }],
    ] as [string, number, number, () => unknown][])('%s', async (name, singer, cost, condition) => {
        const card = g.board(name);
        const value = () => g.h.turnManager.getSingingValue(card);
        expect(value()).toBe(cost);
        condition();
        expect(value()).toBe(singer);
    });

    it('Miguel sings a song with cost 3 only with a song in the discard', async () => {
        const miguel = g.board('Miguel Rivera - Street Musician');
        expect(await sings(miguel, SONG_3)).toBe(false);
        await g.play(SONG_1);
        expect(miguel.lore).toBe(2);
        expect(await sings(miguel, SONG_3)).toBe(true);
    });
});

it('Nick Wilde - Inquisitive Harbormaster gives Adventurous until the start of your next turn', async () => {
    const nick = g.board('Nick Wilde - Inquisitive Harbormaster');
    const theirs = g.board(PLAIN, g.opp);
    const target = g.board(PLAIN, g.me, { exerted: true });
    g.prefer.add(theirs.instanceId);
    await g.quest(nick);
    expect(theirs.keywords).toContain('Adventurous');

    await g.pass();
    expect(g.h.turnManager.canChallenge(theirs, target)).toBe(false);
    expect(g.h.turnManager.passProblem(g.opp.id)).toMatch(/Adventurous and must quest/);
    await g.quest(theirs);
    await g.pass();
    expect(g.active).toBe(g.me);
    expect(theirs.keywords).not.toContain('Adventurous');
});

it('Nick Wilde may give it to nobody', async () => {
    const nick = g.board('Nick Wilde - Inquisitive Harbormaster');
    const theirs = g.board(PLAIN, g.opp);
    decline();
    await g.quest(nick);
    expect([nick, theirs].flatMap(card => card.keywords)).not.toContain('Adventurous');
});

it("Mamá Imelda's Blessing: -1 ¤ and no singing for the chosen character, until the start of your next turn", async () => {
    const blessing = g.board("Mamá Imelda's Blessing");
    const theirs = g.board(PLAIN, g.opp);
    const other = g.board(PLAIN, g.opp);
    await g.use(blessing, theirs);
    await g.pass();
    expect([theirs.strength, other.strength]).toEqual([1, 2]);
    expect([await sings(theirs, SONG_1), await sings(other, SONG_1)]).toEqual([false, true]);
    await g.pass();
    expect(theirs.strength).toBe(2);
    await g.pass();
    expect(await sings(theirs, SONG_1)).toBe(true);
});
