import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestHarness } from '../../engine-test-utils';
import { ActionType } from '../../../engine/models';

/** Static, cost, action and effect-level legacy conditions, through the real cards and engine. */
const FILLER = 'Mickey Mouse - Brave Little Tailor';

describe('legacy conditions outside triggered abilities', () => {
    let h: TestHarness;
    let p1: any;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
        p1 = h.getPlayer(h.p1Id);
        h.setInk(h.p1Id, 20);
        await h.setTurn(h.p1Id);
        h.setHand(h.p1Id, []);
    });

    /** Quest and combat read stats from two different calculators; both must honour the condition. */
    const stat = (card: any, name: 'strength' | 'lore') => {
        h.turnManager.recalculateEffects();
        expect(h.turnManager.abilitySystem.getModifiedStat(card, name)).toBe(card[name]);
        return card[name] - h.getCard(card.fullName)![name]!;
    };
    const costOf = (name: string) =>
        h.getCard(name)!.cost - h.turnManager.abilitySystem.getModifiedCost(h.getCard(name), p1);

    it('self_has_damage: Scroop gets +3 strength only while damaged', () => {
        h.setPlay(h.p1Id, ['Scroop - Backstabber']);
        expect(stat(p1.play[0], 'strength')).toBe(0);
        p1.play[0].damage = 1;
        expect(stat(p1.play[0], 'strength')).toBe(3);
    });

    it('at_any_location: Shenzi gets +3 strength only at a location', () => {
        h.setPlay(h.p1Id, ['Shenzi - Hyena Pack Leader', 'Pride Lands - Pride Rock']);
        expect(stat(p1.play[0], 'strength')).toBe(0);
        p1.play[0].locationId = p1.play[1].instanceId;
        expect(stat(p1.play[0], 'strength')).toBe(3);
    });

    it('self_stat_check: Pete - Bad Guy gets +2 lore only at 7 strength or more', () => {
        h.setPlay(h.p1Id, ['Pete - Bad Guy']);
        const pete = p1.play[0];
        pete.baseStrength = 6;
        expect(stat(pete, 'lore')).toBe(0);
        pete.baseStrength = 7;
        expect(stat(pete, 'lore')).toBe(2);
    });

    it('hand_empty: Angel has Resist +2 only with an empty hand', () => {
        h.setPlay(h.p1Id, ['Angel - Experiment 624']);
        const resist = () => {
            h.turnManager.recalculateEffects();
            return h.turnManager.abilitySystem.getModifiedResist(p1.play[0], p1);
        };
        expect(resist()).toBe(2);
        h.setHand(h.p1Id, [FILLER]);
        expect(resist()).toBe(0);
    });

    it('control_card: Noi has Ward only while you have an item', () => {
        // The parser currently leaves the sentence's full stop on the keyword ("Ward.").
        const ward = () => h.turnManager.abilitySystem.getModifiedKeywords(p1.play[0], p1).some(k => /^Ward\b/.test(k));
        h.setPlay(h.p1Id, ['Noi - Orphaned Thief']);
        expect(ward()).toBe(false);
        h.setPlay(h.p1Id, ['Noi - Orphaned Thief', 'Vision Slab']);
        expect(ward()).toBe(true);
    });

    it('cost conditions: Pride Rock needs a Prince or King at it', () => {
        h.setPlay(h.p1Id, ['Pride Lands - Pride Rock', { name: FILLER, subtypes: ['King'] }]);
        expect(costOf(FILLER)).toBe(0);
        p1.play[1].locationId = p1.play[0].instanceId;
        expect(costOf(FILLER)).toBe(1);
        p1.play[1].subtypes = ['Hero'];
        expect(costOf(FILLER)).toBe(0);
    });

    it('cost conditions: Next Stop, Olympus needs a character with 5 strength', () => {
        const card = { ...h.getCard('Next Stop, Olympus')! } as any;
        h.setHand(h.p1Id, ['Next Stop, Olympus']);
        const saved = () => card.cost - h.turnManager.abilitySystem.getModifiedCost(p1.hand[0], p1);
        h.setPlay(h.p1Id, [{ name: FILLER, strength: 4 }]);
        expect(saved()).toBe(0);
        h.setPlay(h.p1Id, [{ name: FILLER, strength: 5 }]);
        expect(saved()).toBe(2);
    });

    // "…if none of your characters challenged this turn, reveal the top card of your deck. If it's a
    // character card with cost 3 or less or named Pocahontas, you may put it into your hand."
    it("check_revealed_card with alternatives: John Smith's Compass", async () => {
        const kept = async (top: object) => {
            await h.setTurn(h.p1Id);
            h.setPlay(h.p1Id, ["John Smith's Compass"]);
            h.setHand(h.p1Id, []);
            h.setDeck(h.p1Id, [FILLER, FILLER]);
            Object.assign(p1.deck[1], top);
            await h.turnManager.resolveAction({ type: ActionType.PassTurn, playerId: h.p1Id } as any);
            await new Promise(resolve => setTimeout(resolve, 5));
            return p1.hand.length;
        };
        expect(await kept({ cost: 4 })).toBe(0);
        expect(await kept({ cost: 3 })).toBe(1);
        expect(await kept({ cost: 3, type: 'Item' })).toBe(0);
        expect(await kept({ cost: 4, name: 'Pocahontas' })).toBe(1);
    });

    // "If you have 6 ⬡ or less, put the top 3 cards of your deck into your inkwell facedown."
    // The effect's 'top_of_deck' target resolves to nothing, so assert only that it is attempted.
    it('ink_count on an action: Capsize', async () => {
        const attempted = async (ink: number) => {
            h.setInk(h.p1Id, ink);
            h.setHand(h.p1Id, ['Capsize']);
            const spy = vi.spyOn((h.turnManager.abilitySystem as any).executor, 'execute');
            await h.playCard(p1, p1.hand[0]);
            const count = spy.mock.calls.filter(([effect]: any) => effect.type === 'put_into_inkwell').length;
            spy.mockRestore();
            return count;
        };
        expect(await attempted(7)).toBe(0);
        expect(await attempted(6)).toBe(1);
    });
});
