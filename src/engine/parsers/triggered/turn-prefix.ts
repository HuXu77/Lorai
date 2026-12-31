/**
 * What may stand in front of a trigger: whose turn it is, and "once".
 *
 * The trigger patterns only know the text after it, so it is taken off here and put back on the
 * parsed ability as a condition and a limit.
 */
export interface TurnPrefix {
    rest: string;
    condition?: 'during_your_turn' | 'opponents_turn';
    oncePerTurn: boolean;
    /** "Twice during your turn, whenever …" (Tod - Knows All the Tricks) */
    timesPerTurn?: number;
}

export function splitTurnPrefix(text: string): TurnPrefix {
    // Not only in front of a trigger: "During your turn, this character has Evasive".
    const yours = text.match(/^(once |twice )?during your turn, (.+)/is);
    if (yours) return { rest: yours[2], condition: 'during_your_turn', oncePerTurn: /once/i.test(yours[1] ?? ''), ...(/twice/i.test(yours[1] ?? '') && { timesPerTurn: 2 }) };

    // Only in front of a trigger: "During opponents' turns, you can't lose lore" is continuous.
    const other = text.match(/^(?:(once )?during (?:(?:an|each) opponent['’]s turn|opponents['’] turns?)|(once per turn)), (when.+)/is);
    if (!other) return { rest: text, oncePerTurn: false };
    return { rest: other[3], ...(!other[2] && { condition: 'opponents_turn' }), oncePerTurn: !!(other[1] || other[2]) };
}

/** "When …", "Whenever …", "At the start of …", also behind "During your turn, …" or "While …, …". */
export function startsWithTrigger(text: string): boolean {
    return /^(?:(?:(?:once |twice )?during [^,]+|once per turn|while [^,]+), )*(?:when|whenever|at the (?:start|end))\b/i.test(text);
}
