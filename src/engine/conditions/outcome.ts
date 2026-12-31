import { hasCardUnder } from '../cards-under';
import { describeUnknownKeys, matchesFilter } from '../abilities/card-filter';

/**
 * Outcome conditions: "if" clauses about what the ability just did, or about the card it chose.
 * "If you removed damage this way", "if the banished item is named X", "if a Villain character is
 * chosen".
 *
 * A gate is checked before an ability does anything, so it cannot answer these. Instead each step
 * calls `recordOutcome` on the resolution's context, and a later `conditional` effect (or an
 * `instead`, see EffectExecutor.applyInstead) asks with an `outcome` condition. A step that never
 * ran recorded nothing, so the condition is unmet.
 */
export type OutcomeStep =
    'chosen' | 'healed' | 'banished' | 'discarded' | 'returned' | 'revealed' | 'moved' | 'milled' | 'played'
    | 'lore_lost' | 'damage_moved' | 'got_ink_drops';

export interface Outcome {
    cards: any[];
    /** How much it did: the damage or lore where the step is about that, otherwise the number of cards. */
    amount: number;
    /** Which of the cards had a card under them at that moment: a banish scatters them. */
    hadCardUnder: Set<string>;
    /** The ¤ of the first card at that moment. */
    strength: number;
}

export type Outcomes = Partial<Record<OutcomeStep, Outcome>>;

export interface OutcomeFilter {
    type?: string[];
    subtype?: string;
    /** Any one of these. */
    subtypes?: string[];
    name?: string;
    keyword?: string;
    minCost?: number;
    maxCost?: number;
    damaged?: boolean;
}

type AnyFilter = OutcomeFilter | { type: 'or', filters: OutcomeFilter[] };

export interface OutcomeCondition {
    type: 'outcome';
    step: OutcomeStep;
    /** At least one of the step's cards matches. */
    filter?: AnyFilter;
    /** At least one of the step's cards has a card under it. */
    cardUnder?: boolean;
    /** At least one of the step's cards had a card under it when the step happened. */
    hadCardUnder?: boolean;
    /** At least one of the step's cards has the name of one that this other step was about. */
    sameNameAs?: OutcomeStep;
    /** The step did at least this much (default 1). */
    min?: number;
    /** The step did not happen. */
    none?: boolean;
}

/** Remember what a step did. Doing the same kind of step again replaces its outcome. */
export function recordOutcome(context: any, step: OutcomeStep, cards: any[], amount = cards.length): void {
    const hadCardUnder = new Set(cards.filter(hasCardUnder).map(card => card.instanceId));
    (context.outcomes ??= {})[step] = { cards: [...cards], amount, hadCardUnder, strength: Math.max(0, cards[0]?.strength ?? 0) };
}

export function outcomeCards(context: any, step: OutcomeStep): any[] {
    return context.outcomes?.[step]?.cards ?? [];
}

export function evaluateOutcome(condition: OutcomeCondition, context: any): boolean {
    const outcome: Outcome | undefined = context.outcomes?.[condition.step];
    const amount = outcome?.amount ?? 0;
    if (condition.none) return amount === 0;
    if (!outcome || amount < (condition.min ?? 1)) return false;

    if (condition.hadCardUnder && outcome.hadCardUnder.size === 0) return false;
    const { filter, cardUnder, sameNameAs } = condition;
    if (sameNameAs && !outcomeCards(context, sameNameAs).some(({ name }) => outcome.cards.some(card => matchesFilter(card, { name })))) return false;
    if (!filter && !cardUnder) return true;
    if (describeUnknownKeys(filter).length > 0) return false;
    return outcome.cards.some(card => matchesFilter(card, filter)
        && (!cardUnder || hasCardUnder(card)));
}

/**
 * "Princess or Queen character card", "character or item card", "character card with cost 5 or less",
 * "song card", "character named Tod", "Princess cards", "character card with Singer".
 */
export function parseCardFilter(text: string): OutcomeFilter | null {
    const m = text.match(
        /^(?:([A-Z][\w'’-]*(?: or [A-Z][\w'’-]*)*) ?)?(song|(?:character|item|action|location)(?: or (?:character|item|action|location))*)?(?: ?cards?)?(?: with cost (\d+) or (less|more)| with ([A-Z]\w+))?(?: ?named (.+))?$/);
    if (!m) return null;
    const [, subtype, types, cost, bound, keyword, name] = m;
    if (!subtype && !types && !name) return null;
    const subtypes = subtype?.split(' or ') ?? [];
    if (types === 'song') {
        // A song is an action with the Song subtype, which leaves no room for another one.
        if (subtype) return null;
        subtypes.push('Song');
    }
    return {
        ...(subtypes.length === 1 && { subtype: subtypes[0] }),
        ...(subtypes.length > 1 && { subtypes }),
        ...(types && { type: types === 'song' ? ['action'] : types.split(' or ') }),
        ...(cost && { [bound === 'less' ? 'maxCost' : 'minCost']: Number(cost) }),
        ...(keyword && { keyword }),
        ...(name && { name }),
    };
}

/** "item card named Belle's City Guide or an action card" */
function parseEitherFilter(text: string): AnyFilter | null {
    const filters = text.split(/ or (?=an? )/).map(part => parseCardFilter(part.replace(/^an? /, '')));
    if (!filters.every(filter => !!filter)) return null;
    return filters.length === 1 ? filters[0] : { type: 'or', filters };
}

/**
 * Parse a clause: the words between "if" and the comma, without the "if". Null when it is not an
 * outcome clause, or not fully understood.
 *
 * @param last what the sentence before the clause did, which is what "that card" points at.
 */
export function parseOutcomeClause(clause: string, last?: OutcomeStep): OutcomeCondition | null {
    const about = (step: OutcomeStep, text: string): OutcomeCondition | null => {
        const filter = parseEitherFilter(text);
        return filter && { type: 'outcome', step, filter };
    };
    let m: RegExpMatchArray | null;

    if ((m = clause.match(/^an? (.+) is chosen$/i))) return about('chosen', m[1]);
    if ((m = clause.match(/^the chosen (character .+|character|item .+)$/i))) {
        return about('chosen', m[1].replace(/ is named /i, ' named '));
    }
    if (/^there(?:['’]s| is) a card under that character$/i.test(clause)) {
        return { type: 'outcome', step: 'chosen', cardUnder: true };
    }
    if (/^that character had a card under (?:them|him|her|it)$/i.test(clause)) {
        return { type: 'outcome', step: 'chosen', hadCardUnder: true };
    }
    if ((m = clause.match(/^you returned an? (.+) this way$/i))) return about('returned', m[1]);
    if (/^you removed damage this way$/i.test(clause)) return { type: 'outcome', step: 'healed' };
    if ((m = clause.match(/^you discarded an? (.+?)(?: this way)?$/i))) return about('discarded', m[1]);
    if ((m = clause.match(/^an? (.+) is discarded this way$/i))) return about('discarded', m[1]);
    if ((m = clause.match(/^any (.+) were moved this way$/i))) return about('moved', m[1]);
    if ((m = clause.match(/^the banished (?:item|character) is named (.+)$/i))) return about('banished', `named ${m[1]}`);
    if (last && (m = clause.match(/^that (?:card|character) is named (.+)$/i))) return about(last, `named ${m[1]}`);
    if (last && (m = clause.match(/^(?:that card is|it['’]s) an? (.+)$/i))) return about(last, m[1]);
    return null;
}
