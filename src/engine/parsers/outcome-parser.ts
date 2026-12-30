import { AbilityDefinition } from './parser-utils';
import { Card } from '../models';
import { OutcomeCondition, OutcomeStep, parseOutcomeClause } from '../conditions/outcome';

/**
 * Abilities with a clause about their own outcome: "<do something>. If <what happened>, <reward>."
 *
 * The whole ability is parsed here or not at all: a sentence this file does not fully understand
 * leaves the text to the other parsers and in the dropped-condition guard, rather than producing
 * an ability that pays out unconditionally.
 */

type Effect = any;

const outcome = (step: OutcomeStep, rest: Partial<OutcomeCondition> = {}): OutcomeCondition =>
    ({ type: 'outcome', step, ...rest });
const when = (condition: OutcomeCondition, ...effects: Effect[]): Effect =>
    ({ type: 'conditional', condition, effect: effects.length === 1 ? effects[0] : { type: 'sequence', effects } });
const strength = (amount: number, target: any): Effect =>
    ({ type: 'modify_stats', stat: 'strength', amount, target, duration: 'this_turn' });

/** The first sentence, and what "that card" means after it. */
const STEPS: { pattern: RegExp; last?: OutcomeStep; build: (m: RegExpMatchArray) => Effect[] }[] = [
    {
        pattern: /^chosen character gets \+(\d+) ¤ this turn$/i,
        build: m => [strength(Number(m[1]), { type: 'chosen_character' })],
    },
    {
        pattern: /^(you may )?remove up to (\d+) damage from chosen character( of yours)?$/i,
        build: m => [{
            type: 'heal',
            amount: Number(m[2]),
            // upTo: choosing nobody is how a player declines, with no extra yes/no prompt.
            target: { type: 'chosen_character', ...(m[1] && { upTo: true }), ...(m[3] && { filter: { mine: true } }) },
        }],
    },
    {
        pattern: /^return a character card from your discard to your hand$/i,
        last: 'returned',
        build: () => [{
            type: 'return_from_discard',
            target: { type: 'card_in_discard', filter: { cardType: 'character', mine: true } },
            destination: 'hand',
        }],
    },
    {
        pattern: /^you may draw a card, then choose and discard a card( to deal (\d+) damage to chosen character or location)?$/i,
        last: 'discarded',
        build: m => [
            { type: 'draw', amount: 1, optional: true },
            { type: 'choose_and_discard', amount: 1 },
            ...(m[1] ? [when(outcome('discarded'),
                { type: 'damage', amount: Number(m[2]), target: { type: 'chosen_character_or_location' } })] : []),
        ],
    },
    {
        pattern: /^you may banish chosen item of yours to draw a card$/i,
        last: 'banished',
        build: () => [
            { type: 'banish', target: { type: 'chosen_item', filter: { mine: true } }, optional: true },
            when(outcome('banished'), { type: 'draw', amount: 1 }),
        ],
    },
    {
        pattern: /^choose (\d+) cards from chosen opponent's discard and put them on the bottom of their deck to gain (\d+) lore$/i,
        last: 'moved',
        build: m => [
            { type: 'opponent_discard_to_deck_bottom', amount: Number(m[1]) },
            when(outcome('moved', { min: Number(m[1]) }), { type: 'gain_lore', amount: Number(m[2]) }),
        ],
    },
];

/** What a met clause adds. */
const REWARDS: { pattern: RegExp; build: (m: RegExpMatchArray, step: OutcomeStep) => Effect }[] = [
    { pattern: /^gain (\d+) lore$/i, build: m => ({ type: 'gain_lore', amount: Number(m[1]) }) },
    { pattern: /^you may draw a card$/i, build: () => ({ type: 'draw', amount: 1, optional: true }) },
    {
        pattern: /^you may play (?:him|her|it|that (?:card|character)) for free$/i,
        build: (_m, step) => ({ type: 'play_that_card', step, optional: true }),
    },
    {
        pattern: /^put the top card of your deck into your inkwell facedown and exerted$/i,
        build: () => ({ type: 'put_into_inkwell', target: { type: 'top_card_of_deck' }, exerted: true }),
    },
    {
        pattern: /^(?:he|she|they) gains? Resist \+(\d+) until the start of your next turn$/i,
        build: m => ({
            type: 'grant_keyword', keyword: 'Resist', amount: Number(m[1]),
            target: { type: 'same_target' }, duration: 'next_turn_start',
        }),
    },
    {
        pattern: /^you may also banish chosen character with (\d+) ¤ or less$/i,
        build: m => ({
            type: 'banish', target: { type: 'chosen_character', filter: { maxStrength: Number(m[1]) } }, optional: true,
        }),
    },
];

/** What a met clause changes: "… +2 ¤ instead". Only the amount, and only of the same effect. */
const REPLACEMENTS: [RegExp, string][] = [
    [/^(?:he|she|they) gets? \+(\d+) ¤ instead$/i, 'modify_stats'],
    [/^remove up to (\d+) damage instead$/i, 'heal'],
    [/^deal (\d+) damage instead$/i, 'damage'],
    [/^gain (\d+) lore instead$/i, 'gain_lore'],
];

function applyReplacement(effects: Effect[], condition: OutcomeCondition, text: string): Effect[] | null {
    for (const [pattern, type] of REPLACEMENTS) {
        const m = text.match(pattern);
        if (!m) continue;
        const instead = { type: 'conditional', condition, change: { amount: Number(m[1]) } };
        const last = effects[effects.length - 1];
        if (last.type === type) return [...effects.slice(0, -1), { ...last, instead }];
        // "discard a card TO deal 1 damage": the replaced effect has its own condition.
        if (last.type === 'conditional' && last.effect.type === type) {
            return [...effects.slice(0, -1), { ...last, effect: { ...last.effect, instead } }];
        }
    }
    return null;
}

function parseStepThenClause(body: string): Effect[] | null {
    const m = body.match(/^([^.]+)\. If ([^,.]+), ([^.]+)\.?$/);
    if (!m) return null;
    for (const { pattern, last, build } of STEPS) {
        const step = m[1].match(pattern);
        if (!step) continue;
        const condition = parseOutcomeClause(m[2], last);
        if (!condition) return null;
        const effects = build(step);
        if (/ instead$/i.test(m[3])) return applyReplacement(effects, condition, m[3]);
        for (const reward of REWARDS) {
            const r = m[3].match(reward.pattern);
            if (r) return [...effects, when(condition, reward.build(r, condition.step))];
        }
        return null;
    }
    return null;
}

/** Abilities with more than one clause, or an "Otherwise". */
const WHOLE_BODIES: { pattern: RegExp; build: (m: RegExpMatchArray) => Effect[] | null }[] = [
    {
        // Jack-Jack Parr - Incredible Potential
        pattern: /^you may put the top card of your deck into your discard\. If its card type is: • character, this character gets \+(\d+) ¤ this turn\. • action or item, this character gets \+(\d+) ◊ this turn\. • location, banish chosen character\.?$/i,
        build: m => {
            const milled = (...type: string[]) => outcome('milled', { filter: { type } });
            return [
                { type: 'mill', amount: 1, optional: true },
                when(milled('character'), strength(Number(m[1]), { type: 'self' })),
                when(milled('action', 'item'), { ...strength(Number(m[2]), { type: 'self' }), stat: 'lore' }),
                when(milled('location'), { type: 'banish', target: { type: 'chosen_character' } }),
            ];
        },
    },
    {
        // Charles Muntz - Obsessive Explorer
        pattern: /^look at the top card of your deck\. If ([^,.]+), you may reveal it and put it into your hand to gain (\d+) lore\. Otherwise, put it on either the top or the bottom of your deck\.?$/i,
        build: m => {
            const condition = parseOutcomeClause(m[1], 'revealed');
            return condition && [
                { type: 'look_at_top_card' },
                when(condition, { type: 'put_that_card', step: 'revealed', destination: 'hand', optional: true }),
                {
                    ...when(outcome('moved'), { type: 'gain_lore', amount: Number(m[2]) }),
                    else: { type: 'look_and_move_to_top_or_bottom', amount: 1, source: 'deck' },
                },
            ];
        },
    },
    {
        // Fairy Godmother - Magical Benefactor
        pattern: /^you may banish chosen opposing character\. If you do, their player may reveal the top card of their deck\. If ([^,.]+), they may play it for free\. Otherwise, they put it on the bottom of their deck\.?$/i,
        build: m => {
            const condition = parseOutcomeClause(m[1], 'revealed');
            return condition && [
                { type: 'banish', target: { type: 'chosen_opposing_character' }, optional: true },
                when(outcome('banished'), {
                    type: 'for_owner_of',
                    step: 'banished',
                    effect: {
                        type: 'sequence',
                        optional: true,
                        effects: [
                            { type: 'reveal_top_card' },
                            when(condition, { type: 'play_that_card', step: 'revealed', optional: true }),
                            when(outcome('played', { none: true }),
                                { type: 'put_that_card', step: 'revealed', destination: 'bottom' }),
                        ],
                    },
                }),
            ];
        },
    },
];

/**
 * @param parseShell the ordinary parsers. They read the trigger or the cost, so those stay in one
 *   place; only the effects come from here.
 */
export function parseOutcomeAbility(
    text: string,
    card: Card,
    abilities: AbilityDefinition[],
    parseShell: (text: string, card: Card, abilities: AbilityDefinition[]) => boolean
): boolean {
    const m = text.match(/^((?:when|whenever|at the) [^,.]+, |[^—.]+ — )(.+)$/i);
    if (!m) return false;
    const [, head, body] = m;

    let effects = parseStepThenClause(body);
    for (const { pattern, build } of WHOLE_BODIES) {
        const whole = !effects && body.match(pattern);
        if (whole) effects = build(whole);
    }
    if (!effects) return false;

    const shell: AbilityDefinition[] = [];
    if (!parseShell(`${head}draw a card.`, card, shell) || shell.length !== 1) return false;
    const ability: any = shell[0];
    // Activated abilities resolve each effect separately; a sequence keeps them in one resolution,
    // which is what the outcome belongs to.
    ability.effects = ability.type === 'activated' && effects.length > 1 ? [{ type: 'sequence', effects }] : effects;
    ability.rawText = text;
    abilities.push(ability);
    return true;
}
