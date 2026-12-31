/**
 * Ability gates — the single sanctioned representation of a card's "if …" clause.
 *
 * A gate is a list of conditions (ALL must hold) stored on `AbilityDefinition.gate`. Each condition
 * type is owned by exactly one ConditionRule, which both parses the clause and evaluates it, so a
 * clause can never be parsed into something nothing evaluates.
 *
 * A clause governing only part of an ability is the same list on a `conditional` effect instead, as
 * `condition: { type: 'gate', gate }`. See partial.ts.
 */
export interface GateCondition {
    type: string;
    [key: string]: any;
}

export interface GateContext {
    turnManager: any;
    /** Controller of the card carrying the ability ("you"). */
    player: any;
    /** The card carrying the ability ("this character"). */
    card?: any;
    /** The triggering event, for triggered abilities. */
    eventContext?: any;
    /** For a continuous effect: the card or player it would apply to, when the caller asks per target. */
    subject?: any;
}

export interface ConditionRule {
    type: string;
    /**
     * Parse a clause: the words between "if" and the comma, trimmed, without the "if".
     * Anchor patterns with ^…$. Return null for anything not FULLY understood — a partially
     * understood clause is a wrong card, a null keeps it visible in the guard test.
     */
    parse(clause: string): GateCondition | null;
    /**
     * Must be pure. Read card fields (`card.strength`) directly; never call getModifiedStat /
     * getModifiedCost / getModifiedKeywords, which evaluate gates themselves and would recurse.
     */
    evaluate(condition: any, ctx: GateContext): boolean;
}
