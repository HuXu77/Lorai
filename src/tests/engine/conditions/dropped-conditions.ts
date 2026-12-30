import { parseToAbilityDefinition } from '../../../engine/ability-parser';
import { ManualOverrides } from '../../../engine/parsers/manual-overrides';
import { hasLegacyCondition } from '../../../engine/conditions';

const allCards = require('../../../../allCards.json');

/**
 * Abilities whose text says "if …" but whose parse result carries no trace of a condition, so the
 * effect happens unconditionally. Text heuristic: expect a few false positives.
 */
export function findDroppedConditions(): string[] {
    const seen = new Set<string>();
    const dropped: string[] = [];
    for (const card of allCards.cards) {
        if (seen.has(card.fullName) || ManualOverrides[card.fullName]) continue;
        seen.add(card.fullName);
        for (const ability of card.abilities || []) {
            if (ability.type === 'keyword') continue;
            const text = (ability.effect || ability.fullText || '').replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ');
            const clause = text.match(/(?:^|, |— |\. )if (?!you do|they do|able|he does|she does)([^,.]+)/i);
            if (!clause) continue;
            let defs: any[] = [];
            try {
                defs = parseToAbilityDefinition({ ...card, abilities: [ability], fullTextSections: [ability.fullText] }) as any[];
            } catch { /* parser-coverage-guard owns parse failures */ }
            if (defs.length === 0) continue;
            const shape = JSON.stringify(defs.map(d => ({ ...d, rawText: undefined, abilityName: undefined, gate: undefined })))
                .replace(/"condition":"if_you_do",?/g, '');
            const represented = defs.every(d => d.gate?.length) || hasLegacyCondition(defs)
                || /condition|_if|if_|otherwise|require|reveal|instead/i.test(shape);
            if (!represented) dropped.push(`[${card.setCode}] ${card.fullName} :: if ${clause[1].trim()}`);
        }
    }
    return dropped;
}
