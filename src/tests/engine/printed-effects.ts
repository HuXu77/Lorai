import { ManualOverrides } from '../../engine/parsers/manual-overrides';
import { clean, textUnits } from './conditions/dropped-conditions';

/**
 * What a card's text says it does, and what its parse says it does, both as short labels: "draw 2",
 * "strength -2", "keyword Rush", "can't quest". Written apart from the parser on purpose: it compares
 * verbs and numbers and knows nothing about targets, triggers or conditions, which other guards read.
 */

const STATS: Record<string, string> = { '¤': 'strength', '⛉': 'willpower', '◊': 'lore' };
const KEYWORDS = 'Rush|Evasive|Alert|Ward|Bodyguard|Support|Reckless|Resist|Challenger|Singer|Vanish|Shift|Boost';
const number = (text?: string) => !text ? '' : /^an?$|^the$/i.test(text) ? ' 1' : /^\d+$/.test(text) ? ` ${text}` : '';

/** The text without what it costs, what starts it and what it depends on: those say what happened, not what to do. */
function effectsOnly(text: string): string {
    const clause = /(^|[.:•“] ?|, | and |^During [^,]+, )(?:when|whenever|if|while|unless|at the (?:start|end) of|as long as|the (?:first|next) time|for each|for every)\b[^.•”]*?, /gi;
    return clean(text).replace(/’/g, "'").replace(/\\n/g, ' ')
        .replace(/(^|“)[^“”—]*? [—–] /g, '$1')
        .replace(clause, '$1').replace(clause, '$1') // "At the end of your turn, if …, "
        .replace(/ (?:if|while|unless|whenever|when|as long as|for each|equal to|instead of) [^.,•”]*/gi, '')
        .replace(/ would [^,.]*,/gi, '');
}

/** Each kind of effect: how a text says it. */
const PRINTED: [RegExp, (m: RegExpMatchArray) => string][] = [
    [/\bdraws? (?:up to )?(an?|\d+|that many|cards)\b/gi, m => `draw${number(m[1])}`],
    [/(?<!can't )\bgains? (\d+|that much|lore) ?(?:lore)?\b/gi, m => `gain lore${number(m[1])}`],
    [/(?<!can't )\bloses? (\d+|that much|lore) ?(?:lore)?\b/gi, m => `lose lore${number(m[1])}`],
    [/\bdeals? (\d+|that much|damage)\b/gi, m => `damage${number(m[1])}`],
    [/\bputs? (an?|\d+) damage counters?\b/gi, m => `damage counter${number(m[1])}`],
    [/\bmoves? (?:up to )?(\d+|all|any number of|an?)(?: of the)? damage\b/gi, m => `move damage${number(m[1])}`],
    [/\bremoves? (?:up to )?(\d+|all|that much|an?|the) ?(?:of the )?damage\b/gi, m => `heal${number(m[1])}`],
    [/\bbanish(?:es)?\b/gi, () => 'banish'],
    [/\breturns?\b/gi, () => 'return'],
    [/(can't |doesn't )?(?<!challenge )\bready (?!characters?\b|item)/gi, m => m[1] ? "can't ready" : 'ready'],
    [/(can't )?(?:\bexerts?\b|⟳)( to sing)?/gi, m => m[2] ? "can't sing" : m[1] ? "can't exert" : 'exert'],
    [/\bdiscards? (?:an?|\d+|any|their|your|that|it|them|cards?|the|all)\b/gi, () => 'discard'],
    [/\binto (?:their|your|its|his|her)(?: \w+'s?)? discard\b/gi, () => 'discard'],
    [/\binto (?:their|your|its|his|her|that|an?)(?: \w+)?(?:'s?)? inkwells?\b/gi, () => 'inkwell'],
    [/\bfor free\b/gi, () => 'free'],
    [/\bpays? (\d+|that amount of) ⬡ (?:less|more)\b/gi, m => `pay${number(m[1])}`],
    [/\bmay pay (\d+) ⬡ to\b/gi, () => 'pay for it'],
    [/([+-])(\d*) ?([¤⛉◊])/g, m => `${STATS[m[3]]}${m[2] ? ` ${m[1] === '-' ? '-' : ''}${m[2]}` : ''}`],
    [new RegExp(`\\b(?:gains?|have|has|and|,|gets?) (${KEYWORDS})\\b(?: \\+(\\d+))?`, 'g'), m => `keyword ${m[1]}${number(m[2])}`],
    [new RegExp(`\\bloses? (${KEYWORDS})\\b`, 'g'), m => `lose ${m[1]}`],
    [/\bcan't (be challenged|be dealt damage|challenge|quest|sing|play|move|gain lore|lose lore)\b/gi, m => `can't ${m[1].toLowerCase()}`],
    [/\bsearch\b/gi, () => 'search'],
    [/\b(?:look at|reveals?) the top (card|\d+)/gi, m => `top cards${number(m[1].replace(/card/i, 'a'))}`],
    [/\bshuffles?\b/gi, () => 'shuffle'],
    [/\bon(?:to)? (?:either )?(?:the )?(?:top|bottom)(?: or (?:the )?(?:top|bottom))? of (?:\w+ )?(?:\w+'s? )?deck\b/gi, () => 'into deck'],
    [/\benters? play exerted\b/gi, () => 'enters exerted'],
    [/\binto your hand\b|\bput (?:it|them) in your hand\b/gi, () => 'return'],
    [/\bink (?:an additional card|cards from)\b/gi, () => 'more ink'],
    [/\bchallenge ready\b/gi, () => 'challenge ready'],
    [/\btakes? no damage\b/gi, () => 'no damage'],
    [new RegExp(`\\bgive [^.“]*? (${KEYWORDS})\\b(?: \\+(\\d+))?`, 'g'), m => `keyword ${m[1]}${number(m[2])}`],
    [/\bfacedown under\b|\bunder (?:them|him|her|this \w+) facedown\b/gi, () => 'under'],
    [/\breveals? their hand\b|\blook at (?!the cards in your inkwell)[^.]*\bhand\b/gi, () => 'see hand'],
    [/\bmay play\b/gi, () => 'play'],
    [/\bclassification\b/gi, () => 'classification'],
];

export function printedEffects(text: string): string[] {
    const effects = effectsOnly(text);
    return [...new Set(PRINTED.flatMap(([pattern, label]) => [...effects.matchAll(pattern)].map(label)))];
}

/** What a type of node does. Its number, if it has one, is added to the labels that carry numbers. */
const PARSED: [RegExp, string[]][] = [
    [/draw|balance_hand/, ['draw']],
    [/^gain_lore/, ['gain lore']],
    [/lore_loss/, ['lose lore']],
    [/^move_damage/, ['move damage']],
    [/heal|remove_(?:all_)?damage/, ['heal']],
    [/damage_counter|enters_with_damage/, ['damage counter']],
    [/^(?!move_|remove_|prevent|enters).*damage(?!_counter)/, ['damage']],
    [/banish/, ['banish']],
    [/return|to_hand|reveal_and_draw|reveal_until/, ['return']],
    [/(?<!cant_)ready/, ['ready']],
    [/exert(?!ed)/, ['exert']],
    [/(?<!from_|in_|allow_ink_from_)discard(?!_to)|mill|balance_hand/, ['discard']],
    [/ink/, ['inkwell']],
    [/(?<!enters?_)play|free/, ['free', 'play']],
    [/allow_shift/, ['play']],
    [/(?:additional|extra)_ink|ink_(?:additional|from|extra)/, ['more ink']],
    [/no_damage|prevent|damage_immun|take_no/, ['no damage']],
    [/under/, ['under']],
    [/hand|opponent_(?:play_)?reveal/, ['see hand']],
    [/classification|subtype/, ['classification']],
    [/search|reveal_until/, ['search', 'shuffle']],
    [/look|reveal|scry|one_to_hand|distribute|mill/, ['top cards', 'into deck']],
    [/shuffle/, ['shuffle']],
    [/we_know_the_way/, ['shuffle', 'top cards', 'free', 'play', 'return']], // one card's text as one effect
    [/deck|on_top|on_bottom/, ['into deck']],
    [/^pay_to_resolve|^ink$/, ['pay for it']],
    [/^cost_(?:reduction|increase)|move_cost|sing_cost|shift_cost|ability_cost/, ['pay']],
];

const RESTRICTIONS: [RegExp, string][] = [
    [/be_?challenged/, "can't be challenged"], [/challenge(?!d)/, "can't challenge"], [/quest/, "can't quest"], [/sing/, "can't sing"],
    [/ready/, "can't ready"], [/play/, "can't play"], [/move/, "can't move"], [/exert/, "can't exert"], [/damage/, "can't be dealt damage"],
    [/gain_lore/, "can't gain lore"], [/lose_lore/, "can't lose lore"],
];

const numbersOf = (node: any): string[] => {
    const values = Object.entries(node).filter(([key]) => !/^(?:target|filter|type)$/.test(key)).map(([, value]) => value);
    const plain = values.filter(value => typeof value === 'number').map(value => ` ${Math.abs(value as number)}`);
    return plain.length > 0 && !values.some((value: any) => value?.type) ? plain : [''];
};

/** Every label in a parse. One without a number has an amount that is counted when it happens. */
export function parsedEffects(node: any, found = new Set<string>()): Set<string> {
    if (!node || typeof node !== 'object') return found;
    if (Array.isArray(node)) { node.forEach(child => parsedEffects(child, found)); return found; }
    const type = String(node.type ?? '');
    // heal_and_draw: the number is only the first one's
    const numbers = /_and_/.test(type) ? [''] : numbersOf(node);
    for (const [pattern, labels] of PARSED) {
        if (pattern.test(type)) for (const label of labels) for (const n of numbers) found.add(label + n);
    }
    if (/^(?:cant_|restriction|prevent|protection|inkwell_restriction)/.test(type)) {
        const what = [type, node.restriction, node.restrictionType, node.preventionType, node.protectionType].join(' ');
        for (const [pattern, label] of RESTRICTIONS) if (pattern.test(what)) found.add(label);
    }
    if (node.stat) for (const n of numbers) found.add(`${node.stat}${node.amount < 0 || node.negative ? n.replace(' ', ' -') : n}`);
    for (const [stat, amount] of Object.entries(node.modifiers ?? {})) found.add(`${stat} ${amount}`);
    if (node.keyword) {
        const [keyword, plus] = String(node.keyword).toLowerCase().split(' +');
        for (const n of plus ? [` ${plus}`] : numbers) found.add(`${type === 'remove_keyword' ? 'lose' : 'keyword'} ${keyword}${n}`);
    }
    if (node.oncePerName) found.add("can't play"); // another character with that name (Remember Me)
    if (node.payWith) found.add(node.payWith.how.replace(/^put_on_.*/, 'into deck'));
    if (/^no_damage_(?:from_challenges|while_challenging)$/.test(node.restriction)) found.add('no damage');
    if (/challenge_ready/.test([type, node.ability, node.restriction].join(' '))) found.add('challenge ready');
    if (type === 'exert_self') found.add('enters exerted');
    if (type === 'ability_loss') found.add(`lose ${node.ability}`).add(`keyword ${node.ability}`); // "… and can't gain Evasive"
    for (const destination of [node.destination, ...(node.destinations ?? [])].filter(Boolean)) {
        found.add({ hand: 'return', discard: 'discard', inkwell: 'inkwell' }[destination as string] ?? 'into deck');
    }
    if (node.restDestination) found.add('into deck').add(node.restDestination);
    if (node.free || node.amount === 'free') found.add('free');
    if (node.shuffle) found.add('shuffle');
    if (node.exerted || node.enters_exerted || node.entersExerted || /enters?_play_exerted/.test(type)) found.add('enters exerted');
    for (const [key, value] of Object.entries(node)) {
        // Texts kept for the player prove nothing, and neither do a cost, a trigger or a condition.
        if (!/^(?:rawText|abilityName|text|description|costs?|condition|eventConditions|triggerFilter|gate|event)$/.test(key)
            || (key === 'cost' && type !== 'activated' && (value as any)?.type)) parsedEffects(value, found);
    }
    return found;
}

const traced = (printed: string, parsed: Set<string>): boolean => {
    const label = printed.toLowerCase();
    const kind = label.replace(/ -?\d+$/, '');
    return parsed.has(label) || parsed.has(kind) || (kind === label && [...parsed].some(p => p.replace(/ -?\d+$/, '') === kind));
};

/** "Card: draw 2" for each effect a card prints that its parse does not have. */
export function findLostEffects(cards: any[], parse: (card: any) => any[]): string[] {
    const lost = new Set<string>();
    for (const card of cards) {
        const whole = ManualOverrides[card.fullName] && [{ text: card.fullText ?? '', only: card }];
        for (const { text, only } of whole || textUnits(card)) {
            if (/to sing this song for free/.test(clean(text))) continue;
            const printed = printedEffects(text);
            if (!printed.length) continue;
            let abilities: any[] = [];
            try { abilities = parse(only) || []; } catch { /* parser-coverage-guard owns parse failures */ }
            const parsed = parsedEffects(abilities);
            // "You may discard a card to …", where the parse made that the ability's cost
            if (!/ [—–] /.test(text)) for (const { type, costs, cost } of abilities) {
                // Nothing pays a `cost` on a triggered ability.
                const priced = type === 'activated' ? Object.keys(cost ?? {}) : [];
                for (const paid of costs ?? priced.map(type => ({ type }))) parsedEffects(paid, parsed);
            }
            for (const effect of printed) if (!traced(effect, parsed)) lost.add(`${card.fullName}: ${effect}`);
        }
    }
    return [...lost].sort();
}
