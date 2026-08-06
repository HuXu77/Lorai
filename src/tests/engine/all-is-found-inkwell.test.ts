import { TestHarness } from '../engine-test-utils';
import { ZoneType } from '../../engine/models';
import type { CardInstance } from '../../engine/models';

/**
 * Execution test for "All Is Found" — APP-701.
 *
 * "Put up to 2 cards from your discard into your inkwell facedown and exerted."
 *
 * ⚠️ WHY THIS FILE EXISTS. The inert-song ratchet in `parser-coverage-guard.test.ts` measures
 * PARSE OUTPUT: a song stops counting as inert as soon as it parses to any non-sing effect
 * type. So a song can leave that list while still doing nothing at runtime. This song was
 * removed from the list with no execution coverage, which is exactly that gap.
 *
 * The rule: the inert baseline may only drop for a card that has a passing EXECUTION test.
 * This is that test.
 */
describe('All Is Found — discard into inkwell', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    function discardCard(playerId: string, name: string, instanceId: string): CardInstance {
        const base: any = h.getCard(name);
        if (!base) throw new Error(`Card not found: ${name}`);
        return {
            ...base,
            instanceId,
            ownerId: playerId,
            zone: ZoneType.Discard,
            ready: true,
            damage: 0,
            turnPlayed: 0,
            meta: {},
        } as CardInstance;
    }

    it('moves the chosen discard cards into the inkwell, exerted', async () => {
        const p1 = h.getPlayer(h.p1Id);
        const song: any = h.getCard('All Is Found');
        expect(song, 'All Is Found missing from allCards.json').toBeDefined();

        p1.discard = [
            discardCard(h.p1Id, 'Mickey Mouse - True Friend', 'd1'),
            discardCard(h.p1Id, 'Mickey Mouse - True Friend', 'd2'),
            discardCard(h.p1Id, 'Mickey Mouse - True Friend', 'd3'),
        ];
        p1.inkwell = [];

        // Answer any target choice by taking every option offered, so the assertion below
        // measures what the EFFECT allows rather than what this handler happens to pick.
        const offered: number[] = [];
        h.turnManager.registerChoiceHandler(h.p1Id, async (choice: any) => {
            offered.push((choice.options || []).length);
            return {
                requestId: choice.id,
                playerId: h.p1Id,
                selectedIds: (choice.options || []).map((o: any) => o.id),
                timestamp: Date.now(),
            };
        });

        const songInstance = h.createCard(p1, {
            name: song.fullName,
            type: song.type,
            ...song,
        } as any);

        await h.turnManager.abilitySystem.executeActionCard(songInstance, p1);

        const movedCount = p1.inkwell.length;
        const remainingDiscard = p1.discard.length;

        // The song moved SOMETHING out of the discard and into the inkwell. That is the
        // minimum bar for "not inert" — and it is the bar the parse-based ratchet cannot check.
        expect(movedCount, 'no card reached the inkwell — the song is still inert').toBeGreaterThan(0);
        expect(remainingDiscard).toBe(3 - movedCount);

        // Everything that arrived came from the discard and is exerted, per the card text.
        for (const card of p1.inkwell) {
            expect(card.zone).toBe(ZoneType.Inkwell);
            expect(card.ready, 'cards enter the inkwell exerted').toBe(false);
        }

        // "up to 2" is the ceiling. More than 2 would be a rules break.
        expect(movedCount, 'the card says UP TO 2 — moving more breaks the rule').toBeLessThanOrEqual(2);
    });
});
