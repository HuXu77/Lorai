import { AbilityDefinition, generateAbilityId } from './parser-utils';
import { GameEvent } from '../abilities/events';
import { Card } from '../models';
import { GateCondition, parseClause } from '../conditions';
import { parseChosenCards } from './chosen-cards';
import { parseInkDropAbility, parseInkDropAction } from './ink-drops';
import { parseOpponentChoice } from './opponent-choice-parser';
import { parseDiscardedCards, parseDiscardText } from './discard-parser';
import { parseTarget } from './pattern-matchers';
import { parseSteps } from './steps';
import { OutcomeCondition, OutcomeStep, parseOutcomeClause } from '../conditions/outcome';
import { ABILITY_BODIES, ACTION_BODIES as WHOLE_ACTIONS, Body, CARD_BODIES, Condition, Effect, outcome, when } from './whole-bodies';

/**
 * Abilities with a clause about their own outcome: "<do something>. If <what happened>, <reward>."
 *
 * The whole ability is parsed here or not at all: a sentence this file does not fully understand
 * leaves the text to the other parsers and in the dropped-condition guard, rather than producing
 * an ability that pays out unconditionally.
 */

const strength = (amount: number, target: any): Effect =>
    ({ type: 'modify_stats', stat: 'strength', amount, target, duration: 'this_turn' });

/** The first sentence, and what "that card" means after it. */
const STEPS: { pattern: RegExp; last?: OutcomeStep; build: (m: RegExpMatchArray) => Effect[] }[] = [
    {
        pattern: /^chosen character gets \+(\d+) ¤ this turn$/i,
        build: m => [strength(Number(m[1]), { type: 'chosen_character' })],
    },
    {
        pattern: /^chosen character gains Resist \+(\d+) until the start of your next turn$/i,
        build: m => [{
            type: 'grant_keyword', keyword: 'Resist', amount: Number(m[1]),
            target: { type: 'chosen_character' }, duration: 'next_turn_start',
        }],
    },
    {
        pattern: /^ready chosen character of yours\. They can't quest for the rest of this turn$/i,
        build: () => [
            { type: 'ready', target: { type: 'chosen_character', filter: { mine: true } } },
            { type: 'restriction', restriction: 'cant_quest', target: { type: 'same_target' }, duration: 'turn' },
        ],
    },
    {
        pattern: /^return chosen character of yours to your hand$/i,
        last: 'returned',
        build: () => [{ type: 'return_to_hand', target: { type: 'chosen_character', filter: { mine: true } } }],
    },
    {
        pattern: /^banish chosen character of yours to draw (\d+) cards$/i,
        last: 'banished',
        build: m => [
            { type: 'banish', target: { type: 'chosen_character', filter: { mine: true } } },
            when(outcome('banished'), { type: 'draw', amount: Number(m[1]) }),
        ],
    },
    {
        pattern: /^play a location with cost (\d+) or less from your discard for free$/i,
        last: 'played',
        build: m => [{
            type: 'play_from_discard', free: true,
            target: { type: 'chosen_card_in_discard', filter: { cardType: 'location', maxCost: Number(m[1]) } },
        }],
    },
    {
        pattern: /^each player draws (\d+) cards and gains (\d+) lore$/i,
        build: m => [
            { type: 'draw', amount: Number(m[1]), target: { type: 'all_players' } },
            { type: 'gain_lore', amount: Number(m[2]), target: { type: 'all_players' } },
        ],
    },
    { pattern: /^draw a card$/i, build: () => [{ type: 'draw', amount: 1 }] },
    { pattern: /^deal (\d+) damage to (chosen (?:opposing )?character)$/i, build: m => [{ type: 'damage', amount: Number(m[1]), target: parseTarget(m[2]) }] },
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
        pattern: /^you may draw (?:a card|(\d+) cards), then choose and discard a card( to deal (\d+) damage to chosen character or location)?$/i,
        last: 'discarded',
        build: m => [
            { type: 'draw', amount: Number(m[1] ?? 1), optional: true },
            { type: 'choose_and_discard', amount: 1, ...(m[2] && { asCost: true }) },
            ...(m[2] ? [when(outcome('discarded'),
                { type: 'damage', amount: Number(m[3]), target: { type: 'chosen_character_or_location' } })] : []),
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

/** Triggers the ordinary parsers only know together with one effect. */
const TRIGGERS: [RegExp, { event: GameEvent; triggerFilter?: any }][] = [
    [/^when (?:you play this location|Jafar plays this (?:character|item|location)), $/i, { event: GameEvent.CARD_PLAYED }],
    [/^whenever one of your characters is chosen for Support, $/i,
        { event: GameEvent.CHARACTER_CHOSEN_FOR_SUPPORT, triggerFilter: { mine: true } }],
];

/** What a met clause adds. */
const REWARDS: { pattern: RegExp; build: (m: RegExpMatchArray, step?: OutcomeStep) => Effect }[] = [
    { pattern: /^draw (a|\d+) cards?$/i, build: m => ({ type: 'draw', amount: m[1] === 'a' ? 1 : Number(m[1]) }) },
    {
        pattern: /^they (?:may also|can also) challenge ready characters this turn$/i,
        build: () => ({ type: 'grant_ability', ability: 'can_challenge_ready', target: { type: 'same_target' }, duration: 'turn' }),
    },
    {
        pattern: /^you may play an? ([A-Z][\w' -]*?) character for free$/,
        build: m => ({
            type: 'play_for_free', optional: true,
            target: { type: 'card_from_hand', filter: { cardType: 'character', subtype: m[1] } },
        }),
    },
    {
        pattern: /^ready them\. They can't quest for the rest of this turn$/i,
        build: () => ({
            type: 'sequence',
            effects: [
                { type: 'ready', target: { type: 'singing_characters' } },
                { type: 'restriction', restriction: 'cant_quest', target: { type: 'same_target' }, duration: 'turn' },
            ],
        }),
    },
    { pattern: /^gain (\d+) lore$/i, build: m => ({ type: 'gain_lore', amount: Number(m[1]) }) },
    { pattern: /^you may draw a card$/i, build: () => ({ type: 'draw', amount: 1, optional: true }) },
    {
        pattern: /^you may play (?:him|her|it|that (?:card|character))(?: from your discard)? for free$/i,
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
    [/^draw (\d+) cards instead$/i, 'draw'],
];

function applyReplacement(effects: Effect[], condition: Condition, text: string): Effect[] | null {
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
    const m = body.match(/^([^.]+(?:\. They can't [^.]+)?)\. (?:If|Then, if) ([^,.]+), ([^.]+(?:\. They can't [^.]+)?)\.?$/);
    if (!m) return null;
    for (const { pattern, last, build } of STEPS) {
        const step = m[1].match(pattern);
        if (!step) continue;
        const gate = parseClause(m[2]);
        const condition: Condition | null = parseOutcomeClause(m[2], last) ?? (gate && { type: 'gate', gate });
        if (!condition) return null;
        const effects = build(step);
        if (/ instead$/i.test(m[3])) return applyReplacement(effects, condition, m[3]);
        for (const reward of REWARDS) {
            const r = m[3].match(reward.pattern);
            if (r) return [...effects, when(condition, reward.build(r, condition.type === 'outcome' ? condition.step : undefined))];
        }
        return null;
    }
    return null;
}

/** Abilities with more than one clause, or an "Otherwise". */
const WHOLE_BODIES: Body[] = [
    ...ABILITY_BODIES,
    ...CARD_BODIES,
    {
        // Doc - Bold Knight
        pattern: /^you may discard your hand to draw (\d+) cards\.?$/i,
        build: m => [{
            type: 'pay_to_resolve', cost: { type: 'discard_hand' }, optional: true,
            effect: { type: 'draw', amount: Number(m[1]) },
        }],
    },
    {
        // Monstro - Infamous Whale
        pattern: /^ready this character\. (?:he|she|it|they) can['’]t quest for the rest of this turn\.?$/i,
        build: () => [
            { type: 'ready', target: { type: 'self' } },
            { type: 'restriction', restriction: 'cant_quest', target: { type: 'self' }, duration: 'turn' },
        ],
    },
    {
        // Goldie O'Gilt - Cunning Prospector
        pattern: /^you may put a (character|item|location) card from chosen player['’]s discard on the bottom of their deck to gain (\d+) lore\.?$/i,
        build: m => [
            { type: 'discard_to_deck_bottom', filter: { cardType: m[1].toLowerCase() } },
            when(outcome('moved'), { type: 'gain_lore', amount: Number(m[2]) }),
        ],
    },
    {
        // "[You may] reveal the top card of your deck. If it's X, [you may] play it for free / put it
        // into your hand. Otherwise, put it on the top or bottom of your deck." Mulan - Reflecting,
        // Mufasa, Oswald, Simba, Chief Bogo, Pongo, Sisu and the Sensor Cores.
        pattern: /^(you may )?reveal the top card of your deck\. If ([^,.]+), (you may )?(?:(play)|put) (?:it|that \w+) (?:for free|into your hand)( and (?:it|they) enters? play exerted)?( and repeat this effect)?\. Otherwise, put it on (?:the (top|bottom)|either the top or the bottom) of your deck\.?$/i,
        build: m => {
            const [, mayReveal, clause, mayAct, play, exerted, repeat, place] = m;
            const condition = parseOutcomeClause(clause, 'revealed');
            if (!condition) return null;
            const act = {
                ...(play
                    ? { type: 'play_that_card', step: 'revealed', ...(exerted && { exerted: true }) }
                    : { type: 'put_that_card', step: 'revealed', destination: 'hand' }),
                ...(mayAct && { optional: true }),
            };
            // The card was only revealed, so it is on the top of the deck already.
            const otherwise = place === 'top' ? null
                : place === 'bottom' ? { type: 'put_that_card', step: 'revealed', destination: 'bottom' }
                    : { type: 'look_and_move_to_top_or_bottom', amount: 1, source: 'deck' };
            const reveal = { type: 'reveal_top_card', ...(mayReveal && { optional: true }) };
            // Declining to play or take the card counts as "Otherwise", as for Fairy Godmother.
            const steps = mayAct && otherwise
                ? [reveal, when(condition, act), when(outcome(play ? 'played' : 'moved', { none: true }), otherwise)]
                : [reveal, { ...when(condition, act), ...(otherwise && { else: otherwise }) }];
            return repeat ? [{ type: 'repeat_while', condition, effect: { type: 'sequence', effects: steps } }] : steps;
        },
    },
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

/** Whole texts of actions, which have no trigger or cost in front. */
const ACTION_BODIES: Body[] = [
    ...WHOLE_ACTIONS,
    ...CARD_BODIES,
    {
        // Air Drop: how much is decided before any damage is dealt
        pattern: /^deal (\d+) damage to (chosen (?:opposing )?character)\. If that character has damage, deal (\d+) damage instead\.?$/i,
        build: m => {
            const damage = (amount: string) => ({ type: 'damage', amount: Number(amount), target: { type: 'same_target' } });
            return [
                { type: 'choose', target: parseTarget(m[2]) },
                { ...when(outcome('chosen', { filter: { damaged: true } }), damage(m[3])), else: damage(m[1]) },
            ];
        },
    },
    {
        // Flippant Taunt
        pattern: /^until the start of your next turn, (chosen opposing character) gains Reckless and, if you have 2 or more opponents, can't challenge your characters or locations\.?$/i,
        build: m => [
            { type: 'grant_keyword', keyword: 'Reckless', target: parseTarget(m[1]), duration: 'until_next_turn_start' },
            when({ type: 'gate', gate: parseClause('you have 2 or more opponents')! },
                { type: 'restriction', restriction: 'cant_challenge_yours', target: { type: 'same_target' }, duration: 'until_next_turn_start' }),
        ],
    },
    {
        // You Broke My Smolder
        pattern: /^discard your hand\. Draw (\d+) cards\.?$/i,
        build: m => [{ type: 'discard_hand_draw', amount: Number(m[1]), target: { type: 'self' } }],
    },
    {
        // Beyond the Horizon
        pattern: /^choose any number of players\. They discard their hands and draw (\d+) cards each\.?$/i,
        build: m => [{ type: 'discard_hand_draw', amount: Number(m[1]), target: { type: 'chosen_player', count: 'any' } }],
    },
    {
        // Desperate Plan
        pattern: /^if ([^,.]+), draw until you have (\d+) cards in your hand\. Otherwise, choose and discard any number of cards, then draw that many cards\.?$/i,
        build: m => {
            const gate = parseClause(m[1]);
            return gate && [{
                ...when({ type: 'gate', gate }, { type: 'draw_until', threshold: Number(m[2]) }),
                else: {
                    type: 'sequence',
                    effects: [
                        { type: 'choose_and_discard', amount: 'any' },
                        { type: 'draw', amount: { type: 'outcome_amount', step: 'discarded' } },
                    ],
                },
            }];
        },
    },
    {
        // Prophetic Vision. Declining to play the action counts as "Otherwise", as for Fairy Godmother.
        pattern: /^shuffle your deck, then reveal the top card\. If ([^,.]+), you may play it for free\. Otherwise, put it on the bottom of your deck, then each opponent loses (\d+) lore and you gain (\d+) lore\.?$/i,
        build: m => {
            const condition = parseOutcomeClause(m[1], 'revealed');
            return condition && [
                { type: 'shuffle_own_deck' },
                { type: 'reveal_top_card' },
                when(condition, { type: 'play_that_card', step: 'revealed', optional: true }),
                when(outcome('played', { none: true }),
                    { type: 'put_that_card', step: 'revealed', destination: 'bottom' },
                    { type: 'lore_loss', amount: Number(m[2]), target: { type: 'each_opponent' } },
                    { type: 'gain_lore', amount: Number(m[3]) }),
            ];
        },
    },
];

/** The same kind of text on an action card. */
export function parseOutcomeAction(text: string, card: Card, abilities: AbilityDefinition[]): boolean {
    text = text.replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim(); // some card data has a literal "\n"
    let effects = parseStepThenClause(text);
    for (const { pattern, build } of ACTION_BODIES) {
        const whole = !effects && text.match(pattern);
        if (whole) effects = build(whole);
    }
    effects ??= parseInkDropAction(text) ?? parseOpponentChoice(text) ?? parseDiscardText(text) ?? parseChosenCards(text) ?? parseSteps(text);
    if (!effects) return false;
    abilities.push({
        id: generateAbilityId(), cardId: card.id?.toString(), type: 'activated', costs: [], effects, rawText: text,
    } as any);
    return true;
}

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
    const mayExert = text.match(/^this character may enter play exerted(?: to (.+?))?\.?$/i);
    if (mayExert) {
        const effects = mayExert[1] ? parseSteps(`Exert this character. ${mayExert[1][0].toUpperCase()}${mayExert[1].slice(1)}`)?.slice(1) : [];
        if (!effects) return false;
        abilities.push({
            id: generateAbilityId(), cardId: card.id?.toString(), type: 'triggered', event: GameEvent.CARD_ENTERS_PLAY,
            // The rest follows only if they say yes
            effects: [{ type: 'exert_self', optional: true }, ...effects], rawText: text,
        } as any);
        return true;
    }
    // "Whenever he challenges a Pirate character, this character takes no damage from the challenge."
    const unhurt = text.match(/^whenever (?:this character|s?he|they) challenges?(?: (an? [^,]+))?,(?: if ([^,]+),)? (?:this character|s?he|they) takes? no damage from the challenge\.?$/i);
    const clauses = unhurt && [`challenging ${unhurt[1] ?? 'a character'}`, unhurt[2]?.replace(/^s?he['’]s /i, 'this character is ')].filter(Boolean).map(clause => parseClause(clause));
    if (clauses?.every(Boolean)) {
        abilities.push({
            id: generateAbilityId(), cardId: card.id?.toString(), type: 'static', gate: clauses.flat(),
            effects: [{ type: 'restriction', restriction: 'no_damage_from_challenges', target: { type: 'self' } }], rawText: text,
        } as any);
        return true;
    }
    const m = text.match(
        /^((?:(?:(?:Once |Twice )?during your|During an opponent['’]s) turn, )?(?:when|whenever|at the) [^,.]+, |Once (?:per|during your) turn, you may (?:pay \d+ ⬡ to )?|[^—.]+ — )(.+)$/i);
    if (!m) return false;
    const [, head, body] = m;
    // The shell would lose whose exertion this is (The Glass Slipper): its own parser knows the cost.
    if (/⟳ one of your /.test(head)) return false;

    let effects = parseStepThenClause(body);
    let started: Body['trigger'];
    for (const { pattern, build, trigger } of WHOLE_BODIES) {
        const whole = !effects && body.match(pattern);
        if (whole) [effects, started] = [build(whole), trigger];
    }
    effects ??= parseInkDropAbility(body) ?? parseOpponentChoice(body);
    // "You may choose and discard a [Princess] card to <effect>": the ordinary parsers read the effect.
    const toEffect = !effects && body.match(/^you may choose and discard (an? (?:[^.]+? )?card) to ([^.]+\.)$/i);
    const price = toEffect && parseDiscardedCards(toEffect[1]);
    if (toEffect && price) {
        const paidFor: AbilityDefinition[] = [];
        if (!parseShell(`${head}${toEffect[2]}`, card, paidFor) || paidFor.length !== 1 || !paidFor[0].effects?.length) return false;
        // The parsers leave this duration on the ability (Calhoun - Battle-Tested), where nothing reads it.
        const lasting = /until the start of your next turn\.$/i.test(body) ? 'until_next_turn_start' : undefined;
        effects = [
            { type: 'choose_and_discard', ...price, asCost: true, optional: true },
            when(outcome('discarded'), ...paidFor[0].effects.map((e: any) => ({ ...e, duration: e.duration ?? lasting }))),
        ];
    }
    // Not for an ability with a cost: the ordinary parsers read those, and pay the cost.
    if (!effects && !/ — $/.test(head)) effects = parseDiscardText(body);
    // What "them" is in "Whenever this character quests, you may banish them"
    const subject = /challenge|banishes/i.test(head) ? null
        : { type: /\bthis |\b(?:he|she|they)\b|^At the|^Once|—/i.test(head) ? 'self' : 'trigger_card' };
    effects ??= parseChosenCards(body) ?? parseSteps(body, subject);
    // "When you play this character and whenever she's challenged, …" is one ability for each trigger.
    const both = head.match(/^(When(?:ever)? .+) and (whenever .+), $/);
    const aboutPlays = /^whenever you play /.test(both?.[2] ?? ''); // Elsa - Ice Artisan
    if (!effects && !aboutPlays) return false;
    if (both) {
        const heads = [both[1], both[2].replace(/^w/, 'W').replace(/ (?:he|she|it)['’]s /, ' this character is ')];
        const parts: AbilityDefinition[] = [];
        if (!heads.every(one => [parseOutcomeAbility, parseShell].some(parse => parse(`${one}, ${body}`, card, parts, parseShell)))) return false;
        // The event bus takes "when you play this character" in the text to mean only that play
        abilities.push(...parts.map(part => ({ ...part, rawText: aboutPlays ? part.rawText : text })));
        return true;
    }

    // Every activated ability can be used once per turn, so "Once per turn, you may pay 2 ⬡ to" is a cost.
    const shellHead = head.replace(/^Once .+ you may pay (\d+ ⬡) to $/i, '$1 — ');
    const costless = /^Once .+ you may $/i.test(head);
    const shell: AbilityDefinition[] = [];
    const trigger = TRIGGERS.find(([pattern]) => pattern.test(head))?.[1];
    if (costless) shell.push({ id: generateAbilityId(), cardId: card.id?.toString(), type: 'activated', costs: [] } as any);
    else if (trigger) shell.push({ id: generateAbilityId(), cardId: card.id?.toString(), type: 'triggered', ...trigger } as any);
    else if (!parseShell(`${shellHead}draw a card.`, card, shell) || shell.length !== 1) return false;
    const ability: any = shell[0];
    // Activated abilities resolve each effect separately; a sequence keeps them in one resolution,
    // which is what the outcome belongs to.
    ability.effects = ability.type === 'activated' && effects!.length > 1 ? [{ type: 'sequence', effects }] : effects;
    Object.assign(ability, typeof started === 'function' ? started(ability) : started);
    ability.rawText = text;
    abilities.push(ability);
    return true;
}
