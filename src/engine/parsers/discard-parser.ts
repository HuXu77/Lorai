import { parseClause } from '../conditions';
import { parseCardFilter } from '../conditions/outcome';
import { parseStaticEffects } from './static-effect-parser';
import { knownEffects } from './triggered/event-clause';

/**
 * Texts in which a player discards. Everything that says who discards, what, whether they may
 * refuse and what depends on it is read here. A text is read whole or refused (null): the older
 * patterns match one sentence and drop the others, which is how discards went missing.
 */
type Effect = any;

export interface DiscardedCards {
    amount: number | 'any';
    /** Which cards may be discarded, as a card filter. None: any card. */
    filter?: any;
}

/** "a card", "2 cards", "any number of item cards", "an Alien character card or a location card from your hand". */
export function parseDiscardedCards(text: string): DiscardedCards | null {
    const m = text.match(/^(an?|\d+|any number of) (.+?)(?: from your hand)?$/i);
    if (!m) return null;
    const amount = /^an?$/i.test(m[1]) ? 1 : /^any/i.test(m[1]) ? 'any' : Number(m[1]);
    if (/^cards?$/.test(m[2])) return { amount };
    if (/^cards? with ◉$/.test(m[2])) return { amount, filter: { inkable: true } };
    const filters = m[2].split(/ or an? /).map(kind => /cards?$/.test(kind) ? parseCardFilter(kind) : null);
    if (filters.some(filter => !filter)) return null;
    return { amount, filter: filters.length === 1 ? filters[0] : { type: 'or', filters } };
}

const when = (condition: any, effects: Effect[]): Effect =>
    ({ type: 'conditional', condition, effect: effects.length === 1 ? effects[0] : { type: 'sequence', effects } });
const DISCARDED = { type: 'outcome', step: 'discarded' };
const NOT_DISCARDED = { ...DISCARDED, none: true };

const OPPONENTS: Record<string, string> = {
    'each opponent': 'each_opponent',
    'chosen opponent': 'chosen_opponent',
    'the challenging player': 'challenging_player',
    // "Whenever an opponent chooses this character …, they choose and discard a card."
    they: 'chosen_opponent',
};

/** One step that is a discard: "[who] [may] choose[s] and discard[s] <what>". */
function parseDiscard(step: string): Effect[] | null {
    const m = step.match(/^(?:(each opponent|chosen opponent|the challenging player|they|you|the player or players with the most cards in their hands?) )?(may )?chooses? and discards? (.+?)( for each card that was under (?:him|her|it|them))?$/i);
    const what = m && parseDiscardedCards(m[3]);
    if (!m || !what) return null;
    const who = (m[1] ?? 'you').toLowerCase();
    const amount = m[4] ? { type: 'variable', name: 'cards_under' } : what.amount;
    if (m[4] && what.amount !== 1) return null;
    if (who.startsWith('the player')) {
        return m[2] || what.filter ? null : [{ type: 'discard', amount, target: { type: 'players_with_most_cards' }, method: 'choose' }];
    }
    if (who === 'you') {
        return [{ type: 'choose_and_discard', amount, ...(what.filter && { filter: what.filter }), ...(m[2] && { optional: true }) }];
    }
    return m[2] || what.filter ? null : [{ type: 'opponent_discard_choice', amount, target: { type: OPPONENTS[who] } }];
}

/** What a discard pays for, or what else the text does. */
function parseOther(text: string): Effect[] | null {
    // "If you do, the exerted character can't ready …" (Lose the Way)
    if (/^the exerted character can't ready at the start of their next turn$/i.test(text)) {
        return [{ type: 'cant_ready', target: { type: 'same_target' }, duration: 'next_turn_start' }];
    }
    if (/^play this character for free and (?:he|she|it|they) enters? play exerted$/i.test(text)) {
        return [{ type: 'play_from_discard', free: true, enters_exerted: true }];
    }
    // Twin Fire: not the one that was chosen first.
    const another = text.match(/^(deal \d+ damage to )another (chosen character)$/i);
    const effects = knownEffects(text) ?? parseStaticEffects(another ? another[1] + another[2] : text);
    if (another) effects.forEach(e => { e.target = { ...e.target, filter: { ...e.target?.filter, notChosenBefore: true } }; });
    return effects.length > 0 ? effects : null;
}

/** Whole texts whose parts can't be read one after the other. */
const WHOLE: [RegExp, (m: RegExpMatchArray) => Effect[] | null][] = [
    // Megara - Captivating Cynic, Meeko, Containment Unit; Mamá Imelda. With too few cards, only the banish is left.
    [/^(choose and discard a card|put (\d+) cards from your discard on the bottom of your deck in any order) or (banish (?:this (?:character|item)|him|her|it))$/i, m => {
        const count = Number(m[2] ?? 1);
        const price = m[2] ? { type: 'put_on_bottom', target: { type: 'chosen_card_in_discard', filter: { mine: true }, count } }
            : { type: 'choose_and_discard', amount: 1 };
        const enough = m[2] ? parseClause(`you have ${count} or more cards in your discard`)!
            : [{ type: 'gate_zone_total', who: 'you', zone: 'hand', min: 1 }];
        const banish = { type: 'banish', target: { type: 'self' } };
        return [{
            ...when({ type: 'gate', gate: enough }, [{
                type: 'choose_one',
                options: [
                    { text: m[1], effects: [price] },
                    { text: m[3], effects: [banish] },
                ],
            }]),
            else: banish,
        }];
    }],
    // Sign the Scroll, Ursula's Trickery, Flynn Rider - Breaking and Entering
    [/^(?:each opponent|the challenging player) may choose and discard a card\. (?:For each opponent who doesn't|If they don't), (?:you )?(.+)$/i, m => {
        const reward = parseOther(m[1]);
        return reward && [
            { type: 'opponent_does', effect: { type: 'choose_and_discard', amount: 1, optional: true } },
            when(NOT_DISCARDED, reward),
        ];
    }],
    // Honey Lemon - Chemical Genius, Basil - Disguised Detective
    [/^you may pay (\d+) ⬡ to have (each|chosen) opponent choose and discard (.+)$/i, m => {
        const [effect] = parseDiscard(`${m[2]} opponent chooses and discards ${m[3]}`) ?? [];
        return effect ? [{ type: 'pay_to_resolve', cost: Number(m[1]), effect, optional: true }] : null;
    }],
    // Syndrome's Remote
    [/^you may banish this (?:item|character) to discard your hand and draw (\d+) cards$/i, m => [
        { type: 'banish', target: { type: 'self' }, optional: true },
        when({ type: 'outcome', step: 'banished' }, [{ type: 'discard_hand_draw', amount: Number(m[1]), target: { type: 'self' } }]),
    ]],
    // Geppetto - Skilled Craftsman. Choosing none is how the player declines.
    [/^you may choose and discard (any number of .+? cards) to gain 1 lore for each .+? card discarded this way$/i, m => {
        const what = parseDiscardedCards(m[1]);
        return what && [
            { type: 'choose_and_discard', ...what, asCost: true },
            when(DISCARDED, [{ type: 'gain_lore', amount: { type: 'outcome_amount', step: 'discarded' } }]),
        ];
    }],
    // Scar - Finally King
    [/^you may draw cards equal to the ¤ of chosen (\w+) character of yours\. If you do, choose and discard (\d+) cards and banish that character$/i, m => [{
        type: 'sequence',
        optional: true,
        effects: [
            { type: 'choose_target', target: { type: 'chosen_character', filter: { mine: true, subtype: m[1] } } },
            when({ type: 'outcome', step: 'chosen' }, [
                { type: 'draw', amount: { type: 'outcome_stat', step: 'chosen', stat: 'strength' } },
                { type: 'choose_and_discard', amount: Number(m[2]) },
                { type: 'banish', target: { type: 'same_target' } },
            ]),
        ],
    }]],
];

/**
 * The effects of a text without its trigger or cost, or null when it has no discard or is not fully
 * understood.
 */
export function parseDiscardText(text: string): Effect[] | null {
    // A clause in front belongs to the whole ability, and the callers lift it out.
    if (!/\bdiscards?\b/i.test(text) || /^if /i.test(text) || text.includes('•')) return null;
    const whole = text.replace(/\.$/, '');
    for (const [pattern, build] of WHOLE) {
        const m = whole.match(pattern);
        if (m) return build(m);
    }

    const effects: Effect[] = [];
    let anyDiscard = false;
    let lastWasDiscard = false;
    for (const sentence of whole.split(/\. (?:Then, )?/)) {
        for (const step of sentence.split(/, then /)) {
            const discard = parseDiscard(step);
            const price = !discard && step.match(/^you may choose and discard (.+?) to (.+)$/i);
            const ifYouDo = step.match(/^if you do, (.+)$/i);
            const clause = !ifYouDo && step.match(/^if ([^,]+), (.+)$/i);
            if (discard) {
                effects.push(...discard);
            } else if (price) {
                const what = parseDiscardedCards(price[1]);
                const reward = parseOther(price[2]);
                if (!what || !reward) return null;
                effects.push({ type: 'choose_and_discard', ...what, asCost: true, optional: true }, when(DISCARDED, reward));
            } else if (ifYouDo) {
                const reward = lastWasDiscard && parseOther(ifYouDo[1]);
                if (!reward) return null;
                effects.push(when(DISCARDED, reward));
            } else {
                const gate = clause && parseClause(clause[1]);
                const other = /\b(?:unless|instead|otherwise|discard(?:s|ed)?)\b/i.test(step) || (clause && !gate)
                    ? null : parseOther(clause ? clause[2] : step);
                if (!other) return null;
                effects.push(...(gate ? [when({ type: 'gate', gate }, other)] : other));
            }
            anyDiscard ||= !!(discard || price);
            lastWasDiscard = !!discard;
        }
    }
    return anyDiscard ? effects : null;
}
