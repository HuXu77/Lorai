/**
 * THE card-filter predicate. One implementation, one meaning per key.
 *
 * WHY THIS EXISTS
 * ---------------
 * There used to be three: `executor.checkFilter`, `ability-system.cardMatchesFilter`, and
 * `filters.matchesCardFilter`. Their supported keys overlapped on `cardType` and `subtype`
 * and nothing else — so stat filters (`maxCost`, `minStrength`) worked only on the effect
 * path, ownership/identity filters (`mine`, `other`, `subtypes`, `name`) only on the static
 * path, and a card whose filter combined both was silently wrong on BOTH.
 *
 * That is not a hypothetical: APP-613 was exactly this. Grand Duke's "your OTHER Prince,
 * Princess, King and Queen characters get +1" buffed the Grand Duke himself, unrelated
 * characters, and the OPPONENT's board, because `mine`/`other`/`subtypes` were invisible to
 * the static path's matcher.
 *
 * RULES
 * -----
 * 1. This file is the only place a card filter may be evaluated.
 *    `no-duplicate-filters.test.ts` fails if another one appears.
 * 2. It is a pure predicate — no TurnManager, no game mutation. A logger may be injected.
 * 3. Unknown keys are IGNORED, which makes the match silently wider: that is how mass effects hit
 *    the wrong board. `filter-key-guard.test.ts` fails when a card parses to one.
 */
import { hasCardUnder } from '../cards-under';

export interface FilterContext {
    /** The player evaluating the filter — required by `mine`/`opposing`/`owner`. */
    player?: { id: string };
    /** The card the ability is resolving from — required by `other`/`excludeSelf`. */
    card?: { instanceId?: string };
}

export interface FilterLogger {
    error?(message: string, data?: unknown): void;
    debug?(message: string, data?: unknown): void;
}

/** Keys that cannot be evaluated without a `FilterContext`. */
const CONTEXT_REQUIRED_KEYS = ['mine', 'opposing', 'opponent', 'owner', 'controller', 'other', 'excludeSelf', 'self'] as const;

/** Every key this predicate understands. Used by the unknown-key report. */
export const FILTER_KEYS: ReadonlySet<string> = new Set([
    // structural
    'type', 'filter', 'filters', 'not',
    // identity
    'name', 'notName', 'cardType', 'subtype', 'subtypes', 'classification', 'classifications',
    'keyword', 'hasKeyword',
    // ownership / exclusion
    'mine', 'opposing', 'opponent', 'owner', 'controller', 'other', 'excludeSelf', 'excludeIds', 'onlyIds', 'self',
    // state
    'damaged', 'at_location', 'inkable', 'exerted', 'ready', 'cardUnder',
    // numeric
    'cost', 'costComparison', 'strength', 'maxCost', 'minCost',
    'maxStrength', 'minStrength', 'maxWillpower', 'minWillpower', 'maxLore', 'minLore',
    'stats', 'stat_min',
    // consumed by target resolution (executor.ts), not by this predicate
    'zone', 'notChosenBefore', 'sameNameAs', 'challengedThisTurn', 'playedThisTurn', 'maxTotalStrength', 'lessStrengthThan', 'upToStrengthInPlay', 'upToOwnStrength',
]);

function lower(v: unknown): string {
    return String(v ?? '').toLowerCase();
}

/** "Flotsam & Jetsam" and "Chip 'n' Dale" count as being named each of them. Only characters do: a song's title is one name. */
export const characterNames = (card: any): string[] => {
    const name = (card?.name ?? '').split(' - ')[0];
    return card?.type === 'Character' ? name.split(/, | (?:&|'n') /) : [name];
};

/** Is this card named X? A two-name card also is by its whole name. */
export const isNamed = (card: any, name: string): boolean =>
    [card?.name, ...characterNames(card), String(card?.fullName ?? '').split(' - ')[0]].map(lower).includes(lower(name));

/**
 * A card's subtypes, from either field. Engine paths populate one or the other. Its ink types count
 * too: the parsers read "your other Ruby characters" like "your other Villain characters", and no
 * classification has the name of an ink.
 */
function subtypesOf(card: any): string[] {
    return [...(card?.subtypes ?? []), ...(card?.classifications ?? []), ...String(card?.color ?? '').split('-')].map(lower);
}

/**
 * Does `card` satisfy `filter`?
 *
 * `context` is optional, but a filter using an ownership/self key WITHOUT one cannot be
 * evaluated. Rather than silently pass (which is what the old static path did, and how
 * APP-613 happened), that reports an error and fails the match.
 */
export function matchesFilter(
    card: any,
    filter: any,
    context?: FilterContext,
    logger?: FilterLogger
): boolean {
    if (!filter) return true;
    if (!card) return false;

    // ---- recursive combinators -------------------------------------------------
    // NOTE: `filter.type` is overloaded — it is BOTH the combinator tag and a card-type
    // check. Preserved deliberately; unifying the matcher is not the moment to also
    // re-shape the AST.
    if (filter.type === 'not' && filter.filter) {
        return !matchesFilter(card, filter.filter, context, logger);
    }
    if (filter.type === 'and' && Array.isArray(filter.filters)) {
        return filter.filters.every((f: any) => matchesFilter(card, f, context, logger));
    }
    if (filter.type === 'or' && Array.isArray(filter.filters)) {
        return filter.filters.some((f: any) => matchesFilter(card, f, context, logger));
    }

    // "an action that isn't a song", "without Evasive": beside other keys, unlike the combinator
    if (filter.not && matchesFilter(card, filter.not, context, logger)) return false;

    // ---- context-dependent keys ------------------------------------------------
    const needsContext = CONTEXT_REQUIRED_KEYS.filter(k => filter[k] !== undefined && filter[k] !== false);
    if (needsContext.length > 0 && !context?.player && !context?.card) {
        logger?.error?.(
            `[CardFilter] filter uses ${needsContext.join('/')} but no context was supplied — ` +
            `cannot evaluate ownership, so the match FAILS rather than silently passing.`,
            filter
        );
        return false;
    }

    // ---- name ("named X" matches "X" and "X - Subtitle") -----------------------
    if (filter.name) {
        if (!isNamed(card, filter.name) && lower(card.fullName) !== lower(filter.name)) return false;
    }

    // "Your characters not named Mor'du"
    if (filter.notName && matchesFilter(card, { name: filter.notName })) return false;

    // ---- card type -------------------------------------------------------------
    // Case-INSENSITIVE, with 'song' meaning "Action with the Song subtype".
    // ability-system's matcher used a case-SENSITIVE compare, which silently matched
    // nothing whenever casing differed. That was a bug, not a behaviour to preserve.
    if (filter.cardType && !matchesCardType(card, filter.cardType)) return false;

    if (filter.type && filter.type !== 'card' && !isCombinatorTag(filter.type)) {
        if (!matchesCardType(card, filter.type)) return false;
    }

    // ---- ownership -------------------------------------------------------------
    // `controller` is base-family-handler's spelling of `owner`. It was understood ONLY
    // there, so on every other path "chosen opposing item" (filter.controller === 'opponent')
    // silently widened to "chosen ANY item" — you could target your own. 5 cards emit it:
    // Raya - Fierce Protector, Maleficent - Formidable Queen, HeiHei - Not-So-Tricky Chicken,
    // Bolt - Superdog, Ice Spikes. (APP-618)
    const wantsOpponent = filter.opposing || filter.opponent
        || filter.owner === 'opponent' || filter.controller === 'opponent';
    const wantsMine = filter.mine
        || filter.owner === 'self' || filter.controller === 'self' || filter.controller === 'you';

    if (wantsOpponent && card.ownerId === context?.player?.id) return false;
    if (wantsMine && card.ownerId !== context?.player?.id) return false;

    // ---- exclusions ------------------------------------------------------------
    if ((filter.other || filter.excludeSelf) && context?.card?.instanceId) {
        if (card.instanceId === context.card.instanceId) return false;
    }
    if (Array.isArray(filter.excludeIds) && filter.excludeIds.includes(card.instanceId)) {
        return false;
    }

    if (Array.isArray(filter.onlyIds) && !filter.onlyIds.includes(card.instanceId)) return false;
    // "less to play this character"
    if (filter.self && card.instanceId !== context?.card?.instanceId) return false;

    // ---- keywords --------------------------------------------------------------
    const wantedKeyword = filter.keyword ?? filter.hasKeyword;
    if (wantedKeyword) {
        const have = [
            ...(card.keywords ?? []),
            ...(card.baseKeywords ?? []),
            ...(card.keywordAbilities ?? []),
        ].map(lower);
        if (!have.includes(lower(wantedKeyword)) || card.lostKeywords?.includes(lower(wantedKeyword))) return false;
    }

    // ---- subtypes (array form: card must have at least one) --------------------
    const wantedSubtypes = filter.subtypes ?? filter.classifications;
    if (Array.isArray(wantedSubtypes) && wantedSubtypes.length > 0) {
        const have = subtypesOf(card);
        if (!wantedSubtypes.some((s: string) => have.includes(lower(s)))) return false;
    }

    // ---- subtype (singular, with "exerted X" / "ready X" prefixes) -------------
    const wantedSubtype = filter.subtype ?? filter.classification;
    if (wantedSubtype) {
        let target = lower(wantedSubtype);
        if (target.startsWith('exerted ')) {
            if (card.ready) return false;
            target = target.slice(8);
        } else if (target.startsWith('ready ')) {
            if (!card.ready) return false;
            target = target.slice(6);
        }
        if (!subtypesOf(card).includes(target)) return false;
    }

    // ---- damage state ----------------------------------------------------------
    // From damage-family's private matcher, folded in here per the superset rule.
    if (filter.damaged !== undefined) {
        if (((card.damage ?? 0) > 0) !== Boolean(filter.damaged)) return false;
    }

    // "a card with ◉"
    if (filter.inkable !== undefined && Boolean(card.inkwell) !== Boolean(filter.inkable)) return false;
    // "chosen exerted character", "chosen ready character of yours"
    if (filter.exerted !== undefined && Boolean(filter.exerted) === Boolean(card.ready)) return false;
    if (filter.ready !== undefined && Boolean(filter.ready) !== Boolean(card.ready)) return false;

    if (filter.cardUnder !== undefined
        && Boolean(filter.cardUnder) !== hasCardUnder(card)) return false;

    // "one of your Knight characters is at a location" (any location)
    if (filter.at_location === 'self') { // "chosen character here": at the location that asks
        if (!card.locationId || card.locationId !== context?.card?.instanceId) return false;
    } else if (filter.at_location === 'same') { // "all other characters here", said by a character
        if (!card.locationId || card.locationId !== (context?.card as any)?.locationId) return false;
    } else if (filter.at_location !== undefined && Boolean(card.locationId) !== Boolean(filter.at_location)) return false;

    // ---- numeric bounds --------------------------------------------------------
    if (!withinBounds(card.cost, filter.minCost, filter.maxCost)) return false;
    if (!withinBounds(card.strength, filter.minStrength, filter.maxStrength)) return false;
    if (!withinBounds(card.willpower, filter.minWillpower, filter.maxWillpower)) return false;
    if (!withinBounds(card.lore, filter.minLore, filter.maxLore)) return false;

    // Older triggered parsers use object bounds. Normalize them here so event
    // filters and effect-target filters cannot disagree about the same shape.
    if (filter.cost && typeof filter.cost === 'object') {
        if (!withinBounds(card.cost, filter.cost.min, filter.cost.max)) return false;
    }
    if (filter.strength && typeof filter.strength === 'object') {
        if (!withinBounds(card.strength, filter.strength.min, filter.strength.max)) return false;
    }

    // `cost` + `costComparison` (parser form, e.g. Revive's "cost 5 or less")
    if (filter.cost !== undefined && filter.costComparison) {
        const cost = card.cost ?? 0;
        switch (filter.costComparison) {
            case 'less_or_equal': if (cost > filter.cost) return false; break;
            case 'greater_or_equal': if (cost < filter.cost) return false; break;
            case 'equal': if (cost !== filter.cost) return false; break;
            default: break;
        }
    }

    // `stats: { stat, operator, value }` (executor form)
    if (filter.stats) {
        if (!compare(card?.[filter.stats.stat] ?? 0, filter.stats.operator, filter.stats.value)) {
            return false;
        }
    }

    // `stat_min: { stat, value }` (static-parser form)
    if (filter.stat_min) {
        if ((card?.[filter.stat_min.stat] ?? 0) < filter.stat_min.value) return false;
    }

    return true;
}

function isCombinatorTag(t: unknown): boolean {
    return t === 'not' || t === 'and' || t === 'or';
}

function matchesCardType(card: any, wanted: string | string[]): boolean {
    if (Array.isArray(wanted)) return wanted.some(type => matchesCardType(card, type));
    const want = lower(wanted);
    if (want === 'song') {
        return lower(card.type) === 'action' && subtypesOf(card).includes('song');
    }
    if (want === 'non_character') {
        return lower(card.type) !== 'character';
    }
    return lower(card.type) === want;
}

function withinBounds(value: number | undefined, min?: number, max?: number): boolean {
    const v = value ?? 0;
    if (min !== undefined && v < min) return false;
    if (max !== undefined && v > max) return false;
    return true;
}

function compare(actual: number, operator: string, expected: number): boolean {
    switch (operator) {
        case '>=': return actual >= expected;
        case '<=': return actual <= expected;
        case '>': return actual > expected;
        case '<': return actual < expected;
        case '=':
        case '==': return actual === expected;
        case '!=': return actual !== expected;
        default: return false;
    }
}

/**
 * Keys present on a filter that this predicate does not implement.
 *
 * An unimplemented key is silently ignored, which makes the filter MATCH MORE than intended
 * — the direction that produces "the buff hit the opponent's board" bugs. Callers can report
 * these; `filter-key-guard.test.ts` asserts no card in the database uses one.
 */
export function describeUnknownKeys(filter: any): string[] {
    if (!filter || typeof filter !== 'object') return [];
    return Object.keys(filter).filter(k => !FILTER_KEYS.has(k));
}
