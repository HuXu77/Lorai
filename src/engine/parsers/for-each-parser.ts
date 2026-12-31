import { parseCount, PerAmount } from '../conditions/for-each';
import { parseTarget } from './pattern-matchers';

/** "for each X, do Y" says the same as "do Y for each X". */
export function splitForEach(text: string): { sentence: string; per: (each: number) => PerAmount } | null {
    const sentence = text.trim().replace(/\.$/, '');
    if (/\. /.test(sentence)) return null;
    const m = sentence.match(/^for each (.+?), (.+)$/i);
    const [rest, what] = m ? [m[2], m[1]] : [...(sentence.match(/^(.+?) for each (.+)$/i) ?? []).slice(1)];
    const count = what ? parseCount(what) : null;
    return count && { sentence: rest, per: each => ({ type: 'per', each, count }) };
}

/** "You may draw a card for each …", "gain 1 lore for each …", "deal 1 damage to chosen character for each …". */
export function parseForEach(text: string): any[] | null {
    const split = splitForEach(text);
    if (!split) return null;
    const { sentence, per } = split;
    let m: RegExpMatchArray | null;

    if ((m = sentence.match(/^(?:(you may )|(chosen player )|you )?draws? a card$/i))) {
        return [{
            type: 'draw', amount: per(1),
            ...(m[1] && { optional: true }), ...(m[2] && { target: { type: 'chosen_player' } }),
        }];
    }
    if ((m = sentence.match(/^(?:(you may )|you )?gain (\d+) lore$/i))) {
        return [{ type: 'gain_lore', amount: per(Number(m[2])), ...(m[1] && { optional: true }) }];
    }
    if ((m = sentence.match(/^(you may )?deal (\d+) damage to (chosen (?:opposing )?character)$/i))) {
        return [{ type: 'damage', amount: per(Number(m[2])), target: parseTarget(m[3]), ...(m[1] && { optional: true }) }];
    }
    return null;
}
