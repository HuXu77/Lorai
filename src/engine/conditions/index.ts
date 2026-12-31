import { ConditionRule, GateCondition, GateContext } from './types';
import { BOARD_RULES } from './board';
import { COMBAT_RULES } from './combat';
import { INK_DROP_RULES } from './ink-drops';
import { LOCATION_RULES } from './location';
import { TURN_HISTORY_RULES } from './turn-history';

export type { ConditionRule, GateCondition, GateContext } from './types';
export { dropsRemovedToPlay, onCardMoved, recordDamage, recordDropsToPlay, recordPaidMove, recordSingers, recordTurnEvent, singersOf, turnEntries } from './turn-log';

/** "unless you have a character named Chip in play": holds while the clause inside does not. */
const UNLESS_RULE: ConditionRule = {
    type: 'gate_unless',
    parse: clause => {
        const inner = clause.match(/^unless (.+)$/i);
        const conditions = inner && parseClause(inner[1]);
        return conditions && { type: 'gate_unless', conditions };
    },
    // An unknown condition inside must not turn into "holds".
    evaluate: ({ conditions }, ctx) =>
        conditions.every((c: GateCondition) => RULES_BY_TYPE.has(c.type)) && !gateOpen(conditions, ctx),
};

export const CONDITION_RULES: ConditionRule[] = [...BOARD_RULES, ...COMBAT_RULES, ...LOCATION_RULES, ...TURN_HISTORY_RULES, ...INK_DROP_RULES, UNLESS_RULE];

const RULES_BY_TYPE = new Map(CONDITION_RULES.map(r => [r.type, r]));

/** Parse a clause into its conditions, or null when any part of it is not understood. */
export function parseClause(clause: string): GateCondition[] | null {
    const text = clause.trim();
    for (const rule of CONDITION_RULES) {
        const parsed = rule.parse(text);
        if (parsed) return [parsed];
    }
    // "you used Shift to play her and none of your characters challenged this turn"
    for (const m of text.matchAll(/ and /gi)) {
        const left = parseClause(text.slice(0, m.index));
        const right = left && parseClause(text.slice(m.index! + m[0].length));
        if (left && right) return [...left, ...right];
    }
    return null;
}

/**
 * Lift a leading "if …" or "while …" clause, or a trailing "while …" or "unless …", out of ability text.
 *
 * Only a clause that governs the WHOLE ability qualifies. One in a later sentence, or one with an
 * alternative ("Otherwise", "instead"), governs part of it: see partial.ts.
 */
export function extractGate(text: string): { conditions: GateCondition[]; strippedText: string } | null {
    // "instead of into your discard" says where a card goes, not what else happens.
    if (/\b(?:otherwise|instead(?! of into))\b/i.test(text)) return null;
    // Casa Madrigal - Casita's first printing lacks the comma: "if you have a character here gain 1 lore".
    text = text.replace(/ here (?=gain \d)/i, ' here, ');
    text = text.replace(', or tied for ', ' or tied for '); // Duchess - Cosmopolitan Cat
    const trailing = text.match(/^([^.“]+?) (while|unless) ([^,.“]+)\.?$/i);
    if (trailing) {
        const [, effect, word, clause] = trailing;
        const conditions = parseClause(/unless/i.test(word) ? `unless ${clause}` : clause);
        if (conditions) return { conditions, strippedText: `${effect}.` };
    }
    const during = text.match(/^(Whenever this character \w+) while ([^,.]+), (.+)$/i); // Pete - Born to Cheat
    const holding = during && parseClause(during[2]);
    if (holding) return { conditions: holding, strippedText: `${during![1]}, ${during![3]}` };
    const m = text.match(/^((?:[^.]*?(?:, |[—–] ?|: ))?)(?:if|while) ([^,.]+), (.+)$/i);
    if (!m) return null;
    const conditions = parseClause(m[2]);
    if (!conditions) return null;
    const [, prefix, , rest] = m;
    return { conditions, strippedText: prefix ? prefix + rest : rest.charAt(0).toUpperCase() + rest.slice(1) };
}

/** Do all of an ability's gate conditions hold? Fails CLOSED on a type no rule owns. */
export function gateOpen(gate: GateCondition[] | undefined, ctx: GateContext): boolean {
    if (!gate?.length) return true;
    return gate.every(condition => {
        const rule = RULES_BY_TYPE.get(condition.type);
        if (!rule) {
            console.error(`[Gate] No rule owns condition '${condition.type}' — refusing the ability.`);
            return false;
        }
        return rule.evaluate(condition, ctx);
    });
}

/**
 * Does a parsed ability already represent a condition in one of the pre-gate formats?
 * @param unrelated condition types that say something else than the clause in question
 */
export function hasLegacyCondition(node: any, unrelated: string[] = []): boolean {
    // Whose turn it is, and "if you do" (did the previous step happen), are not the clause in question.
    const UNRELATED = new Set(['during_your_turn', 'opponents_turn', 'opponent_turn', 'my_turn', 'if_you_do', ...unrelated]);
    const walk = (value: any, key: string): boolean => {
        if (!value || typeof value !== 'object') return false;
        if (Array.isArray(value)) return value.some(v => walk(v, key));
        if (typeof value.type === 'string' && /conditional|(?:^|_)if_/.test(value.type)) return true;
        return Object.entries(value).some(([k, v]) => {
            if (/^(?:condition|conditions|eventConditions)$/.test(k)) {
                if ([v].flat().some((c: any) => c && !UNRELATED.has(typeof c === 'string' ? c : c.type))) return true;
            }
            return walk(v, k);
        });
    };
    return walk(node, '');
}
