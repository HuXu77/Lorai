import { describe, it, expect, beforeEach } from 'vitest';
import { TestHarness } from '../../engine-test-utils';
import { ActionType } from '../../../engine/models';

/** End-to-end proof that a gate stops the ability on the real play path — and lets it through. */
describe('ability gates', () => {
    let h: TestHarness;
    let p1: any;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
        p1 = h.getPlayer(h.p1Id);
        h.setInk(h.p1Id, 20);
        h.setDeck(h.p1Id, Array(5).fill('Mickey Mouse - Brave Little Tailor'));
        await h.setTurn(h.p1Id);
    });

    const TAFFYTA = 'Taffyta Muttonfudge - Crowd Favorite'; // "if you have a location in play, each opponent loses 1 lore"

    it('board condition: unmet does nothing, met resolves', async () => {
        const p2 = h.getPlayer(h.p2Id) as any;
        p2.lore = 3;
        h.setHand(h.p1Id, [TAFFYTA]);
        h.setPlay(h.p1Id, []);
        await h.playCard(p1, p1.hand[0]);
        expect(p2.lore).toBe(3);

        h.setHand(h.p1Id, [TAFFYTA]);
        h.setPlay(h.p1Id, ['Pride Lands - Pride Rock']);
        await h.playCard(p1, p1.hand[0]);
        expect(p2.lore).toBe(2);
    });

    // "Whenever this character quests, if you played another character this turn, gain 1 lore."
    it('turn-history condition: looks at what was played earlier this turn', async () => {
        const loreFromQuesting = async (playFirst: boolean) => {
            h.setPlay(h.p1Id, ['Minnie Mouse - Practical Traveler']);
            const minnie = p1.play[0];
            h.turnManager.abilitySystem.registerCard(minnie);
            if (playFirst) {
                h.setHand(h.p1Id, ['Mickey Mouse - Brave Little Tailor']);
                await h.playCard(p1, p1.hand[0]);
            }
            const before = p1.lore;
            await h.turnManager.resolveAction({
                type: ActionType.Quest, playerId: h.p1Id, cardId: minnie.instanceId,
            } as any);
            return p1.lore - before - minnie.lore;
        };

        expect(await loreFromQuesting(false)).toBe(0);
        expect(await loreFromQuesting(true)).toBe(1);
    });
});
