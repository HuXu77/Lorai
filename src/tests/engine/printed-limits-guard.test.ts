import { describe, it, expect } from 'vitest';
import { parseToAbilityDefinition } from '../../engine/ability-parser';
import { ManualOverrides } from '../../engine/parsers/manual-overrides';
import { clean, textUnits } from './conditions/dropped-conditions';
import { fixedGaps, isGap } from './hyperia-city-gaps';

/**
 * Guard against a printed limit that the parse has lost: "banish all opposing characters with 2 ¤ or
 * less" that banishes every opposing character. Every limit a card prints on cards must be somewhere
 * in what that text parses to. (Whether the filter that carries it means something is
 * filter-key-guard's question.)
 *
 * KNOWN_LOST is a RATCHET: it may only shrink. PRINT_LIMITS=1 prints what is found.
 */
const KNOWN_LOST: Record<string, string> = {};

const cards: any[] = require('../../../allCards.json').cards;

const STATS: Record<string, string> = { '¤': 'strength', '⛉': 'willpower', '◊': 'lore' };
const LONG_SUBTYPES = [...new Set(cards.flatMap(card => card.subtypes ?? []))].filter((name: any) => name.includes(' ')) as string[];
const side = (word: string) => word.toLowerCase() === 'less' ? 'max' : 'min';

/** What a text says about which cards it means. */
function printedLimits(text: string): string[] {
    const limits = [
        ...[...text.matchAll(/\bcosts? (\d+) or (less|more)/gi)].map(m => `${side(m[2])} cost ${m[1]}`),
        ...[...text.matchAll(/(total )?(?:¤ )?(\d+) ([¤⛉◊]) or (less|more|greater)/gi)].map(m => `${side(m[4])} ${STATS[m[3]]} ${m[2]}`),
        // "The exerted character" is the one just exerted, and "can challenge ready characters" is a permission.
        ...[...text.matchAll(/(\bthe |challenge )?\b(damaged|undamaged|exerted|ready) (?:opposing |[A-Z]\w+ )*(?:character|item|card|location)/g)]
            .filter(m => m[1] !== 'the ' && !(m[1] && m[2] === 'ready')).map(m => m[2]),
        ...[...text.matchAll(/\bwith (no )?damage\b/g)].map(m => m[1] ? 'undamaged' : 'damaged'),
        ...LONG_SUBTYPES.filter(name => new RegExp(`\\b${name} (?:character|card|item)`).test(text)),
    ];
    return [...new Set(limits)];
}

/** The limits in a parse, in any of the forms the engine reads. */
function parsedLimits(node: any, found = new Set<string>()): Set<string> {
    if (typeof node === 'string') {
        for (const state of ['undamaged', 'damaged', 'exerted']) {
            if (new RegExp(`(?:^|_)${state}(?:_|$)`).test(node)) found.add(state); // has_other_exerted_character
        }
        for (const name of LONG_SUBTYPES) if (node.toLowerCase() === name.toLowerCase()) found.add(name);
        return found;
    }
    if (!node || typeof node !== 'object') return found;
    for (const stat of ['cost', 'strength', 'willpower', 'lore']) {
        for (const bound of ['min', 'max']) {
            const value = node[`${bound}${stat[0].toUpperCase()}${stat.slice(1)}`] ?? node[stat]?.[bound];
            if (value !== undefined) found.add(`${bound} ${stat} ${value}`);
        }
        if (node.costComparison && node[stat] !== undefined) {
            found.add(`${/less/.test(node.costComparison) ? 'max' : 'min'} ${stat} ${node[stat]}`);
        }
    }
    if (node.maxTotalStrength !== undefined) found.add(`max strength ${node.maxTotalStrength}`);
    if (node.type === 'gate_strength') found.add(`min strength ${node.min}`);
    if (node.stat_min) found.add(`min ${node.stat_min.stat} ${node.stat_min.value}`);
    if (node.stat && /^[gl]te$/.test(node.operator)) {
        found.add(`${node.operator === 'gte' ? 'min' : 'max'} ${node.stat} ${node.value ?? node.amount}`);
    }
    if (node.stat && node.minStat !== undefined) found.add(`min ${node.stat} ${node.minStat}`);
    // A term of a counted phrase: { qualifiers: [{ stat, min }], ready }
    for (const { stat, min, max } of node.qualifiers ?? []) {
        if (min !== undefined) found.add(stat === 'damage' ? 'damaged' : `min ${stat} ${min}`);
        if (max !== undefined) found.add(stat === 'damage' ? 'undamaged' : `max ${stat} ${max}`);
    }
    if (node.targetDamaged) found.add('damaged');
    // `exerted: true` on an effect says how a card arrives, not which cards it is about
    if (!/inkwell|play|return/.test(node.type ?? '')) {
        if (node.damaged !== undefined) found.add(node.damaged ? 'damaged' : 'undamaged');
        if (node.exerted) found.add('exerted');
        if (node.ready !== undefined) found.add(node.ready ? 'ready' : 'exerted');
    }
    for (const [key, value] of Object.entries(node)) {
        // Texts kept for the player prove nothing.
        if (!/^(?:rawText|abilityName|text|description|unless)$/.test(key)) parsedLimits(value, found);
    }
    return found;
}

function findLost(all: any[], parse: (card: any) => any[]): string[] {
    const lost = new Set<string>();
    for (const card of all) {
        const whole = ManualOverrides[card.fullName] && [{ text: card.fullText ?? '', only: card }];
        for (const { text, only } of whole || textUnits(card)) {
            if (/to sing this song for free/.test(clean(text))) continue; // who can sing, not whom the song hits
            const printed = printedLimits(clean(text));
            if (!printed.length) continue;
            let abilities: any[] = [];
            try { abilities = parse(only) || []; } catch { /* parser-coverage-guard owns parse failures */ }
            const parsed = parsedLimits(abilities);
            for (const limit of printed) if (!parsed.has(limit)) lost.add(`${card.fullName}: ${limit}`);
        }
    }
    return [...lost].sort();
}

describe('Every limit a card prints is in what it parses to', () => {
    const lost = findLost(cards, parseToAbilityDefinition as any);
    if (process.env.PRINT_LIMITS) process.stdout.write(`\n${lost.length} lost limits\n${lost.join('\n')}\n`);

    it('loses none that is not known', () => {
        const cardOf = (limit: string) => limit.slice(0, limit.lastIndexOf(': '));
        expect(lost.filter(limit => !(limit in KNOWN_LOST) && !isGap('limit', cardOf(limit))), 'these cards hit more than they say').toEqual([]);
        expect(fixedGaps('limit', lost.map(cardOf)), 'fixed: remove them from hyperia-city-gaps.ts').toEqual([]);
        expect(Object.keys(KNOWN_LOST).filter(limit => !lost.includes(limit)), 'fixed: remove them from the list').toEqual([]);
    });

    it('can fail, for every kind of limit', () => {
        const report = (text: string, filter: any) => findLost(
            [{ fullName: 'Fake', type: 'Character', abilities: [{ type: 'triggered', effect: text }] }],
            () => [{ rawText: text, effects: [{ type: 'banish', target: { type: 'chosen_character', filter } }] }],
        );
        for (const [text, filter, limit] of [
            ['Banish chosen character with cost 2 or less.', { maxCost: 2 }, 'max cost 2'],
            ['Banish all characters with 5 ⛉ or more.', { minWillpower: 5 }, 'min willpower 5'],
            ['Banish chosen damaged character.', { damaged: true }, 'damaged'],
            ['Banish chosen exerted Villain character.', { exerted: true, subtype: 'Villain' }, 'exerted'],
            ['Return a Red Panda character card.', { subtype: 'Red Panda' }, 'Red Panda'],
        ] as [string, any, string][]) {
            expect(report(text, filter)).toEqual([]);
            expect(report(text, { subtype: 'Red' })).toEqual([`Fake: ${limit}`]);
        }
        // The same number the other way round is another limit.
        expect(report('Banish chosen character with cost 2 or less.', { minCost: 2 })).toEqual(['Fake: max cost 2']);
    });
});
