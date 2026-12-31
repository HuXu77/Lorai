import { describe, expect, it } from 'vitest';
import { parseToAbilityDefinition } from '../../engine/ability-parser';
import { textUnits } from './conditions/dropped-conditions';
import { fixedGaps, Guard, HUNNY_RESCUE_GAPS, HYPERIA_CITY_GAPS, isGap } from './hyperia-city-gaps';

/** Losses in the new sets that no other guard sees, because the rest of the card still parses. */
const cards: any[] = require('../../../allCards.json').cards.filter((card: any) => ['14', 'Q3'].includes(card.setCode));

/** Everything in a parse but the texts kept for the player. */
const meaning = (abilities: any[]) => JSON.stringify(abilities, (key, value) => /^(?:rawText|abilityName|text|description)$/.test(key) ? undefined : value);
const parse = (card: any) => (parseToAbilityDefinition(card) ?? []) as any[];
const printed = (text: string) => text.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ');

/** Keyword abilities included: "Shift Remove 2 ink drops". */
const texts = (card: any) => [
    ...textUnits(card),
    ...(card.abilities ?? []).filter((a: any) => a.type === 'keyword').map((a: any) =>
        ({ text: a.fullText, only: { ...card, abilities: [a], fullTextSections: [a.fullText] } })),
];
const lost = (word: RegExp, inParse: RegExp, units: (card: any) => any[] = texts) => (card: any, read = parse) =>
    units(card).some(({ text, only }) => word.test(printed(text)) && !inParse.test(meaning(read(only))));

const DETECTORS: [Guard, (card: any, read?: typeof parse) => boolean][] = [
    // parser-coverage-guard asks this of songs, but misses those with a line break in "sing this song"
    ['inert action', (card, read = parse) => card.type === 'Action' && read(card).every(ability =>
        (ability.effects ?? []).every((effect: any) => /sing/.test(effect.type)))],
    ['unread ability', (card, read = parse) => textUnits(card).some(({ only }) => read(only).length === 0)],
    ['ink drop', lost(/ink drop/i, /ink_?drop/i)],
    // The card loader reads it as a printed keyword (Mickey Mouse - Best in Town)
    ['adventurous', lost(/adventurous/i, /adventurous/i, textUnits)],
];

describe('What the new sets still lose', () => {
    it.each(DETECTORS)('%s: only cards on the list', (guard, isWrong) => {
        const wrong = [...new Set(cards.filter(card => isWrong(card)).map(card => card.fullName))];
        expect(wrong.filter(name => !isGap(guard, name))).toEqual([]);
        expect(fixedGaps(guard, wrong), 'fixed: remove them from hyperia-city-gaps.ts').toEqual([]);
    });

    it.each([['14', HYPERIA_CITY_GAPS], ['Q3', HUNNY_RESCUE_GAPS]])('lists only cards of set %s', (set, gaps) => {
        const names = new Set(cards.filter(card => card.setCode === set).map(card => card.fullName));
        expect(Object.keys(gaps).filter(name => !names.has(name))).toEqual([]);
    });

    it('can fail', () => {
        const [inert, unread, inkDrop, adventurous] = DETECTORS.map(([, isWrong]) => isWrong);
        const card = (text: string) => ({ fullName: 'Fake', type: 'Action', fullTextSections: [text] });
        const effects = (...types: string[]) => () => [{ rawText: 'Get 1 ink drop', effects: types.map(type => ({ type })) }];
        expect(inert(card(''), effects('alternate_sing_cost'))).toBe(true);
        expect(inert(card(''), effects('alternate_sing_cost', 'draw'))).toBe(false);
        expect(unread(card('Draw a card.'), () => [])).toBe(true);
        expect(unread(card('Draw a card.'), effects('draw'))).toBe(false);
        expect(inkDrop(card('Draw a card. Get 1 ink drop.'), effects('draw'))).toBe(true);
        expect(inkDrop(card('Draw a card. Get 1 ink drop.'), effects('draw', 'get_ink_drops'))).toBe(false);
        expect(adventurous(card('Chosen character gains Adventurous.'), effects('draw'))).toBe(true);
    });
});
