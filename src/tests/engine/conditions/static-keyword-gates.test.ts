import { describe, it, expect, beforeEach } from 'vitest';
import { Game, VANILLA } from './turn-history-game';

/** Roadmap 2.9: a card's own keyword grant only counts while the ability's condition holds. */

const PLAIN = 'Maui - Demigod'; // no abilities, 8 willpower
const SONG = 'Friends on the Other Side'; // draws 2 cards
let g: Game;
beforeEach(async () => { g = await Game.start(); });

const keywords = (card: any): string[] => g.h.turnManager.abilitySystem.getModifiedKeywords(card, g.me);
const challenges = (attacker: any, target: any) => g.challenge(attacker, target).then(() => true, () => false);

/** Discard a card through the player's own zone mover, the way every discard effect does. */
async function discardOne() {
    const { moveCardToZone } = await import('../../../engine/state');
    const { ZoneType } = await import('../../../engine/models');
    moveCardToZone(g.me, g.hand(VANILLA), ZoneType.Discard);
}

describe("Powerline - Musical Superstar: \"If you've played a song this turn, … gains Rush this turn\"", () => {
    it('without a song: no Rush, and cannot challenge the turn it is played', async () => {
        const target = g.board(PLAIN, g.opp, { exerted: true });
        const powerline = await g.play('Powerline - Musical Superstar');
        expect(keywords(powerline)).not.toContain('Rush');
        expect(await challenges(powerline, target)).toBe(false);
        expect(target.damage).toBe(0);
    });

    it('after a song: Rush, and challenges the turn it is played', async () => {
        const target = g.board(PLAIN, g.opp, { exerted: true });
        await g.play(SONG);
        const powerline = await g.play('Powerline - Musical Superstar');
        expect(keywords(powerline)).toContain('Rush');
        expect(await challenges(powerline, target)).toBe(true);
        expect(target.damage).toBe(4);
    });
});

describe('Maximus - Relentless Stallion: "If you discarded a card this turn, … gains Challenger +2"', () => {
    it.each([[false, 4], [true, 6]])('discarded: %s → deals %i damage', async (discarded, damage) => {
        const maximus = g.board('Maximus - Relentless Stallion');
        const target = g.board(PLAIN, g.opp, { exerted: true });
        if (discarded) await discardOne();
        expect(keywords(maximus).some(k => k.startsWith('Challenger'))).toBe(discarded);
        await g.challenge(maximus, target);
        expect(target.damage).toBe(damage);
    });
});

describe('Granted Challenger counts in the challenge', () => {
    it.each([[false, 1], [true, 4]])('Kakamora - Band of Pirates with another Pirate: %s', async (pirate, damage) => {
        const kakamora = g.board('Kakamora - Band of Pirates');
        const target = g.board(PLAIN, g.opp, { exerted: true });
        if (pirate) g.board('Captain Hook - Forceful Duelist');
        await g.challenge(kakamora, target);
        expect(target.damage).toBe(damage);
    });
});
