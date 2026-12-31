/**
 * "Chosen character gains Ward and Evasive until the start of your next turn."
 * "Your other characters gain Support this turn." / "This character gets +1 ◊ and loses Reckless this turn."
 *
 * One sentence: who changes, a list of changes, and how long they last (nothing, on a static
 * ability). Null unless every word is understood, so nothing is ever half read.
 */
import { splitForEach } from './for-each-parser';
import { parseStat } from './pattern-matchers';
import { parseGrantedAbility } from './granted-ability';

const CHOSEN = /^(another )?chosen (opposing )?(?:([A-Z]\w+) )?character(?: named ([A-Z][\w' -]*?))?( of yours)?( with no damage)?$/i;
const YOURS = /^your (other )?(?:([A-Z]\w+) )?characters(?: (with|named) ([A-Z]\w+)| (at locations))?$/i;
/** On a location, of an ability its characters have "while here" (while-here.ts reads the plain buffs). */
const HERE = /^(?:([A-Z]\w+) )?[Cc]haracters$/;
const PRONOUN = /^(?:they|it|he|she)$/i;
/** Read as a subtype by the patterns above, but it is a state. */
const NOT_A_SUBTYPE = /^(?:damaged|undamaged|exerted|ready|other|opposing)$/i;

const KEYWORD = /^(Rush|Evasive|Alert|Ward|Bodyguard|Support|Reckless|Adventurous|Singer|(?:Resist|Challenger)(?= \+))(?: \+?(\d+))?$/i;
const STAT = /^([+-]\d+) (¤|⛉|◊)$/;
const RETURNS_TO_HAND = /^When this character is banished in a challenge, (you may )?return this card to your hand$/i;

/** " and " or a comma, but not inside a quoted ability: what follows it holds whole quotes only. */
const SEPARATOR = /(?:,? and |, )(?=(?:[^“”"]*[“"][^“”"]*[”"])*[^“”"]*$)/;

const DURATIONS: [RegExp, string][] = [
    [/ this turn$/i, 'turn'],
    [/ until the start of (?:your|his) next turn$/i, 'until_next_turn_start'],
    [/ during their next turn$/i, 'next_turn'],
];

function parseWho(who: string): any | null {
    let m: RegExpMatchArray | null;
    if ((m = who.match(CHOSEN))) {
        if (m[3] && NOT_A_SUBTYPE.test(m[3])) return null;
        const filter = {
            ...(m[1] && { excludeSelf: true }), ...(m[2] && { opposing: true }), ...(m[3] && { subtype: m[3] }),
            ...(m[4] && { name: m[4] }), ...(m[5] && { mine: true }), ...(m[6] && { damaged: false }),
        };
        return { type: 'chosen_character', ...(Object.keys(filter).length > 0 && { filter }) };
    }
    if ((m = who.match(YOURS))) {
        if (m[2] && NOT_A_SUBTYPE.test(m[2])) return null;
        return { type: 'all_characters', filter: { mine: true, ...(m[1] && { other: true }), ...(m[2] && { subtypes: [m[2]] }),
            ...(m[3] && { [m[3].toLowerCase() === 'with' ? 'keyword' : 'name']: m[4] }), ...(m[5] && { at_location: true }) } };
    }
    if (/^all characters at that location$/i.test(who)) return { type: 'all_characters', filter: { at_location: 'same' } };
    if ((m = who.match(/^[Yy]our (?:([A-Z]\w+(?: [A-Z]\w+)*) )?(items|locations)$/))) return { type: `your_${m[2]}`, ...(m[1] && { filter: { subtype: m[1] } }) };
    if (/^this (?:character|location)$/i.test(who)) return { type: 'self' };
    if ((m = who.match(/^(?:opposing (damaged )?characters|each opposing (damaged )?character)$/i))) return { type: 'all_opposing_characters', ...((m[1] ?? m[2]) && { filter: { damaged: true } }) };
    // The character the trigger is about: "Whenever you play a character, they gain …"
    if (PRONOUN.test(who)) return { type: 'trigger_source' };
    return null;
}

function parseChange(verb: string, change: string): any | null {
    let m: RegExpMatchArray | null;
    if (/^lose/i.test(verb)) return (m = change.match(KEYWORD)) && { type: 'remove_keyword', keyword: capitalized(m[1]) };
    if ((m = change.match(STAT))) return { type: 'modify_stats', stat: parseStat(m[2]), amount: parseInt(m[1]) };
    if ((m = change.match(KEYWORD))) {
        return { type: 'grant_keyword', keyword: capitalized(m[1]), ...(m[2] && { amount: parseInt(m[2]) }) };
    }
    if ((m = change.match(/^counts as having ([+-]\d+) cost to sing songs$/i))) return { type: 'modify_sing_cost', amount: parseInt(m[1]) };
    if (/^can't (?:⟳|exert) to sing songs$/i.test(change)) return { type: 'restriction', restriction: 'cant_exert_to_sing' };
    // Arthur - King Victorious; Mulan - Imperial General
    if (/^(?:can|This character can) challenge ready characters$/i.test(change)) {
        return { type: 'grant_ability', ability: 'can_challenge_ready' };
    }
    if (/^This character takes no damage from challenges$/i.test(change)) {
        return { type: 'restriction', restriction: 'no_damage_from_challenges' };
    }
    if ((m = change.match(RETURNS_TO_HAND))) {
        return {
            type: 'grant_triggered_ability',
            ability: {
                event: 'character_banished_in_challenge',
                triggerFilter: { target: 'self' },
                effects: [{ type: 'return_to_hand', target: { type: 'self' }, ...(m[1] && { optional: true }) }],
                rawText: change,
            },
        };
    }
    return parseGrantedAbility(change);
}

const capitalized = (keyword: string) => keyword[0].toUpperCase() + keyword.slice(1).toLowerCase();

export function parseCharacterChanges(text: string): any[] | null {
    // "… for each card in your hand": every change is multiplied
    const forEach = splitForEach(text);
    let sentence = forEach?.sentence ?? text.trim().replace(/\.$/, '').replace(/^then (?=chosen )/i, '');
    let duration: string | undefined;
    for (const [pattern, name] of DURATIONS) {
        if (pattern.test(sentence)) {
            sentence = sentence.replace(pattern, '');
            duration = name;
            break;
        }
    }
    const here = /” while here$/.test(sentence);
    if (here) sentence = sentence.replace(/ while here$/, '');
    const m = sentence.match(/^(.+?) (gains?|gets?|loses?) (.+)$/i);
    const present = here && m?.[1].match(HERE);
    const target = present ? { type: 'all_characters', filter: { at_location: 'self', ...(present[1] && { subtype: present[1] }) } }
        : m && !here && parseWho(m[1]);
    if (!m || !target || (target.type === 'chosen_character' && !duration)) return null;

    const effects: any[] = [];
    let verb = m[2];
    for (const piece of m[3].split(SEPARATOR)) {
        const own = piece.match(/^(gains?|gets?|loses?) (.+)$/i);
        if (own) verb = own[1];
        const change = parseChange(verb, (own ? own[2] : piece).replace(/^[“"]|[”"]$/g, ''));
        if (!change) return null;
        // Granting an ability for good would need taking it away again when this card leaves play
        if (!duration && /^grant_(?:triggered_)?ability$/.test(change.type)) return null;
        if (forEach && change.amount === undefined) return null;
        effects.push({
            ...change,
            ...(forEach && { amount: forEach.per(change.amount) }),
            // Chosen once, however many changes
            target: effects.length > 0 && target.type === 'chosen_character' ? { type: 'same_target' } : { ...target },
            ...(duration && { duration }),
        });
    }
    return effects;
}

/** "give chosen character +2 ¤ this turn" is "chosen character gets +2 ¤ this turn". */
export const asChange = (sentence: string) => sentence.replace(
    /^give ((?:another )?chosen .*?character(?: of yours)?|them|him|her|(?:this|that) character) (?=(\+|-)?)/i,
    (_all, who, plus) => `${who} ${plus ? 'gets' : 'gains'} `);

/** "You may give chosen character -2 ¤ until the start of your next turn": choosing nobody declines. */
export function parseGift(text: string): any[] | null {
    const m = text.trim().match(/^you may (give .+)$/i);
    const effects = m && parseCharacterChanges(asChange(m[1]));
    if (effects?.[0].target.type !== 'chosen_character') return null;
    effects[0].target.upTo = true;
    return effects;
}

/**
 * "Chosen location of yours can't be challenged until the start of your next turn" and "Chosen opposing
 * character can't challenge and must quest during their next turn if able".
 */
export function parseTemporaryRestrictions(text: string): any[] | null {
    const m = text.trim().match(/^chosen (opposing )?(character|location)( of yours)? can't (?:(be challenged|challenge) until the start of your next turn|challenge and must quest during their next turn if able)\.?$/i);
    if (!m) return null;
    const [, opposing, kind, mine, restricted] = m;
    const filter = { ...(opposing && { opposing: true }), ...(mine && { mine: true }) };
    const target = { type: `chosen_${kind.toLowerCase()}`, ...(Object.keys(filter).length > 0 && { filter }) };
    if (restricted) return [{ type: 'restriction', restriction: `cant_${restricted.toLowerCase().replace(' ', '_')}`, target, duration: 'until_next_turn_start' }];
    return [
        { type: 'restriction', restriction: 'cant_challenge', target, duration: 'next_turn' },
        { type: 'force_quest', target: { type: 'same_target' }, duration: 'next_turn' },
    ];
}
