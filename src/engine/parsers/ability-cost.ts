/** One part of what an ability costs, as `activationCost` (game-actions/use-ability.ts) reads it. */
export type CostPart =
    | { type: 'exert'; target?: { cardType: string; subtype?: string; here?: boolean; damage?: number } }
    | { type: 'ink'; amount: number }
    /** `self`, or `character` / `item`, or `other_character` / `other_item`: not the card itself. */
    | { type: 'banish'; target: string; amount?: number }
    | { type: 'discard'; amount: number; cardType?: string }
    | { type: 'reveal_same_name'; amount: number }
    | { type: 'damage_self'; amount: number };

const PARTS: [RegExp, (m: RegExpMatchArray) => CostPart][] = [
    [/^(?:⟳|exert)$/i, () => ({ type: 'exert' })],
    [/^⟳ one of your (?:(\w+) )?(character|item)s$/i, m =>
        ({ type: 'exert', target: { cardType: m[2].toLowerCase(), ...(m[1] && { subtype: m[1] }) } })],
    // Sugar Rush Speedway - Starting Line
    [/^⟳ chosen character here and deal them (\d+) damage$/i, m =>
        ({ type: 'exert', target: { cardType: 'character', here: true, damage: Number(m[1]) } })],
    [/^(?:pay )?(\d+) (?:⬡|ink)$/i, m => ({ type: 'ink', amount: Number(m[1]) })],
    [/^banish this (?:item|character|location)$/i, () => ({ type: 'banish', target: 'self' })],
    [/^banish (?:one|(\d+)) of your (other )?(character|item)s$/i, m =>
        ({ type: 'banish', target: `${m[2] ? 'other_' : ''}${m[3].toLowerCase()}`, ...(m[1] && { amount: Number(m[1]) }) })],
    [/^banish chosen (character|item) of yours$/i, m => ({ type: 'banish', target: m[1].toLowerCase() })],
    [/^(?:choose and )?discard (?:an? (?:(\w+) )?card|(\d+) cards)$/i, m =>
        ({ type: 'discard', amount: Number(m[2] ?? 1), ...(m[1] && { cardType: m[1].toLowerCase() }) })],
    [/^reveal (\d+) cards with the same name in your hand$/i, m => ({ type: 'reveal_same_name', amount: Number(m[1]) })], // Merlin's Wand
    [/^deal (\d+) damage to this character$/i, m => ({ type: 'damage_self', amount: Number(m[1]) })],
];

/** "⟳, 2 ⬡, Banish 2 of your items". Null unless every part is understood. */
export function parseCosts(text: string): CostPart[] | null {
    const parts = text.trim().split(/,\s*/).map(part => {
        for (const [pattern, build] of PARTS) {
            const m = part.match(pattern);
            if (m) return build(m);
        }
        return null;
    });
    return parts.every(Boolean) ? parts as CostPart[] : null;
}

/** What is printed before the "—" of an activated ability, or null if the text is not one. */
export function printedCost(text: string): CostPart[] | null {
    const m = text.match(/^([^“—–]+?)\s*[—–]\s*\S/);
    return m && parseCosts(m[1]);
}
