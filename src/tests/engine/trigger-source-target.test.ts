import { TestHarness } from '../engine-test-utils';
import { parseToAbilityDefinition } from '../../engine/ability-parser';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * `trigger_source` — "they" in "Whenever you play a character, THEY gain Resist +1".
 *
 * It is the card that caused the trigger, and a plain synonym of `trigger_card`. It had no
 * case in `_resolveTargetsInternal`, so it fell to `default: return []` and 8 cards' keyword
 * grants applied to nobody, silently. (APP-612)
 */
describe('Target type: trigger_source', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    it('is registered as implemented', () => {
        expect(isTargetTypeImplemented('trigger_source')).toBe(true);
    });

    it('the cards that use it still parse to it', () => {
        // If the parser stops emitting this type the test above keeps passing while the
        // cards break, so pin the actual producers.
        const fieldOfIce: any = h.getCard('Field of Ice');
        expect(fieldOfIce, 'Field of Ice missing from allCards.json').toBeDefined();

        const defs = parseToAbilityDefinition(fieldOfIce);
        const targets: string[] = [];
        const walk = (n: any) => {
            if (!n || typeof n !== 'object') return;
            if (Array.isArray(n)) return n.forEach(walk);
            if (n.target?.type) targets.push(n.target.type);
            Object.values(n).forEach(walk);
        };
        walk(defs);

        // "ICY DEFENSE Whenever you play a character, they gain Resist +1..."
        expect(targets).toContain('trigger_source');
    });

    it('resolves to the triggering card and not to bystanders', async () => {
        const p1 = h.getPlayer(h.p1Id);

        // Field of Ice is a location: "Whenever you play a character, they gain Resist +1
        // until the start of your next turn."
        h.setPlay(h.p1Id, ['Field of Ice', 'Mickey Mouse - True Friend']);
        h.setInkwell(h.p1Id, Array(10).fill('Mickey Mouse - True Friend'));
        h.setHand(h.p1Id, ['Stitch - Rock Star']);

        const bystander = p1.play.find((c: any) => c.name?.includes('Mickey Mouse'));
        const played = p1.hand[0];

        await h.playCard(p1, played);

        const inPlay = p1.play.find((c: any) => c.instanceId === played.instanceId);
        expect(inPlay, 'the character should have entered play').toBeDefined();

        const keywordsOf = (card: any) =>
            h.turnManager.abilitySystem.getActiveKeywords?.(card)
            ?? [...(card.keywords || []), ...(card.baseKeywords || [])];

        const playedKeywords = keywordsOf(inPlay).map((k: string) => String(k).toLowerCase());
        expect(
            playedKeywords.some((k: string) => k.includes('resist')),
            'the character that triggered the ability should have gained Resist'
        ).toBe(true);

        // The bystander was already in play, so it never triggered the ability.
        const bystanderKeywords = keywordsOf(bystander).map((k: string) => String(k).toLowerCase());
        expect(
            bystanderKeywords.some((k: string) => k.includes('resist')),
            'a character already in play must NOT gain the buff'
        ).toBe(false);
    });
});
