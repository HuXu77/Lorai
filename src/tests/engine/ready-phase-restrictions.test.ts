import { describe, expect, it } from 'vitest';
import { Game } from './conditions/turn-history-game';

/** Only "can't ready" stops a card from readying. Other restrictions that last into the turn do not. */
describe('readying under a restriction', () => {
    for (const [restrictionType, readies] of [
        ['cant_challenge', true], ['cant_quest', true], ['cant_be_challenged', true], ['cant_ready', false],
    ] as const) {
        it(`${restrictionType}: ${readies ? 'readies' : 'stays exerted'}`, async () => {
            const g = await Game.start();
            const target = g.board('Pumbaa - Friendly Warthog', g.opp, { exerted: true });
            g.h.turnManager.addActiveEffect({
                id: 'test', type: 'restriction', restrictionType, targetCardIds: [target.instanceId], duration: 'next_turn',
                sourcePlayerId: g.me.id, timestamp: 0,
            } as any);
            await g.pass();
            expect(target.ready).toBe(readies);
        });
    }

    it('John Silver - Ship\'s Cook stops a challenge, not the readying', async () => {
        const g = await Game.start();
        const target = g.board('Pumbaa - Friendly Warthog', g.opp, { exerted: true });
        g.prefer.add(target.instanceId);
        await g.play('John Silver - Ship\'s Cook');
        const mine = g.board('Mickey Mouse - True Friend', g.me, { exerted: true });
        await g.pass();
        expect(target.ready).toBe(true);
        expect(g.h.turnManager.canChallenge(target, mine)).toBe(false);
    });
});
