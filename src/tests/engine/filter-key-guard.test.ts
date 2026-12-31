import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';
import { parseToAbilityDefinition } from '../../engine/ability-parser';
import { describeUnknownKeys, FILTER_KEYS } from '../../engine/abilities/card-filter';
import { EVENT_FILTER_KEYS } from '../../engine/abilities/event-bus';

/**
 * Guard against filters that do not mean what the card says.
 *
 * `matchesFilter` ignores a key it does not know, so the filter matches MORE cards than printed ("chosen
 * exerted character" could be any character). A known key with a value no card can have
 * (`subtype: 'opposing'`) matches nothing. A description written on a target next to its `filter`
 * is not read at all. This walks every filter and target every real card parses to.
 *
 * KNOWN_WRONG is a RATCHET: it may only shrink. Do not add a line: have the parser write a key that exists, or
 * teach `matchesFilter` the new meaning. PRINT_FILTERS=1 prints what is found.
 */
const KNOWN_WRONG: Record<string, string> = {
    'cardType on the target': 'Fortunate Hit, Tamatoa: opponent-interaction-family.ts reads it there',
    'mine on the target': 'the same two cards',
    characters: 'Metal Scorpion: a number for each kind, read by each_player_chooses',
    items: 'Metal Scorpion',
    locations: 'Metal Scorpion',
};

const cards: any[] = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../allCards.json'), 'utf8')).cards;

const lower = (value: unknown) => String(value).toLowerCase();
const INKS = ['amber', 'amethyst', 'emerald', 'ruby', 'sapphire', 'steel'];
const SUBTYPES = new Set([...INKS, ...cards.flatMap(card => card.subtypes ?? []).map(lower)]);
const CARD_TYPES = new Set(['character', 'item', 'location', 'action', 'song', 'non_character']);
const KEYWORDS = new Set(['alert', 'bodyguard', 'boost', 'challenger', 'evasive', 'reckless', 'resist', 'rush', 'shift',
    'sing together', 'singer', 'support', 'vanish', 'ward']);
const SIDES = new Set(['self', 'opponent', 'you']);
const PLACES = new Set(['play', 'hand', 'discard', 'deck', 'inkwell', 'location']);

/** The values a key can have. A key that is not here can have any. */
const VALUES: Record<string, Set<string>> = {
    type: CARD_TYPES, cardType: CARD_TYPES, cardTypes: CARD_TYPES,
    subtype: SUBTYPES, subtypes: SUBTYPES, classification: SUBTYPES, classifications: SUBTYPES,
    keyword: KEYWORDS, hasKeyword: KEYWORDS, owner: SIDES, controller: SIDES, zone: PLACES,
    at_location: new Set(['self', 'true', 'false']),
    costComparison: new Set(['less_or_equal', 'greater_or_equal', 'equal']),
};

/** Descriptions the resolver does read from the target itself, by target type. */
const ON_TARGET: Record<string, string[]> = {
    all_items: ['mine'], all_locations: ['mine'], other_locations: ['mine'],
    all_characters: ['other'], all_my_characters: ['other'], play: ['cardType'],
};

function problemsIn(filter: any, extraKeys: Iterable<string> = []): string[] {
    if (!filter || typeof filter !== 'object') return [];
    const extra = new Set(extraKeys);
    if (['and', 'or', 'not'].includes(filter.type)) {
        return [filter.filters, filter.filter].flat().filter(Boolean).flatMap(inner => problemsIn(inner, extra));
    }
    return [
        ...describeUnknownKeys(filter).filter(key => !extra.has(key)),
        ...(filter.not ? problemsIn(filter.not) : []),
        ...Object.entries(filter).flatMap(([key, value]) => VALUES[key] && value !== undefined
            ? [value].flat().filter(v => !VALUES[key].has(lower(v))).map(v => `${key}=${v}`) : []),
    ];
}

function problemsInTrigger(filter: any): string[] {
    if (!filter || typeof filter !== 'object') return [];
    const parts = [filter.or, filter.source, filter.target].flat().filter(part => part && typeof part === 'object');
    return [...problemsIn(filter, EVENT_FILTER_KEYS), ...parts.flatMap(part => problemsIn(part, EVENT_FILTER_KEYS))];
}

function problemsOnTarget(target: any): string[] {
    if (typeof target?.type !== 'string') return [];
    return Object.keys(target)
        .filter(key => key !== 'type' && key !== 'filter' && FILTER_KEYS.has(key) && !ON_TARGET[target.type]?.includes(key))
        .map(key => `${key} on the target`);
}

/** Every problem in an ability, wherever effects, conditions and granted abilities put their filters. */
function problems(node: any): string[] {
    if (Array.isArray(node)) return node.flatMap(problems);
    if (!node || typeof node !== 'object') return [];
    return Object.entries(node).flatMap(([key, value]) => {
        if (key === 'triggerFilter') return problemsInTrigger(value);
        const nested = problems(value);
        if (/filter$/i.test(key)) {
            return [...[value].flat().flatMap(filter => problemsIn(filter)), ...nested];
        }
        return /target$/i.test(key) ? [...problemsOnTarget(value), ...nested] : nested;
    });
}

function find(all: any[], parse: (card: any) => any[]): Record<string, string[]> {
    const found: Record<string, Set<string>> = {};
    for (const card of all) {
        let abilities: any[] = [];
        try { abilities = parse(card) || []; } catch { /* parser-coverage-guard owns parse failures */ }
        for (const problem of problems(abilities)) (found[problem] ??= new Set()).add(card.fullName);
    }
    return Object.fromEntries(Object.entries(found).sort().map(([problem, names]) => [problem, [...names].sort()]));
}

const list = (found: Record<string, string[]>) =>
    Object.entries(found).map(([problem, names]) => `  ${problem} (${names.length}): ${names.join('; ')}`).join('\n');

describe('Every filter a card parses to means something', () => {
    const found = find(cards, parseToAbilityDefinition as any);
    if (process.env.PRINT_FILTERS) {
        process.stdout.write(`\n${Object.keys(found).length} problems on ${new Set(Object.values(found).flat()).size} cards\n${list(found)}\n`);
    }

    it('finds no key nothing reads and no value no card has', () => {
        const fresh = Object.fromEntries(Object.entries(found).filter(([problem]) => !(problem in KNOWN_WRONG)));
        expect(Object.keys(fresh).length, `These filters match the wrong cards:\n${list(fresh)}`).toBe(0);
        expect(Object.keys(KNOWN_WRONG).filter(problem => !found[problem]), 'fixed: remove them from the list').toEqual([]);
    });

    it('can fail, wherever a filter can be written', () => {
        const report = (ability: any) => Object.keys(find([{ fullName: 'Fake' }], () => [ability]));
        const bad = { status: 'exerted' };
        for (const effect of [
            { type: 'banish', target: { type: 'chosen_character', filter: bad } },
            { type: 'choose_one', options: [{ effects: [{ type: 'search_deck', filter: { type: 'or', filters: [bad] } }] }] },
            { type: 'draw', condition: { type: 'presence', filter: { not: bad } } },
            { type: 'grant_triggered_ability', ability: { triggerFilter: { or: [bad] } } },
        ]) {
            expect(report({ effects: [effect] })).toEqual(['status']);
        }
        const target = (value: any) => report({ effects: [{ type: 'banish', target: value }] });
        expect(target({ type: 'chosen_character', filter: { cardType: 'racer character' } })).toEqual(['cardType=racer character']);
        expect(target({ type: 'chosen_character', filter: { subtypes: ['Villain', 'opposing'] } })).toEqual(['subtypes=opposing']);
        expect(target({ type: 'chosen_character', damaged: true })).toEqual(['damaged on the target']);
        // An event has more to it than its card, but only for a trigger.
        expect(report({ triggerFilter: { fromZone: 'play' } })).toEqual([]);
        expect(target({ type: 'chosen_character', filter: { fromZone: 'play' } })).toEqual(['fromZone']);
    });
});
