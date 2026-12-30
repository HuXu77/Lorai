import { describe, it, expect } from 'vitest';
import { parseToAbilityDefinition } from '../../../engine/ability-parser';
import { evaluateOutcome, parseOutcomeClause, recordOutcome } from '../../../engine/conditions/outcome';

const parse = (effect: string) => parseToAbilityDefinition(
    { id: 1, name: 'Fake', fullName: 'Fake - Test', type: 'Character', abilities: [{ effect }] } as any) as any[];

describe('Outcome conditions', () => {
    it('fail closed', () => {
        const context: any = {};
        const ask = (rest: any) => evaluateOutcome({ type: 'outcome', ...rest }, context);
        expect(ask({ step: 'banished' })).toBe(false); // never happened
        recordOutcome(context, 'banished', []);
        expect(ask({ step: 'banished' })).toBe(false); // happened to nothing
        recordOutcome(context, 'banished', [{ name: 'Tod', type: 'Character' }]);
        expect(ask({ step: 'banished' })).toBe(true);
        expect(ask({ step: 'no_such_step' })).toBe(false);
        expect(ask({ step: 'banished', filter: { name: 'Tod', moon: 'full' } })).toBe(false);
    });

    it('do not guess at a clause that is not fully understood', () => {
        expect(parseOutcomeClause('a character named Aladdin is chosen')).not.toBeNull();
        expect(parseOutcomeClause('a very tall character is chosen')).toBeNull();
        expect(parseOutcomeClause('that card is a Princess character card')).toBeNull(); // no step to refer to
        expect(parseOutcomeClause('you have a location in play', 'returned')).toBeNull();
    });

    it('keep a clause visible to the dropped-condition guard when the reward is unknown', () => {
        const [ability] = parse('When you play this character, you may remove up to 2 damage from chosen character. '
            + 'If you removed damage this way, dance a jig.');
        expect(JSON.stringify(ability?.effects ?? [])).not.toContain('outcome');
    });

    it('put an activated ability in one resolution, so later steps can see earlier ones', () => {
        const [ability] = parse('⟳ — Remove up to 2 damage from chosen character. If you removed damage this way, gain 1 lore.');
        expect(ability.effects).toHaveLength(1);
        expect(ability.effects[0].type).toBe('sequence');
    });
});
