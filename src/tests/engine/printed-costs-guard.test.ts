import { describe, it, expect } from 'vitest';
import { parseToAbilityDefinition } from '../../engine/ability-parser';
import { activationCost, isActivated } from '../../engine/game-actions/use-ability';
import type { ActivationCost } from '../../engine/models';
import { clean } from './conditions/dropped-conditions';
import { fixedGaps, isGap } from './hyperia-city-gaps';

/**
 * Guard against an activated ability that is lost, or that costs less than it says. Everything before
 * the "—" is a cost: each part of it must be in the ability's `activationCost`, which must ask for
 * nothing else. The same goes for an ability given to other characters: “⟳ — Draw a card”.
 *
 * KNOWN_WRONG is a RATCHET: it may only shrink. PRINT_COSTS=1 prints what is found.
 */
const KNOWN_WRONG: Record<string, string> = {};

const cards: any[] = require('../../../allCards.json').cards;

/** Each part of a printed cost, as the cost the engine should ask for. Written apart from the parser on purpose. */
function expected(part: string): ActivationCost | null {
    const text = part.trim().toLowerCase();
    const number = Number(text.match(/\d+/)?.[0] ?? 1);
    if (text === '⟳') return { exert: true };
    if (text.startsWith('⟳ chosen character here')) return { exertOther: { cardType: 'character', here: true, damage: number } };
    if (text.startsWith('⟳ one of your')) {
        const [type, subtype] = text.replace('⟳ one of your ', '').replace(/s$/, '').split(' ').reverse();
        return { exertOther: { cardType: type, ...(subtype && { subtype: subtype[0].toUpperCase() + subtype.slice(1) }) } };
    }
    if (/⬡$/.test(text)) return { ink: number };
    if (text.startsWith('banish this')) return { banish: true };
    if (text.startsWith('banish')) {
        const type = /item/.test(text) ? 'item' : 'character';
        return { banish: true, banishTarget: /other/.test(text) ? `other_${type}` : type, ...(number > 1 && { banishCount: number }) };
    }
    if (/discard/.test(text)) {
        const type = text.match(/(character|item|action|location) card/)?.[1];
        return { discard: number, ...(type && { discardType: type }) };
    }
    if (/^reveal \d+ cards with the same name in your hand$/.test(text)) return { revealSameName: number };
    if (/^deal \d+ damage to this/.test(text)) return { damageSelf: number };
    return null;
}

/** The cost a text prints: before a "—", or in "Once during your turn, you may <pay> to …". */
function printedCost(text: string): string[] | null {
    const once = text.match(/\bonce (?:during your|per) turn, you may (?:pay (\d+ ⬡) to|((?:choose and )?discard an? (?:\w+ )?card) to|(⟳ chosen character here and deal them \d+ damage) to)/i);
    if (once) return [once[1] ?? once[2] ?? once[3]];
    const before = text.split(' — ')[0];
    if (before === text || /“/.test(before)) return null;
    return before.split(', ');
}

/** Every ability this card gives to others, wherever it is in the parse. */
const grantedIn = (node: any): any[] => !node || typeof node !== 'object' ? []
    : node.type === 'grant_activated_ability' ? [node.ability] : Object.values(node).flatMap(grantedIn);

function findWrong(all: any[], parse: (card: any) => any[]): Record<string, string> {
    const wrong: Record<string, string> = {};
    for (const card of all) {
        if (card.type === 'Action') continue;
        const texts = (card.abilities ?? []).filter((a: any) => a.type !== 'keyword').map((a: any) =>
            clean(a.fullText || a.effect || '').replace(a.name ? `${clean(a.name)} ` : '', ''));
        const granted: string[][] = texts.flatMap((text: string) => [...text.matchAll(/“([^”]*?) — /g)].map(m => m[1].split(', ')));
        const printed = texts.map(printedCost).filter(Boolean) as string[][];
        if (printed.length + granted.length === 0) continue;
        let abilities: any[] = [];
        try { abilities = parse(card) || []; } catch { /* parser-coverage-guard owns parse failures */ }
        const usable = abilities.filter(a => isActivated(a) && a.effects?.length && a.keyword?.toLowerCase() !== 'boost');
        // A free one is "Once during your turn, you may <do something>".
        const costs = usable.map(activationCost).filter(cost => Object.values(cost).some(Boolean));
        const sorted = (list: any[]) => list.map(cost => JSON.stringify(Object.entries(cost).filter(([, value]) => value).sort())).sort();
        const wanted = (list: string[][]) => sorted(list.map(parts =>
            Object.assign({}, ...parts.map(part => expected(part) ?? { [`not understood: ${part}`]: true }))));
        for (const [has, needs] of [
            [sorted(costs), wanted(printed)],
            [sorted(grantedIn(abilities).filter(a => a.effects?.length).map(activationCost)), wanted(granted)],
        ]) {
            if (JSON.stringify(has) !== JSON.stringify(needs)) wrong[card.fullName] = `prints ${needs.join(' and ')}, costs ${has.join(' and ')}`;
        }
    }
    return wrong;
}

describe('Every activated ability can be used, for what it prints', () => {
    const wrong = findWrong(cards, parseToAbilityDefinition as any);
    if (process.env.PRINT_COSTS) {
        process.stdout.write(`\n${Object.keys(wrong).length} wrong\n${Object.entries(wrong).map(([name, why]) => `${name}: ${why}`).join('\n')}\n`);
    }

    it('has no wrong cost that is not known', () => {
        expect(Object.fromEntries(Object.entries(wrong).filter(([name]) => !(name in KNOWN_WRONG) && !isGap('cost', name)))).toEqual({});
        expect(fixedGaps('cost', Object.keys(wrong)), 'fixed: remove them from hyperia-city-gaps.ts').toEqual([]);
        expect(Object.keys(KNOWN_WRONG).filter(name => !(name in wrong)), 'fixed: remove them from the list').toEqual([]);
    });

    it('can fail: a lost ability, a lost part, and a part that is not printed', () => {
        const effects = [{ type: 'draw', amount: 1 }];
        const report = (...abilities: any[]) => Object.keys(findWrong(
            [{ fullName: 'Fake', type: 'Item', abilities: [{ name: 'NAME', fullText: 'NAME ⟳, 2 ⬡, Banish 2 of your items — Draw a card.' }] }],
            () => abilities,
        ));
        const [exert, ink, banish] = [{ type: 'exert' }, { type: 'ink', amount: 2 }, { type: 'banish', target: 'item', amount: 2 }];
        const ability = (...costs: any[]) => ({ type: 'activated', costs, effects });
        expect(report(ability(exert, ink, banish))).toEqual([]);
        for (const bad of [
            [], [{ ...ability(exert, ink, banish), type: 'static' }], [{ ...ability(exert, ink, banish), effects: [] }],
            [ability(ink, banish)], [ability(exert, ink)], [ability(exert, ink, { ...banish, amount: 1 })],
            [ability(exert, ink, { type: 'banish', target: 'self' })], [ability(exert, ink, banish, { type: 'discard', amount: 1 })],
        ]) {
            expect(report(...bad)).toEqual(['Fake']);
        }
    });

    it('can fail: an ability given to others that is lost, or read as the card\'s own', () => {
        const ability = { type: 'activated', costs: [{ type: 'exert' }], effects: [{ type: 'draw', amount: 1 }] };
        const report = (...abilities: any[]) => Object.keys(findWrong(
            [{ fullName: 'Fake', type: 'Item', abilities: [{ name: 'NAME', fullText: 'NAME Your characters gain “⟳ — Draw a card.”' }] }],
            () => abilities,
        ));
        expect(report({ type: 'static', effects: [{ type: 'grant_activated_ability', ability }] })).toEqual([]);
        expect(report()).toEqual(['Fake']);
        expect(report(ability)).toEqual(['Fake']);
    });
});
