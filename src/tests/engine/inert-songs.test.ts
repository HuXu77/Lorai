import { TestHarness } from '../engine-test-utils';
import { ActionType } from '../../engine/models';
import { parseToAbilityDefinition } from '../../engine/ability-parser';

/**
 * Execution tests for songs that used to be INERT (APP-701).
 *
 * ⚠️ The inert ratchet measures PARSE OUTPUT — a song leaves it as soon as it parses to any
 * non-sing effect, working or not. The APP-701 rule: the baseline may only drop for a card with
 * a passing EXECUTION test. These are those tests.
 */
describe('formerly-inert songs actually do something', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initGame([], []);
        h.turnManager.game.state.phase = 'Main';
    });

    const ISLANDS = 'The Islands I Pulled from the Sea';

    it('premise: The Islands parses to a real (non-sing) effect', () => {
        const card = (h as any).loader.getAllCards().find((c: any) => c.fullName === ISLANDS);
        expect(card, 'card in DB').toBeDefined();
        const defs: any[] = parseToAbilityDefinition(card) as any[];
        const effectTypes = defs.flatMap(d => (d.effects || []).map((e: any) => e.type));
        expect(effectTypes, 'has a search_deck effect, not just sing machinery').toContain('search_deck');
    });

    it('The Islands: searches the deck for a location and puts it into hand', async () => {
        const p1 = h.getPlayer(h.p1Id);
        // Deck holds a location plus a decoy non-location.
        h.setDeck(h.p1Id, ['Never Land - Mermaid Lagoon', 'Mickey Mouse - True Friend']);
        h.setHand(h.p1Id, [ISLANDS]);
        h.setInk(h.p1Id, 5);

        const song = p1.hand.find(c => c.name.startsWith('The Islands'))!;
        const handBefore = p1.hand.length;

        await h.turnManager.resolveAction({ type: ActionType.PlayCard, playerId: h.p1Id, cardId: song.instanceId });

        const location = p1.hand.find(c => c.type === 'Location');
        expect(location, 'the location was fetched into hand').toBeDefined();
        expect(location!.name).toContain('Never Land');
        // The location left the deck; the decoy non-location (a Character) was not fetched.
        expect(p1.deck.some(c => c.type === 'Location'), 'no location left in deck').toBe(false);
        expect(p1.deck.some(c => c.type === 'Character'), 'non-location decoy stays in deck').toBe(true);
        // Song played (left hand), location gained: net hand size is (before − song + location).
        expect(p1.hand.length).toBe(handBefore - 1 + 1);
    });
});
