/**
 * Common pattern matching utilities for card ability parsing.
 * Consolidates repeated regex patterns and parsing logic across all parser files.
 * 
 * @module pattern-matchers
 * @example
 * import { parseStat, parseStatModification } from './pattern-matchers';
 * 
 * const stat = parseStat('¤'); // returns 'strength'
 * const mod = parseStatModification('+2 willpower'); // returns { stat: 'willpower', amount: 2 }
 */

// Stat symbol mappings for all card stats
export const STAT_SYMBOLS = {
    strength: ['¤', '※', 'strength'],
    willpower: ['⛉', '🛡️', '⛨', 'willpower'],
    lore: ['◊', '⬡', 'lore']
} as const;

export type StatType = 'strength' | 'willpower' | 'lore';

/**
 * Parse a stat symbol or name to a standardized stat type.
 * Handles both Unicode symbols (¤, ⛉, ◊) and text names.
 * 
 * @param symbol - Stat symbol or name (e.g., '¤', 'strength', 'willpower')
 * @returns Standardized stat type
 * 
 * @example
 * parseStat('¤')          // 'strength'
 * parseStat('Strength')   // 'strength'
 * parseStat('◊')          // 'lore'
 */
export function parseStat(symbol: string): StatType {
    const normalized = symbol.toLowerCase().trim().replace(/[.,]$/, '');

    // Check each stat type's symbols
    for (const sym of STAT_SYMBOLS.strength) {
        if (normalized === sym) return 'strength';
    }
    for (const sym of STAT_SYMBOLS.willpower) {
        if (normalized === sym) return 'willpower';
    }
    for (const sym of STAT_SYMBOLS.lore) {
        if (normalized === sym) return 'lore';
    }

    // Default to lore if no match
    return 'lore';
}

/**
 * Extract a numeric amount from text using a regex pattern.
 * 
 * @param text - Text containing a number
 * @param pattern - Optional regex pattern (defaults to first number found)
 * @returns Parsed number or null if no match
 * 
 * @example
 * parseAmount('deal 3 damage')              // 3
 * parseAmount('cost 5 or less', /cost (\d+)/) // 5
 */
export function parseAmount(text: string, pattern?: RegExp): number | null {
    const regex = pattern || /(\d+)/;
    const match = text.match(regex);
    return match ? parseInt(match[1]) : null;
}

/**
 * Common regex patterns used throughout parsers.
 * Pre-compiled for better performance.
 * 
 * @example
 * if (PATTERNS.damaged.test(text)) { ... }
 */
export const PATTERNS = {
    // Stats
    stat: /(strength|willpower|lore|¤|🛡️|⛉|◊|⬡)/i,
    statBuff: /([+-])(\d+)\s+(strength|willpower|lore|¤|🛡️|⛉|◊|⬡)/i,

    // Card types
    cardType: /(character|item|location|action|song)/i,

    // Costs and filters
    cost: /cost (\d+) or less/i,
    costExact: /cost (\d+)/i,

    // States
    damaged: /damaged/i,
    exerted: /exerted/i,

    // Targets
    opposing: /opposing/i,
    chosen: /chosen/i,

    // Amounts
    number: /(\d+)/,
    upTo: /up to (\d+)/i,

    // Common phrases
    thisTurn: /this turn/i,
    nextTurn: /next turn/i,
    startOfTurn: /start of (?:their|your) turn/i
} as const;

/**
 * Parse stat modification from text (e.g., "+2 ¤" or "-1 lore").
 * Extracts both the stat type and the numeric amount including sign.
 * 
 * @param text - Text containing stat modification
 * @returns Object with stat and amount, or null if no match
 * 
 * @example
 * parseStatModification('+2 ¤')       // { stat: 'strength', amount: 2 }
 * parseStatModification('-1 lore')   // { stat: 'lore', amount: -1 }
 */
export function parseStatModification(text: string): { stat: StatType; amount: number } | null {
    const match = text.match(PATTERNS.statBuff);
    if (!match) return null;

    const sign = match[1];
    const value = parseInt(match[2]);
    const amount = sign === '-' ? -value : value;
    const stat = parseStat(match[3]);

    return { stat, amount };
}

/**
 * Parse card type from text
 */
export function parseCardType(text: string): string | string[] | null {
    // Check for compound types (e.g., "location or item")
    if (text.match(/location or item/i)) {
        return ['location', 'item'];
    }
    if (text.match(/item or location/i)) {
        return ['item', 'location'];
    }

    // Single card type
    const match = text.match(PATTERNS.cardType);
    return match ? match[1].toLowerCase() : null;
}

/**
 * Check if text mentions "this turn"
 */
export function hasThisTurn(text: string): boolean {
    return PATTERNS.thisTurn.test(text);
}

/**
 * Check if text mentions "next turn"
 */
export function hasNextTurn(text: string): boolean {
    return PATTERNS.nextTurn.test(text);
}

/**
 * Parse cost filter (e.g., "with cost 3 or less")
 */
export function parseCostFilter(text: string): { maxCost?: number } {
    const m = text.match(PATTERNS.cost);
    return m ? { maxCost: parseInt(m[1]) } : {};
}

/** The words that describe a card, before its "character(s)": "other exerted Floodborn", "opposing ready", "item". */
export function describeCards(text: string): any {
    const [, words, name, not] = text.trim().match(/^(.*?)(?: named (.+)| (?:card )?that isn't an? (.+))?$/i)!;
    const filter: any = { ...(name && { name }), ...(not && { not: describeCards(not) }) };
    const types: string[] = [];
    const rest = words.split(/\s+/).filter(word => {
        const w = word.toLowerCase().replace(/,$/, '');
        if (/^(?:other|another)$/.test(w)) filter.other = true;
        else if (w === 'your') filter.mine = true;
        else if (/^(?:opposing|exerted|ready|damaged)$/.test(w)) filter[w] = true;
        else if (/^(?:character|item|location|action|song)s?$/.test(w)) types.push(w.replace(/s$/, ''));
        else return !/^(?:cards?|)$/.test(w);
        return false;
    }).join(' ').replace(/^(?:and|or)$/i, '');
    if (types.length > 0) filter.cardType = types.length > 1 ? types : types[0];
    const subtypes = rest.split(/\s*,\s*(?:(?:and|or)\s+)?|\s+(?:and|or)\s+/i).filter(Boolean);
    if (subtypes.length === 1) filter.subtype = subtypes[0];
    if (subtypes.length > 1) filter.subtypes = subtypes;
    return filter;
}

/** What a discount is for: "this character", "Broom characters", "the next Pirate character you play this turn". */
export function describeDiscount(text: string): any {
    const cards = text.replace(/ (?:you (?:play|shift)|this turn)\b.*$/i, '').replace(/\.$/, '');
    const shift = cards.match(/^(.+) using their shift ability$/i);
    if (shift) return { type: 'shift_cost_reduction', filter: describeCards(shift[1]) }; // Yokai
    if (/^this /i.test(cards)) return { filter: { ...describeCards(cards.slice(5)), self: true } };
    const next = cards.match(/^(?:the|your) next (.+)$/i);
    if (!next) return { filter: describeCards(cards) };
    const shiftOnly = / you shift\b/i.test(text) && { shiftOnly: true }; // Mrs. Incredible - Created by the Vine
    return { target: { type: 'next_card_played', filter: describeCards(next[1]), ...shiftOnly } };
}

/** What follows "with": "cost 2 or less", "4 ¤ or more", "a card under them", "Evasive". */
export function describeQuality(words: string): any {
    const m = words.trim().match(/^(?:cost (\d+)|(\d+) ([¤◊⛉])) or (more|less)$/i);
    if (m) {
        const stat = m[1] ? 'Cost' : { '¤': 'Strength', '◊': 'Lore', '⛉': 'Willpower' }[m[3]];
        return { [(/more/i.test(m[4]) ? 'min' : 'max') + stat]: Number(m[1] ?? m[2]) };
    }
    const exact = words.trim().match(/^cost (\d+)$/i);
    if (exact) return { minCost: Number(exact[1]), maxCost: Number(exact[1]) };
    return /^a card under /i.test(words) ? { cardUnder: true } : { keyword: words.trim() };
}

const NAMED = /^[A-Z][\w'’.-]*(?: [A-Z][\w'’.-]*)*$/;

/**
 * A whole description, or null when part of it isn't understood: "opposing characters with 2 ¤ or less",
 * "Seven Dwarfs character card", "Toy character card or a location card named Andy's Room".
 */
export function describeExactly(text: string): any | null {
    const either = text.split(/ or (?=an? )/).map(part => part.replace(/^an? /i, ''));
    if (either.length > 1) {
        const filters = either.map(describeExactly);
        return filters.every(Boolean) ? { type: 'or', filters } : null;
    }
    const [, cards, quality] = either[0].match(/^(.+?)(?: with (.+?)(?: each)?)?$/i)!;
    const filter = { ...describeCards(cards), ...(quality && describeQuality(quality)) };
    return [filter.subtype, filter.subtypes, filter.keyword].flat().every(word => !word || NAMED.test(word)) ? filter : null;
}

/**
 * Build target filter object from text
 */
export function parseTargetFilter(text: string): any {
    const filter: any = {};

    if (PATTERNS.damaged.test(text)) filter.damaged = true;
    if (PATTERNS.exerted.test(text)) filter.exerted = true;

    if (PATTERNS.opposing.test(text)) filter.opposing = true;

    // "chosen character with 2 ¤ or less"
    const stat = text.match(/characters? (?:of yours )?with (\d+ [¤◊⛉] or (?:less|more))/i);
    if (stat) Object.assign(filter, describeQuality(stat[1]));

    const cardType = parseCardType(text);
    if (cardType) filter.cardType = cardType;

    // Subtype parsing (e.g. "chosen Puppy character")
    // Capitalized word before "character" that isn't "Opposing", "Chosen", "Other"
    const subtypeMatch = text.match(/\b([A-Z][a-z]+) character/);
    if (subtypeMatch) {
        const candidate = subtypeMatch[1];
        const ignored = ['Opposing', 'Chosen', 'Other', 'Your', 'Enemy'];
        if (!ignored.includes(candidate)) {
            filter.subtype = candidate.toLowerCase();
        }
    }

    const costFilter = parseCostFilter(text);
    Object.assign(filter, costFilter);

    return filter;
}

/**
 * Determine duration from text
 */
export function parseDuration(text: string): string | undefined {
    if (hasThisTurn(text)) return 'until_end_of_turn';
    if (hasNextTurn(text)) return 'next_turn_start';
    if (PATTERNS.startOfTurn.test(text)) return 'start_of_turn';
    return undefined;
}

/**
 * Parse a target string into a TargetAST node
 */
export function parseTarget(text: string): any {
    const filter = parseTargetFilter(text);

    // "chosen character, item, or location with cost 2 or less"
    const kinds = text.match(/chosen ((?:character|item|location)(?:(?:,? or |, )(?:character|item|location))+)/i);
    if (kinds) return { type: 'chosen_permanent', filter: { ...filter, cardType: describeCards(kinds[1]).cardType } };

    if (text.match(/chosen character/i)) {
        return { type: 'chosen_character', filter };
    }
    if (text.match(/chosen opposing character/i)) {
        return { type: 'chosen_opposing_character', filter };
    }
    // "each"/"every" mean the same as "all". Without these, "Banish each character."
    // fell through to the generic `chosen` default below and resolved to a SINGLE
    // chosen character — i.e. it would banish one card instead of the whole board.
    // Check the opposing variants first so the broader pattern can't shadow them.
    if (text.match(/(?:all|each|every) opposing characters?/i)) {
        return { type: 'all_opposing_characters', filter };
    }
    if (text.match(/(?:all|each|every) characters?/i)) {
        return { type: 'all_characters', filter };
    }
    const every = text.match(/^all (items|locations)$/i); // Freeze the Vine
    if (every) return { type: `all_${every[1].toLowerCase()}` } as any;
    if (text.match(/all opposing characters/i)) {
        return { type: 'all_opposing_characters', filter };
    }
    const kind = text.match(/chosen (item|location)/i);
    if (kind) return { type: `chosen_${kind[1].toLowerCase()}`, filter };

    // Default fallback - try to infer type from filter
    if (filter.cardType === 'character') {
        if (text.match(/chosen/i)) return { type: 'chosen_character', filter };
    }

    // Generic chosen if nothing else matches specific types but has "chosen"
    if (text.match(/chosen/i)) {
        return { type: 'chosen_character', filter };
    }

    // If it says "it" or implicit target
    return { type: 'chosen_character', filter };
}
