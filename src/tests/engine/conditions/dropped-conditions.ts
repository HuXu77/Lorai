import { parseToAbilityDefinition } from '../../../engine/ability-parser';
import { ManualOverrides } from '../../../engine/parsers/manual-overrides';
import { hasLegacyCondition } from '../../../engine/conditions';
import { forbiddenActions } from '../../../engine/abilities/static-restrictions';

const allCards = require('../../../../allCards.json');

/**
 * "If an effect would cause you to discard …, you don't discard" (Kronk - Laid Back): the "if" says
 * which event is replaced, and is honoured when the ability forbids that event.
 */
const replacesEvent = (clause: string, defs: any[]): boolean =>
    /\bwould cause you to discard\b/i.test(clause)
    && defs.some(d => d.effects?.some((e: any) => forbiddenActions(e).includes('discard')));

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
                || /condition|_if|if_|otherwise|require|reveal|instead/i.test(shape)
                || replacesEvent(clause[1], defs);
            if (!represented) dropped.push(`[${card.setCode}] ${card.fullName} :: if ${clause[1].trim()}`);
        }
    }
    return dropped;
}

/**
 * The check above reads only "if", only abilities in the `abilities` array, and only the first
 * printing of each card. `findDroppedClauses` covers the rest:
 *
 * - `while`:   "while …", "unless …" and "as long as …", on any printing
 * - `reprint`: an "if …" on a later printing whose wording differs from the first one
 * - `action`:  any clause on an action whose text is in `fullTextSections`
 * - `later`:   an "if …" after the first one in an ability, or in the middle of a sentence
 * - `loose`:   an "if …" the check above passes only because its shape test is loose: "during your
 *              turn" in `eventConditions` looks like a condition to it
 */
export type ClauseGroup = 'while' | 'reprint' | 'action' | 'later' | 'loose';

export interface DroppedClause {
    group: ClauseGroup;
    card: string;
    clause: string;
    /** The roadmap item that owns it, or 'open' when nothing does yet. */
    reason: string;
}

const CLAUSES = /(^|, |— |\. |• |: | )(if|while|unless|as long as) (?!you do\b|they do\b|able\b|he does\b|she does\b|this character had any name)([^,.“”]+)/gi;

export const clean = (text: string) => text.replace(/\([^)]*\)/g, '').replace(/\b(Mr|Mrs|Dr)\./g, '$1').replace(/\s+/g, ' ').trim();

/** Conditions that are parsed but that the code applying the effect cannot answer yet. */
const NOT_EVALUATED: [RegExp, string][] = [
    [/^(?:while_here|at_location|while_at_this_location)$/, '2.12 location buffs'],
    [/^(?:while_being_challenged|self_being_challenged|being_challenged|while_challenging_location)$/, '2.16 combat-time'],
];

/** Every condition in a parse result, whatever format it is written in. */
function conditionsIn(node: any): any[] {
    if (!node || typeof node !== 'object') return [];
    if (Array.isArray(node)) return node.flatMap(conditionsIn);
    return Object.entries(node).flatMap(([key, value]) => {
        if (key === 'gate') return value as any[];
        if (/^(?:condition|conditions|eventConditions)$/.test(key)) {
            return [value].flat().filter(Boolean).flatMap((c: any) =>
                c.conditions ?? c.gate ?? [typeof c === 'string' ? { type: c } : c]);
        }
        return conditionsIn(value);
    });
}

/** Ways to represent a clause that are not a condition: a price, a duration, or where it happens. */
function representedOtherwise(kind: string, clause: string, defs: any[]): boolean {
    const shape = JSON.stringify(defs, (key, value) => /^(?:rawText|abilityName|text|description|eventConditions|duration)$/.test(key) ? undefined : value)
        .replace(/"condition":(?:"if_you_do"|\{"type":"(?:during_your_turn|my_turn|opponents?_turn|if_you_do)"\}),?/g, '');
    if (kind === 'unless') return /"unlessPay"|"type":"unless"|owner_of_chosen/.test(shape);
    if (kind === 'if') return /conditional|_if|if_|otherwise|require|reveal|instead/i.test(shape)
        || replacesEvent(clause, defs);
    if (/\bhere$/.test(clause)) return /"location(?:Id)?":|"at_location":"self"|characters_here|characters_at_location|"usableWhile"/.test(shape);
    if (/^this (?:item|location) is in play$/.test(clause)) return defs.some(d => /while_(?:source_)?in_play|"whileCondition"/.test(JSON.stringify(d)));
    // Checked against the running challenge when the damage is dealt (Pushing Boundaries)
    if (/^challenging\b/.test(clause) && /"no_damage_while_challenging"/.test(shape)) return true;
    return /"whileCondition"|"at_location":true|selfExerted/.test(shape);
}

/** Why a clause is not honoured, or null when it is. */
function whyDropped(kind: string, clause: string, defs: any[], card: any): string | null {
    const owner = /being challenged|^challenging /.test(clause) ? '2.16 combat-time'
        : /\bhere$/.test(clause) && defs.every(d => d.type === 'static') ? '2.12 location buffs'
        : card.type !== 'Action' && defs.every(d => d.type === 'activated') ? '2.13 activated abilities'
        : 'open';
    const traced = hasLegacyCondition(defs) || defs.every(d => d.gate?.length);
    if (!traced && !representedOtherwise(kind, clause, defs)) return owner;
    if (kind === 'if') return null;
    for (const def of defs) {
        // isRestricted says which character it asks about, so a restriction "while here" works.
        const effects = (def.effects ?? []).filter((e: any) => !/restriction|^cant_/.test(e.type));
        for (const condition of effects.length && def.type === 'static' ? conditionsIn([{ condition: def.condition }, effects]) : []) {
            const reason = NOT_EVALUATED.find(([type]) => type.test(condition.type))?.[1];
            if (reason) return reason;
        }
    }
    return null;
}

/** The texts of a card that are parsed on their own, each with a card containing only that text. */
export function textUnits(card: any): { text: string; only: any; action: boolean }[] {
    const abilities = card.abilities ?? [];
    const units = abilities.filter((a: any) => a.type !== 'keyword').map((a: any) =>
        ({ text: a.effect || a.fullText || '', only: { ...card, abilities: [a], fullTextSections: [a.fullText] }, action: false }));
    if (abilities.length && card.type !== 'Action') return units;
    const known = abilities.map((a: any) => clean(a.fullText || a.effect || ''));
    for (const section of card.fullTextSections ?? []) {
        if (!section || known.includes(clean(section))) continue;
        units.push({ text: section, only: { ...card, abilities: undefined, fullText: section, fullTextSections: [section] }, action: true });
    }
    return units;
}

export function findDroppedClauses(cards: any[] = allCards.cards, parse: (card: any) => any[] = parseToAbilityDefinition as any): DroppedClause[] {
    const firstPrinting = new Map<string, any>();
    const seen = new Set<string>();
    const dropped: DroppedClause[] = [];
    const known = new Set(cards === allCards.cards ? findDroppedConditions() : []);
    for (const card of cards) {
        if (ManualOverrides[card.fullName]) continue;
        if (!firstPrinting.has(card.fullName)) firstPrinting.set(card.fullName, card);
        const isFirst = firstPrinting.get(card.fullName) === card;
        for (const { text, only, action } of textUnits(card)) {
            const wording = clean(text);
            const key = `${card.fullName}|${wording}`;
            const clauses = [...wording.matchAll(CLAUSES)];
            if (seen.has(key) || clauses.length === 0) continue;
            seen.add(key);

            let defs: any[] = [];
            try { defs = parse(only); } catch { /* parser-coverage-guard owns parse failures */ }
            if (defs.length === 0) continue;

            let ifs = 0;
            for (const [, before, word, clause] of clauses) {
                const kind = word.toLowerCase();
                const isIf = kind === 'if';
                const leading = before !== ' ';
                const alreadyChecked = isIf && !action && isFirst && leading && ifs === 0;
                if (isIf && leading) ifs++;
                const reason = whyDropped(kind, clause.trim(), defs, card);
                const label = `[${card.setCode}] ${card.fullName}`;
                if (!reason || (alreadyChecked && known.has(`${label} :: if ${clause.trim()}`))) continue;
                dropped.push({
                    group: action ? 'action' : !isIf ? 'while' : !isFirst ? 'reprint' : alreadyChecked ? 'loose' : 'later',
                    card: label,
                    clause: `${kind} ${clause.trim()}`,
                    reason,
                });
            }
        }
    }
    return dropped;
}
