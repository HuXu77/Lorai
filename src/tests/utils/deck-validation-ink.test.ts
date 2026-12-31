import { expect, it } from 'vitest';
import { validateDeck } from '../../utils/deck-validation';

/** "You can have other Hunny characters in your deck regardless of ink type." Christopher Robin is Amethyst-Sapphire. */
const ROBIN = 'Christopher Robin - Hunny Sage';
const HUNNY = ['Kanga - Hunny Bard', 'Lumpy - Hunny Druid', 'Roo - Hunny Rogue', 'Tigger - Hunny Barbarian', 'Owl - Hunny Ranger'];

it.each([
    ['Hunny characters of any ink with him', [ROBIN, ROBIN, ...HUNNY], true],
    ['not without him', HUNNY, false],
    ['not other characters; his own ink counts', [ROBIN, 'Kuzco - Picky Customer'], false],
])('%s', (_, deck, valid) => {
    expect(validateDeck(deck).isValid).toBe(valid);
});
