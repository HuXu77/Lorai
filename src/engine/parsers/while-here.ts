/**
 * "Characters get +1 ¤ while here." / "Villain characters gain Ward and Resist +1 while here."
 *
 * On a location, "while here" says WHO gets the buff, not whether the ability is on: some characters
 * are here while others aren't. So it is part of the target filter (`at_location: 'self'`, "at the
 * card that asks"), never a condition, which would be asked about the location itself.
 */
import { parseStat } from './pattern-matchers';

const STAT_CHANGE = /^([+-]\d+) (¤|⛉|🛡️|◊|strength|willpower|lore)$/i;
const KEYWORD = /^([A-Z][a-z]+(?: [A-Z][a-z]+)*)(?: \+(\d+))?$/;

/** Which characters, beyond being here. Null when the wording is not fully understood. */
function parseWho(subtype?: string, preposition?: string, detail?: string): any | null {
    const filter: any = { at_location: 'self' };
    if (subtype) {
        if (!/^[A-Z]\w*$/.test(subtype) || /^(?:your|opposing|other|all|each)$/i.test(subtype)) return null;
        filter.subtype = subtype;
    }
    if (preposition?.toLowerCase() === 'named') filter.name = detail;
    if (preposition?.toLowerCase() === 'with') {
        const strength = detail!.match(/^(\d+) (?:¤|strength) or more$/i);
        if (strength) filter.minStrength = parseInt(strength[1]);
        else if (KEYWORD.test(detail!)) filter.keyword = detail;
        else return null;
    }
    return filter;
}

/** The effects of a "characters get/gain … while here" ability, or null if the text is something else. */
export function parseWhileHere(text: string): any[] | null {
    const m = text.match(/^(?:(\S+) )?characters(?: (named|with) (.+?))? ((?:get|gain) [^.“"]+) while here\b/i);
    if (!m) return null;
    const filter = parseWho(m[1], m[2], m[3]);
    if (!filter) return null;

    const effects: any[] = [];
    let verb = '';
    for (const words of m[4].split(/,? and |, /)) {
        const part = words.replace(/^(?:get|gain) /i, own => { verb = own.trim().toLowerCase(); return ''; });
        const target = { type: 'all_characters', filter: { ...filter } };
        if (verb === 'get') {
            const change = part.match(STAT_CHANGE);
            if (!change) return null;
            effects.push({ type: 'modify_stats', stat: parseStat(change[2]), amount: parseInt(change[1]), target });
        } else {
            const grant = part.match(KEYWORD);
            if (!grant) return null;
            effects.push({ type: 'grant_keyword', keyword: grant[1], ...(grant[2] && { amount: parseInt(grant[2]) }), target });
        }
    }
    return effects;
}
