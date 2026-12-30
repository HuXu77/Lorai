import { describe, it, expect } from 'vitest';
import { parseClause } from '../../../engine/conditions';
import { BOARD_RULES } from '../../../engine/conditions/board';

describe('board conditions: parsing', () => {
    it.each([
        ['you have a location in play', 'gate_card_count'],
        ['you have an item in play', 'gate_card_count'],
        ['you have any characters in play with 5 ¤ or more', 'gate_card_count'],
        ['you have another character with 4 ⛉ or more in play', 'gate_card_count'],
        ['you have 2 or more other Toy characters in play', 'gate_card_count'],
        ['you have no other characters in play', 'gate_card_count'],
        ['you have a Seven Dwarfs or Princess character in play', 'gate_card_count'],
        ['you have a character named Woody or Jessie in play', 'gate_card_count'],
        ['you have a character with cost 5 or more in play', 'gate_card_count'],
        ['you have a character with Evasive in play', 'gate_card_count'],
        ['an opponent has 2 or more ready characters in play', 'gate_card_count'],
        ['a Hero character is in play', 'gate_card_count'],
        ["there's a song card in your discard", 'gate_card_count'],
        ['you have a card named Pull the Lever! in your discard', 'gate_card_count'],
        ['chosen opponent has more cards in their hand than you', 'gate_compare_card_totals'],
        ['you have fewer cards in your inkwell than an opponent', 'gate_compare_card_totals'],
        ['an opponent has 0 lore', 'gate_lore_total'],
        ['you have 10 or more lore', 'gate_lore_total'],
        ['this character has 3 or more damage', 'gate_self_damage'],
        ['he has no damage', 'gate_self_damage'],
        ["there's a card under this character", 'gate_self_card_under'],
        ['all cards in your inkwell are exerted', 'gate_inkwell_exerted'],
    ])('understands "%s"', (clause, type) => {
        expect(parseClause(clause)?.map(c => c.type)).toEqual([type]);
    });

    it.each([
        // qualifiers we do not know
        'you have a stealthy character in play',
        'you have a character in play with stealth',
        'you have a character with more ¤ than each opposing character in play',
        'you have an Evasive character in play', // a keyword, not a subtype
        'you have a character named Elsa at a location in play',
        // somewhere other than the zone we would look in
        'you have a character here',
        'you have a character named Mama Odie here',
        'you have a character card in play',
        'you have a character in your discard',
        // a trailing qualifier that could belong to either half
        'you have a Hero character or a Pirate character in play with damage',
        // missing or unknown amounts
        'you have characters in play',
        'you have exactly 2 characters in play',
        // someone else's cards
        'each opponent has a character in play',
        'they have more than 3 cards in their hand',
        'you have more cards in their hand than each opponent',
        'an opponent has more cards in their hand than an opponent',
        // about another card, or about the past
        'they have no damage',
        "there's a card under that character",
        'he had a card under him',
        'that card is a Princess character card',
        'a character was banished this turn',
        'you have a character in play this turn',
        '',
    ])('refuses "%s"', clause => {
        expect(BOARD_RULES.map(rule => rule.parse(clause)).filter(Boolean)).toEqual([]);
    });

    it('does not swallow a second clause into a name', () => {
        const conditions = parseClause('you have a character named Dewey in play and you have an item in play')!;
        expect(conditions).toHaveLength(2);
        expect(conditions[0].terms[0].names).toEqual(['Dewey']);
        expect(conditions[1].terms[0].types).toEqual(['item']);
    });

    it('requires every name for "characters named X and Y", and any name for "X or Y"', () => {
        expect(parseClause('you have characters named Dewey and Louie in play')![0])
            .toMatchObject({ eachTerm: true, terms: [{ names: ['Dewey'] }, { names: ['Louie'] }] });
        expect(parseClause('you have a character named Lumiere or Cogsworth in play')![0].terms[0].names)
            .toEqual(expect.arrayContaining(['Lumiere', 'Cogsworth']));
    });
});
