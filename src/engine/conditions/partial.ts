import { GateCondition } from './types';
import { parseClause } from './index';

/**
 * Clauses that govern only PART of an ability.
 *
 * The text is split into two complete abilities, so each half is read by the ordinary parsers, and
 * their effects are joined under a `conditional` effect the executor resolves:
 *
 *   "X. If C, Y instead."     → C ? Y : X
 *   "If C, X. Otherwise, Y."  → C ? X : Y
 *   "X. [Then,] if C, Y."     → X, then C ? Y : nothing
 *   "X. [Then,] Y unless C."  → X, then C ? nothing : Y
 */
export interface PartialGate {
    conditions: GateCondition[];
    /** Ability text of what happens when the clause holds. */
    whenMet: string;
    /** Ability text of what happens when it does not; for `also`, of what always happens. */
    otherwise: string;
    /** "Otherwise, put it on the top of your deck": the same cards as `whenMet`, going elsewhere. */
    redirect?: string;
    /** `whenMet` is added to `otherwise` rather than replacing it. */
    also?: boolean;
    /** The two halves are "choose both" and "choose one" of the same modes. */
    modal?: boolean;
}

/** What starts the ability: "⟳, 1 ⬡ — " or "Whenever this character quests, ". */
const LEAD = /^(?:[^.•]*? ?[—–] ?|(?:(?:During|Once) [^,.]+, )?(?:When|Whenever|At the) [^,.]+, )?/i;

/** "you may deal 1 damage to chosen character. If C, deal 2 damage instead": add "you may" and whom it hits. The same for what happens to cards looked at. */
function completeTarget(branch: string, other: string): string {
    const looked = /^look at the top \d+ cards of your deck$/i; // Intense Research
    if (looked.test(branch)) return other.replace(/^look at the top \d+ cards of your deck/i, branch);
    const amount = /^(deal|remove up to) \d+ damage$/i.exec(branch);
    const target = amount && other.match(new RegExp(`^(you may )?${amount[1]} \\d+ damage( (?:to|from) .+)$`, 'i'));
    return target ? (target[1] ?? '') + branch + target[2] : branch;
}

/** "any in play with 10 ¤ or more" after "any characters in play with 5 ¤ or more". */
function completeClause(clause: string, before: string): string {
    const noun = before.match(/\bany (\w+) in play\b/i)?.[1];
    return noun ? clause.replace(/\bany in play\b/i, `any ${noun} in play`) : clause;
}

export function extractPartialGate(text: string): PartialGate | null {
    const lead = text.match(LEAD)![0];
    const body = text.slice(lead.length).replace(/\.$/, '');

    const modal = body.match(/^choose one of the following\. If ([^,.]+), choose both instead: ?(•.+)$/i);
    if (modal) {
        const conditions = parseClause(modal[1]);
        const modes = `${lead}choose one: ${modal[2]}.`;
        return conditions && { conditions, whenMet: modes, otherwise: modes, modal: true };
    }
    if (body.includes('•')) return null;

    const either = body.match(/^if ([^,.]+), ([^.]+)\. Otherwise, ([^.]+)$/i);
    if (either) {
        const [, clause, met, unmet] = either;
        const conditions = parseClause(clause);
        if (!conditions) return null;
        if (/^put it on the top of your deck$/i.test(unmet) && /^return an? [^,]+ from your discard to your hand$/i.test(met)) {
            return { conditions, whenMet: lead + met, otherwise: lead + met, redirect: 'top_of_deck' };
        }
        // Any other "it" would be parsed without knowing what it refers to.
        return /\b(?:it|them)\b/i.test(unmet) ? null : { conditions, whenMet: lead + met, otherwise: lead + unmet };
    }

    // "Draw a card. Then, choose and discard a card unless you have a character named X in play."
    const unless = body.match(/^([^.]+)\. (?:Then, )?([^.]+) unless ([^,.]+)$/i);
    if (unless) {
        const conditions = parseClause(`unless ${unless[3]}`);
        return conditions && { conditions, whenMet: lead + unless[2], otherwise: lead + unless[1], also: true };
    }

    const later = body.match(/^(.+)\. (?:Then, )?if ([^,.]+), ([^.]+)$/i);
    if (!later) return null;
    const [, first, clause, second] = later;
    const conditions = parseClause(completeClause(clause, first));
    if (!conditions) return null;

    if (!/\b(?:instead|otherwise)\b/i.test(second)) {
        return { conditions, whenMet: lead + second, otherwise: lead + first, also: true };
    }
    // "You may … instead" offers a choice between the two, and after several sentences it is unclear
    // which one is replaced. Neither is guessed at.
    const replacement = second.match(/^(?!you may )(.+) instead$/i);
    if (!replacement || first.includes('.')) return null;
    const whenMet = completeTarget(replacement[1], first.replace(/^if [^,]+, /i, ''));
    return { conditions, whenMet: lead + whenMet, otherwise: lead + first };
}
