import { describe, expect, it } from 'vitest';
import { parseToAbilityDefinition } from '../../engine/ability-parser';

/** "Put a … card from your discard on the top or bottom of your deck" */
describe('A card from the discard back into the deck', () => {
    const effectOf = (effect: string) => (parseToAbilityDefinition(
        { id: 2001, name: 'Test', type: 'Character', abilities: [{ type: 'triggered', effect }] } as any)[0] as any).effects[0];

    it.each([
        ['you may put a song card from your discard on the top of your deck', 'put_on_top', 'song', true],
        ['put an action card from your discard on the bottom of your deck', 'put_on_bottom', 'action', undefined],
    ])('%s', (text, type, cardType, upTo) => {
        const effect = effectOf(`When you play this character, ${text}.`);
        expect(effect).toMatchObject({ type, target: { type: 'chosen_card_in_discard', filter: { cardType } } });
        expect(effect.target.upTo).toBe(upTo);
    });
});
