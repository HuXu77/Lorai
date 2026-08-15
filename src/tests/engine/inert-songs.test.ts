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

    // --- We Know the Way ---
    // "Shuffle chosen card from your discard into your deck. Reveal the top card. If it has the
    // same name as the chosen card, you may play it for free; otherwise put it into your hand."
    const WKTW = 'We Know the Way';

    const discardCard = (ownerId: string, name: string) => {
        const c = h.createCard(ownerId, { name, type: 'Character' as any });
        c.zone = 'discard' as any;
        h.getPlayer(ownerId).discard.push(c);
        return c;
    };

    it('premise: We Know the Way parses to the we_know_the_way effect', () => {
        const card = (h as any).loader.getAllCards().find((c: any) => c.fullName === WKTW);
        expect(card, 'card in DB').toBeDefined();
        const defs: any[] = parseToAbilityDefinition(card) as any[];
        const effectTypes = defs.flatMap(d => (d.effects || []).map((e: any) => e.type));
        expect(effectTypes).toContain('we_know_the_way');
    });

    it('same-name branch: reveals a matching top card and plays it for free', async () => {
        const p1 = h.getPlayer(h.p1Id);
        // Deck starts EMPTY and the discard holds one Aladdin. The chosen Aladdin is shuffled into
        // the empty deck, so it is deterministically the (only) top card — its name matches the
        // chosen card's, firing the same-name branch. One card total avoids the harness's
        // positional-instanceId collision between two same-named cards.
        h.setDeck(h.p1Id, []);
        discardCard(h.p1Id, 'Aladdin - Street Rat');

        // Answer both prompts: pick the discard card, then accept the free play.
        h.turnManager.registerChoiceHandler(h.p1Id, (req: any) => {
            const isYesNo = req.type === 'yes_no' || (req.options || []).some((o: any) => o.id === 'yes');
            const selected = isYesNo ? 'yes' : (req.options || [])[0]?.id;
            return { requestId: req.id, playerId: req.playerId, selectedIds: [selected], declined: false, timestamp: Date.now() };
        });

        const playBefore = p1.play.length;
        await h.turnManager.resolveEffect(p1, { type: 'we_know_the_way' } as any, undefined);

        expect(p1.play.length, 'the matching revealed card was played for free').toBe(playBefore + 1);
        expect(p1.play.some(c => /Aladdin/.test(c.name)), 'an Aladdin entered play').toBe(true);
        expect(p1.discard.length, 'the chosen discard card left the discard').toBe(0);
        expect(p1.deck.length, 'the only card was revealed and played, leaving the deck empty').toBe(0);
    });

    it('different-name branch: puts the revealed top card into hand', async () => {
        const p1 = h.getPlayer(h.p1Id);
        // Empty discard → no chosen card → no name can match → the revealed top goes to hand.
        h.setDeck(h.p1Id, ['Mickey Mouse - True Friend']);
        p1.discard.length = 0;

        const handBefore = p1.hand.length;
        await h.turnManager.resolveEffect(p1, { type: 'we_know_the_way' } as any, undefined);

        expect(p1.hand.length, 'the revealed card went to hand').toBe(handBefore + 1);
        expect(p1.hand.some(c => /Mickey/.test(c.name)), 'Mickey is in hand').toBe(true);
        expect(p1.deck.length, 'deck is now empty').toBe(0);
    });
});
