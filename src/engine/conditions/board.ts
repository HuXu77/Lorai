import { hasCardUnder } from '../cards-under';
import { ConditionRule, GateContext } from './types';
import { matchesFilter } from '../abilities/card-filter';

/**
 * Conditions about the CURRENT game state: cards in play/discard/hand/inkwell, damage, lore.
 *
 * Most of these clauses are one sentence — <who> has <how many> <which cards> <where> — so a single
 * rule (`gate_card_count`) owns that sentence, and `parseCardPhrase` owns the noun phrase in it.
 */

type Who = 'you' | 'opponent' | 'anyone';

interface Qualifier {
    stat?: 'strength' | 'willpower' | 'lore' | 'cost' | 'damage';
    min?: number;
    max?: number;
    keyword?: string;
    cardUnder?: boolean;
}

/** One description a card can satisfy, e.g. "exerted Hero character with 5 ¤ or more". */
interface CardTerm {
    types: string[];
    subtypes?: string[];
    /** Ink colours: "Amber characters". Capitalised like a subtype, but printed as the card's ink. */
    colors?: string[];
    names?: string[];
    other?: boolean;
    ready?: boolean;
    qualifiers: Qualifier[];
}

export interface CardPhrase {
    terms: CardTerm[];
    min?: number;
    max?: number;
    /** "characters named Dewey and Louie", "a Hero character and a Pirate character": each term needs a match. */
    eachTerm?: boolean;
}

const KEYWORDS = [
    'Alert', 'Bodyguard', 'Boost', 'Challenger', 'Evasive', 'Reckless', 'Resist', 'Rush', 'Shift',
    'Sing Together', 'Singer', 'Support', 'Vanish', 'Ward',
];
const INK_COLORS = ['Amber', 'Amethyst', 'Emerald', 'Ruby', 'Sapphire', 'Steel'];
const STAT_SYMBOLS: Record<string, 'strength' | 'willpower' | 'lore'> = { '¤': 'strength', '⛉': 'willpower', '◊': 'lore' };
/** Lowercase words that occur inside printed card names; any other one means the name has ended. */
const NAME_WORDS = /^(?:a|and|as|at|by|et|for|from|in|into|is|it|o'|of|on|or|the|to|von|vs)$/;

const isKeyword = (word: string) => KEYWORDS.some(k => k.toLowerCase() === word.toLowerCase());
/** Card text capitalises subtypes, so a lowercase word here is a qualifier we do not know. */
const isSubtype = (text: string) => /^[A-Z][\w'’-]*(?: [A-Z][\w'’-]*)*$/.test(text) && !isKeyword(text);
const isName = (text: string) => /^[^a-z]/.test(text) && text.split(' ').every(w => /^[^a-z]/.test(w) || NAME_WORDS.test(w));

/** "with 5 ¤ or more", "with cost 2 or less", "with damage", "with Evasive", "with a card under them". */
function parseQualifier(text: string): Qualifier | null {
    const body = text.match(/^with (.+)$/i)?.[1];
    if (!body) return null;
    if (/^damage$/i.test(body)) return { stat: 'damage', min: 1 };
    if (/^no damage$/i.test(body)) return { stat: 'damage', max: 0 };
    if (/^a card under (?:them|him|her|it)$/i.test(body)) return { cardUnder: true };
    if (isKeyword(body)) return { keyword: body };

    const m = body.match(/^(?:(\d+) (¤|⛉|◊|damage)|cost (\d+)) or (more|less)$/i);
    if (!m) return null;
    const bound = Number(m[1] ?? m[3]);
    const stat = m[3] ? 'cost' : STAT_SYMBOLS[m[2]] ?? 'damage';
    return /more/i.test(m[4]) ? { stat, min: bound } : { stat, max: bound };
}

/** The part of a card phrase after its article or number: "exerted Hero character named X". */
function parseTerm(text: string, zone: string): { term: CardTerm; allNames?: string[] } | null {
    const m = text.match(
        /^(?:(exerted|ready|damaged) )?(?:(.+?) )??((?:character|item|location|action|song)s?(?: or (?:character|item|location|action|song)s?)*)?( ?\bcards?)?(?: named (.+?))?( with .+)?$/i);
    if (!m) return null;
    const [, state, subtypeText, nouns, cardWord, nameText, withText] = m;

    // Lorcana calls it a "character" in play and a "character card" everywhere else.
    if (zone === 'play' ? (!nouns || cardWord) : !cardWord) return null;

    const term: CardTerm = {
        types: nouns ? nouns.toLowerCase().split(' or ').map(n => n.replace(/s$/, '')) : [],
        qualifiers: [],
    };
    if (subtypeText) {
        const words = subtypeText.split(/,? or |, /);
        if (!words.every(isSubtype)) return null;
        const colors = words.filter(w => INK_COLORS.includes(w));
        if (colors.length > 0 && colors.length < words.length) return null;
        term[colors.length > 0 ? 'colors' : 'subtypes'] = words;
    }
    if (/damaged/i.test(state ?? '')) term.qualifiers.push({ stat: 'damage', min: 1 });
    else if (state) term.ready = /ready/i.test(state);
    if (withText) {
        const qualifier = parseQualifier(withText.trim());
        if (!qualifier) return null;
        term.qualifiers.push(qualifier);
    }
    if (!nameText) return { term };

    if (!isName(nameText)) return null;
    const plural = /s$/i.test((cardWord || nouns)!.trim());
    if (plural && nameText.includes(' and ')) {
        const allNames = nameText.split(' and ');
        return allNames.every(isName) ? { term, allNames } : null;
    }
    // Some card names contain " or ", so the unsplit text stays a candidate.
    term.names = nameText.includes(' or ') ? [nameText, ...nameText.split(' or ')] : [nameText];
    return { term };
}

/** "another Seven Dwarfs character or a Princess character", "2 or more other Toy characters". */
export function parseCardPhrase(text: string, zone: string, trailing?: string): CardPhrase | null {
    // "a Seven Dwarfs character and a Princess character": each half needs a match.
    const both = text.split(/ and (?=(?:an?|another) )/i);
    if (both.length > 1) {
        const halves = both.map(half => parseCardPhrase(half, zone));
        if (trailing || !halves.every(half => half?.terms.length === 1 && half.min === 1)) return null;
        return { terms: halves.flatMap(half => half!.terms), min: 1, eachTerm: true };
    }

    const phrase: CardPhrase = { terms: [], min: 1 };
    const parts = text.split(/ or (?=(?:an?|another) )/i);
    // A trailing "with …" could govern either half of "an X or a Y"; do not guess.
    if (parts.length > 1 && trailing) return null;
    const trailingQualifier = trailing ? parseQualifier(trailing) : undefined;
    if (trailingQualifier === null) return null;

    for (const part of parts) {
        // "characters named Dewey and Louie" is the one phrase that needs no article or number.
        const m = part.match(/^(?:(?:an?|(another)|(?:(any|no|one or more)|(\d+)(?: or more)?)( other)?) )?(.+)$/i)!;
        const [, another, word, count, other, body] = m;
        const bare = body.length === part.length;
        if (parts.length > 1 && (word || count)) return null;
        if (/^no$/i.test(word ?? '')) {
            delete phrase.min;
            phrase.max = 0;
        } else if (count) {
            phrase.min = Number(count);
        }

        const parsed = parseTerm(body, zone);
        if (!parsed) return null;
        const { term, allNames } = parsed;
        if (bare && !allNames) return null;
        if (another || other) term.other = true;
        if (trailingQualifier) term.qualifiers.push(trailingQualifier);
        if (!allNames) {
            phrase.terms.push(term);
            continue;
        }
        if (parts.length > 1 || word || count) return null;
        phrase.eachTerm = true;
        phrase.terms.push(...allNames.map(name => ({ ...term, names: [name] })));
    }
    return phrase;
}

/**
 * Keywords printed on the card, granted by a static ability (written to `card.keywords` by
 * recalculateEffects) or granted by a resolved effect (`activeEffects`). Limit: static grants are as
 * fresh as the last recalculation, and grants only getModifiedKeywords knows about are not seen.
 * `meta.grantedKeywords` is deliberately ignored: nothing clears it when a grant expires.
 */
function hasKeyword(card: any, keyword: string, turnManager: any): boolean {
    const granted = (turnManager?.game?.state?.activeEffects ?? [])
        .filter((e: any) => (e.type === 'grant_keyword' || e.modificationType === 'grant_keyword')
            && (e.targetCardId === card.instanceId || e.targetCardIds?.includes(card.instanceId)))
        .map((e: any) => e.keyword ?? e.params?.keyword);
    const wanted = keyword.toLowerCase();
    if (card.lostKeywords?.includes(wanted)) return false;
    return [...(card.keywords ?? []), ...(card.baseKeywords ?? []), ...(card.keywordAbilities ?? []), ...granted]
        // Numeric keywords carry their value: "Challenger +2", "Singer 5".
        .some(k => String(k ?? '').toLowerCase().replace(/ \+?\d+$/, '') === wanted);
}

function matchesTerm(candidate: any, term: CardTerm, { turnManager, card }: GateContext): boolean {
    if (term.other && candidate.instanceId === card?.instanceId) return false;
    if (term.types.length && !term.types.some(cardType => matchesFilter(candidate, { cardType }))) return false;
    if (term.subtypes && !matchesFilter(candidate, { subtypes: term.subtypes })) return false;
    if (term.colors && !String(candidate.color ?? '').split('-').some(c => term.colors!.includes(c))) return false;
    if (term.names && !term.names.some(name => matchesFilter(candidate, { name }))) return false;
    if (term.ready !== undefined && Boolean(candidate.ready) !== term.ready) return false;
    return term.qualifiers.every(q => {
        if (q.keyword) return hasKeyword(candidate, q.keyword, turnManager);
        if (q.cardUnder) return hasCardUnder(candidate);
        const value = candidate[q.stat!] ?? 0;
        return value >= (q.min ?? -Infinity) && value <= (q.max ?? Infinity);
    });
}

/**
 * Clauses that say the same thing as "<who> has <cards> in play" in another word order:
 * "an opposing damaged character is in play", "another character in play has damage",
 * "2 or more characters of yours are exerted", "there are 5 or more characters with damage in play".
 */
function inPlayInOtherWords(clause: string): { who: Who; cards: string } | null {
    let m: RegExpMatchArray | null;
    if ((m = clause.match(/^an opposing (.+) is in play$/i))) return { who: 'opponent', cards: `a ${m[1]}` };
    if ((m = clause.match(/^(an? .+|another .+) in play has damage$/i))) return { who: 'anyone', cards: `${m[1]} with damage` };
    if ((m = clause.match(/^(\d+ or more) characters of yours are exerted$/i))) return { who: 'you', cards: `${m[1]} exerted characters` };
    if ((m = clause.match(/^there(?:['’]s| is| are) (.+) in play$/i))) return { who: 'anyone', cards: m[1] };
    return null;
}

const strengthsOf = (player: any): number[] =>
    player.play.filter((c: any) => matchesFilter(c, { cardType: 'character' })).map((c: any) => c.strength ?? 0);

const costsOf = (player: any): number[] =>
    player.play.filter((c: any) => matchesFilter(c, { cardType: 'character' })).map((c: any) => c.cost ?? 0);

/** Is this another card with the same name? */
const sameName = (card: any, other: any): boolean =>
    !!other && card.instanceId !== other.instanceId && matchesFilter(card, { name: other.name });

const opponentsOf = ({ turnManager, player }: GateContext): any[] =>
    (Object.values(turnManager.game.state.players) as any[]).filter(p => p.id !== player.id);

/** Do these cards contain what the phrase asks for? */
export function phraseHolds(cards: any[], { terms, eachTerm, min = 0, max = Infinity }: CardPhrase, ctx: GateContext): boolean {
    if (eachTerm) return terms.every(t => cards.some(c => matchesTerm(c, t, ctx)));
    const count = countPhrase(cards, { terms }, ctx);
    return count >= min && count <= max;
}

/** How many of these cards the phrase describes. */
export function countPhrase(cards: any[], { terms }: CardPhrase, ctx: GateContext): number {
    return cards.filter(c => terms.some(t => matchesTerm(c, t, ctx))).length;
}

export const BOARD_RULES: ConditionRule[] = [
    {
        // "you have another Hero character in play", "an opponent has a damaged character in play",
        // "a Princess or Queen character is in play", "there's a song card in your discard"
        type: 'gate_card_count',
        parse: clause => {
            let who: Who;
            let zone: 'play' | 'discard' = 'play';
            let phrase: CardPhrase | null;
            let m: RegExpMatchArray | null;
            const reworded = inPlayInOtherWords(clause);
            if (reworded) {
                who = reworded.who;
                phrase = parseCardPhrase(reworded.cards, zone);
            } else if ((m = clause.match(/^(?:(?:you have|there(?:['’]s| is| are)) (.+) in your|an opponent has (.+) in their) discard$/i))) {
                who = m[1] ? 'you' : 'opponent';
                zone = 'discard';
                phrase = parseCardPhrase(m[1] ?? m[2], zone);
            } else if ((m = clause.match(/^(you have|an opponent has) (.+) in play(?: (with .+))?$/i))) {
                who = /^you/i.test(m[1]) ? 'you' : 'opponent';
                phrase = parseCardPhrase(m[2], zone, m[3]);
            } else if ((m = clause.match(/^(.+) (?:is|are) in play$/i))) {
                who = 'anyone';
                phrase = parseCardPhrase(m[1], zone);
            } else {
                return null;
            }
            return phrase && { type: 'gate_card_count', who, zone, ...phrase };
        },
        evaluate: (condition, ctx) => {
            const { who, zone } = condition;
            const holds = (cards: any[]) => phraseHolds(cards, condition, ctx);
            if (who === 'you') return holds(ctx.player[zone]);
            const opponents = opponentsOf(ctx);
            if (who === 'opponent') return opponents.some(p => holds(p[zone]));
            return holds([ctx.player, ...opponents].flatMap(p => p[zone]));
        },
    },
    {
        // "you have 5 or more cards in your inkwell", "an opponent has no cards in their hand",
        // "you have 7 ⬡ or more". Cards in the inkwell count whether they are ready or not.
        type: 'gate_zone_total',
        parse: clause => {
            const ink = clause.match(/^you have (\d+) ⬡ or (more|less)$/i);
            if (ink) return { type: 'gate_zone_total', who: 'you', zone: 'inkwell', [/more/i.test(ink[2]) ? 'min' : 'max']: Number(ink[1]) };
            const m = clause.match(
                /^(?:(you) have|an opponent has|one or more opponents have) (?:(no)|(\d+) or (more|fewer|less)) cards in (your|their) (hand|inkwell)s?$/i);
            if (!m || Boolean(m[1]) !== /your/i.test(m[5])) return null;
            const [, you, none, count, direction, , zone] = m;
            const bound = none ? { max: 0 } : /more/i.test(direction) ? { min: Number(count) } : { max: Number(count) };
            return { type: 'gate_zone_total', who: you ? 'you' : 'opponent', zone: zone.toLowerCase(), ...bound };
        },
        evaluate: ({ who, zone, min = 0, max = Infinity }, ctx) =>
            (who === 'you' ? [ctx.player] : opponentsOf(ctx)).some(p => p[zone].length >= min && p[zone].length <= max),
    },
    {
        // Flippant Taunt
        type: 'gate_opponents',
        parse: clause => {
            const m = clause.match(/^you have (\d+) or more opponents$/i);
            return m && { type: 'gate_opponents', min: Number(m[1]) };
        },
        evaluate: ({ min }, ctx) => opponentsOf(ctx).length >= min,
    },
    {
        // "you have more items in play than each opponent", "an opponent has more characters in play than you"
        type: 'gate_compare_in_play',
        parse: clause => {
            const m = clause.match(/^(?:(you) have|an opponent has) more (character|item|location)s in play than (you|each opponent|an opponent)$/i);
            if (!m || Boolean(m[1]) === /^you$/i.test(m[3])) return null;
            return {
                type: 'gate_compare_in_play', subject: m[1] ? 'you' : 'opponent',
                cardType: m[2].toLowerCase(), every: /^each/i.test(m[3]),
            };
        },
        evaluate: ({ subject, cardType, every }, ctx) => {
            const count = (p: any) => p.play.filter((c: any) => matchesFilter(c, { cardType })).length;
            const mine = count(ctx.player);
            const holds = (opponent: any) => subject === 'you' ? mine > count(opponent) : count(opponent) > mine;
            return every ? opponentsOf(ctx).every(holds) : opponentsOf(ctx).some(holds);
        },
    },
    {
        // "you have a character in play with more ¤ than each opposing character". True when the
        // opponents have no characters. Limit: a character's ¤ is as of the last recalculation.
        type: 'gate_strongest_character',
        parse: clause => /^you have a character in play with more ¤ than each opposing character(?: in play)?$/i.test(clause)
            ? { type: 'gate_strongest_character' } : null,
        evaluate: (_condition, ctx) => {
            const mine = strengthsOf(ctx.player);
            return mine.length > 0 && Math.max(...mine) > Math.max(-Infinity, ...opponentsOf(ctx).flatMap(strengthsOf));
        },
    },
    {
        // Duchess. Among the characters of all players.
        type: 'gate_highest_cost',
        parse: clause => /^you have a character in play with the highest cost or tied for highest cost$/i.test(clause)
            ? { type: 'gate_highest_cost' } : null,
        evaluate: (_condition, ctx) => {
            const mine = costsOf(ctx.player);
            return mine.length > 0 && Math.max(...mine) >= Math.max(0, ...opponentsOf(ctx).flatMap(costsOf));
        },
    },
    {
        // Jukebox: "it" is the song that was played, which is over and in the discard itself.
        type: 'gate_same_name_in_discard',
        parse: clause => /^it has the same name as another card in your discard$/i.test(clause) ? { type: 'gate_same_name_in_discard' } : null,
        evaluate: (_condition, { player, eventContext }) => player.discard.some((c: any) => sameName(c, eventContext?.card)),
    },
    {
        // Spyglass Hat, Ariel - Collector of Oddities
        type: 'gate_new_item_name',
        parse: clause => /^the item you played has a different name than each other item you have in play$/i.test(clause)
            ? { type: 'gate_new_item_name' } : null,
        evaluate: (_condition, { player, eventContext }) => !player.play.some((c: any) =>
            matchesFilter(c, { cardType: 'item' }) && sameName(c, eventContext?.card)),
    },
    {
        // "an opponent has more cards in their hand than you". "chosen opponent" is read as "an
        // opponent": the same thing in a two-player game, the only kind the engine plays.
        type: 'gate_compare_card_totals',
        parse: clause => {
            const m = clause.match(
                /^(?:(you) have|(?:an|chosen) opponent has) (more|fewer) cards in (your|their) (hand|inkwell) than (you|each opponent|each opposing player|an opponent)$/i);
            if (!m) return null;
            const [, you, direction, possessive, zone, than] = m;
            if (Boolean(you) !== /your/i.test(possessive) || Boolean(you) === /^you$/i.test(than)) return null;
            return {
                type: 'gate_compare_card_totals',
                subject: you ? 'you' : 'opponent',
                direction: direction.toLowerCase(),
                zone: zone.toLowerCase(),
                every: /^each/i.test(than),
            };
        },
        evaluate: ({ subject, direction, zone, every }, ctx) => {
            const mine = ctx.player[zone].length;
            const holds = (opponent: any) => {
                const theirs = opponent[zone].length;
                return (subject === 'you') === (direction === 'more') ? mine > theirs : mine < theirs;
            };
            return every ? opponentsOf(ctx).every(holds) : opponentsOf(ctx).some(holds);
        },
    },
    {
        // "an opponent has 0 lore"
        type: 'gate_lore_total',
        parse: clause => {
            if (/^an opponent has more lore than you$/i.test(clause)) {
                return { type: 'gate_lore_total', who: 'opponent', moreThanYou: true };
            }
            const m = clause.match(/^(?:(you) have|an opponent has) (\d+)(?: or (more|less))? lore$/i);
            if (!m) return null;
            const amount = Number(m[2]);
            const bound = m[3]?.toLowerCase();
            return {
                type: 'gate_lore_total',
                who: m[1] ? 'you' : 'opponent',
                ...(bound !== 'less' && { min: amount }),
                ...(bound !== 'more' && { max: amount }),
            };
        },
        evaluate: ({ who, moreThanYou, min = 0, max = Infinity }, ctx) =>
            (who === 'you' ? [ctx.player] : opponentsOf(ctx)).some(p =>
                p.lore >= min && p.lore <= max && (!moreThanYou || p.lore > ctx.player.lore)),
    },
    {
        // "this character has 3 or more damage", "he has no damage". "they" and "it" are left out:
        // cards use those for some other card or player.
        type: 'gate_self_damage',
        parse: clause => {
            const m = clause.match(/^(?:this (?:character|location)|he|she) has (?:(no)|(\d+) or more) damage$/i);
            if (!m) return null;
            return m[1] ? { type: 'gate_self_damage', max: 0 } : { type: 'gate_self_damage', min: Number(m[2]) };
        },
        evaluate: ({ min = 0, max = Infinity }, { card }) => {
            const damage = card?.damage ?? 0;
            return Boolean(card) && damage >= min && damage <= max;
        },
    },
    {
        // "there's a card under this character"
        type: 'gate_self_card_under',
        parse: clause => /^(?:there(?:['’]s| is)|this character has) a card under (?:this (?:character|location)|him|her|them)$/i.test(clause)
            ? { type: 'gate_self_card_under' } : null,
        evaluate: (_condition, { card }) => hasCardUnder(card),
    },
    {
        type: 'gate_self_exerted',
        parse: clause => /^this character is exerted$/i.test(clause) ? { type: 'gate_self_exerted' } : null,
        evaluate: (_condition, { card }) => card?.ready === false,
    },
    {
        // "he has 5 ¤ or more" (Pete - Born to Cheat), "the challenging character has 6 ¤ or more"
        type: 'gate_strength',
        parse: clause => {
            const m = clause.match(/^(?:he|she|this character|(the challenging character)) has (\d+) ¤ or more$/i);
            return m && { type: 'gate_strength', of: m[1] ? 'challenger' : 'self', min: Number(m[2]) };
        },
        evaluate: ({ of, min }, { card, eventContext }) =>
            ((of === 'self' ? card : eventContext?.challenger ?? eventContext?.card)?.strength ?? 0) >= min,
    },
    {
        // An empty inkwell satisfies "all cards in your inkwell are exerted".
        type: 'gate_inkwell_exerted',
        parse: clause => /^all cards in your inkwell are exerted$/i.test(clause) ? { type: 'gate_inkwell_exerted' } : null,
        evaluate: (_condition, { player }) => player.inkwell.every((c: any) => !c.ready),
    },
];
