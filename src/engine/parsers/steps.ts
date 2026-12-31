import { parseClause } from '../conditions';
import { GameEvent } from '../abilities/events';
import { parseCharacterChanges } from './character-changes';
import { parseDiscardedCards } from './discard-parser';
import { parseForEach, splitForEach } from './for-each-parser';
import { describeDiscount, describeExactly } from './pattern-matchers';
import type { OutcomeStep } from '../conditions/outcome';
import { outcome, parseCardBody, type Effect, when } from './whole-bodies';

/**
 * A text of several steps: "Banish chosen character. Draw a card.", "You may banish this item to draw a
 * card.", "You may deal 1 damage to another chosen character of yours. If you do, ready that character."
 *
 * The ordinary parsers find one of the steps and drop the others. Here every step is understood or
 * the text is refused (null). A single step is left to them.
 */

/** What has been said so far, which is what "them" and "if you do" are about. */
interface Told {
    /** What "them" stands for before anything was chosen, if that is clear. */
    subject: any | null;
    /** The last target that was named, and what "them" is after it. */
    target?: any;
    them?: any;
    started?: boolean;
    /** How to ask whether the step before happened. */
    happened?: any;
}

type Step = { effects: Effect[] } & Pick<Told, 'target' | 'them' | 'happened'>;

const SAME = { type: 'same_target' };

const PRONOUN = /^(?:them|him|her|it|they|he|she|that (?:character|card|item|location)|those characters)$/i;
const THIS = /^this (?:character|item|location|card)$/i;

const withFilter = (type: string, filter: any) => ({ type, ...(Object.keys(filter).length > 0 && { filter }) });

/** "Another chosen character of yours", "one of your items", "up to 2 chosen characters", "all opposing characters". */
function parseTarget(text: string, may: boolean, told: Told): any | null {
    if (THIS.test(text)) return { type: 'self' };
    if (PRONOUN.test(text)) {
        // "… quests while here, you may banish this location to give them Evasive": not the location
        const itself = /^them$/i.test(text) && told.target?.type === 'self' && told.subject?.type === 'trigger_card';
        if (told.target && !itself) return told.them ?? SAME;
        // "Whenever this character challenges another character, ready her": not the other one
        if (!told.subject) return /^(?:him|her|he|she)$/i.test(text) ? { type: 'self' } : null;
        return /^th(?:at|ose) /i.test(text) && told.subject.type === 'self' ? null : told.subject;
    }

    const group = text.match(/^(?:all|each(?: of)?) (?=opposing |your |other )(.+?)( here)?$/i) ?? text.match(/^(your .+)$/i);
    if (group) {
        const { cardType, ...filter } = describeExactly(group[1]) ?? {};
        if (group[2]) filter.at_location = 'same';
        const { opposing, ...rest } = filter;
        return cardType !== 'character' ? null : opposing ? withFilter('all_opposing_characters', rest) : withFilter('all_characters', filter);
    }

    const m = text.match(/^(?:up to (\d+) |(\d+) )?(another )?(?:chosen (.+?)|one of (your .+?))( of yours)?( at a location)?( with .+)?$/i);
    if (!m) return null;
    const [, upTo, count, another, chosen, own, mine, atLocation, quality] = m;
    const described = describeExactly((chosen ?? own) + (quality ?? ''));
    if (!described || described.type) return null;
    const { cardType, ...filter } = described;
    const kinds = [cardType].flat();
    if (kinds.some(kind => !['character', 'item', 'location'].includes(kind))) return null;
    if (another) filter.excludeSelf = true;
    if (another && told.target?.type?.startsWith('chosen')) filter.notChosenBefore = true;
    if (mine) filter.mine = true;
    if (atLocation) filter.at_location = true;
    const { opposing, ...rest } = filter;
    return {
        ...(kinds.length > 1 ? withFilter('chosen_permanent', { ...filter, cardType })
            : opposing ? withFilter(`chosen_opposing_${cardType}`, rest) : withFilter(`chosen_${cardType}`, filter)),
        ...((upTo || count) && { count: Number(upTo ?? count) }),
        ...((may || upTo) && { upTo: true }), // choosing nothing declines
    };
}

const TARGETED: [RegExp, (target: any, m: RegExpMatchArray) => Effect, OutcomeStep?][] = [
    [/^banish (.+)$/i, target => ({ type: 'banish', target }), 'banished'],
    [/^return (.+) to (?:your|their|its|his|her)(?: player's)? hand$/i, target => ({ type: 'return_to_hand', target }), 'returned'],
    [/^ready (.+)$/i, target => ({ type: 'ready', target })],
    [/^exert (.+)$/i, target => ({ type: 'exert', target })],
    [/^deal (\d+) damage to (.+)$/i, (target, m) => ({ type: 'damage', amount: Number(m[1]), target })],
    [/^put (\d+) damage counters? on (.+)$/i, (target, m) => ({ type: 'put_damage_counter', amount: Number(m[1]), target })],
    [/^remove up to (\d+) damage from (.+)$/i, (target, m) => ({ type: 'heal', amount: Number(m[1]), target })],
    [/^shuffle (.+?)(?: card)? into their player's deck$/i, target => ({ type: 'shuffle_into_deck', target })],
    [/^put (.+) on the bottom of (?:their|its) player's deck$/i, target => ({ type: 'put_on_bottom', target })],
    [/^(?<target>.+) can't quest( or challenge)? for the rest of this turn$/i, (target, m) =>
        ({ type: 'restriction', restriction: m[2] ? 'cant_challenge_or_quest' : 'cant_quest', target, duration: 'turn' })],
    [/^(?<target>.+) can't (quest|challenge) until the start of your next turn$/i, (target, m) =>
        ({ type: 'restriction', restriction: `cant_${m[2].toLowerCase()}`, target, duration: 'until_next_turn_start' })],
    [/^(?<target>.+) can't (quest|challenge) during their next turn$/i, (target, m) =>
        ({ type: 'restriction', restriction: `cant_${m[2].toLowerCase()}`, target, duration: 'next_turn' })],
    [/^(?<target>.+) can't ready at the start of their next turn$/i, target => ({ type: 'cant_ready', target, duration: 'next_turn_start' })],
];

const amountOf = (words: string) => /^an?$/i.test(words) ? 1 : Number(words);

/** Steps about a player or a zone, not about a card in play. */
const PLAIN: [RegExp, (m: RegExpMatchArray) => Effect | null][] = [
    [/^draw (an?|\d+) cards?$/i, m => ({ type: 'draw', amount: amountOf(m[1]) })],
    [/^(?:you )?gain (\d+) lore$/i, m => ({ type: 'gain_lore', amount: Number(m[1]) })],
    [/^each opponent (loses|gains) (\d+) lore$/i, m =>
        ({ type: m[1] === 'loses' ? 'lore_loss' : 'gain_lore', amount: Number(m[2]), target: { type: 'all_opponents' } })],
    [/^(?:its player|that player|their player) (?:draws? (an?|\d+) cards?|gains (\d+) lore)$/i, m => ({
        type: 'for_owner_of', step: 'chosen',
        effect: m[1] ? { type: 'draw', amount: amountOf(m[1]) } : { type: 'gain_lore', amount: Number(m[2]) },
    })],
    [/^its player puts the top card of their deck into their inkwell facedown and exerted$/i, () => // Clarabelle
        ({ type: 'for_owner_of', step: 'chosen', effect: { type: 'put_into_inkwell', target: { type: 'top_card_of_deck' }, exerted: true } })],
    [/^put (?:the top card of your deck|(this card)) into your inkwell facedown( and exerted)?$/i, m =>
        ({ type: 'put_into_inkwell', target: { type: m[1] ? 'self' : 'top_card_of_deck' }, exerted: !!m[2] })],
    [/^this turn, you may ink an additional card$/i, () => ({ type: 'additional_ink' })],
    [/^exert all cards in your inkwell$/i, () => ({ type: 'exert_inkwell', target: { type: 'all_inkwell_cards' } })],
    [/^put (an?|\d+) cards? from your hand on the (top|bottom) of your deck$/i, m =>
        ({ type: 'put_from_hand_to_deck', amount: amountOf(m[1]), destination: m[2] })],
    [/^you pay (\d+) ⬡ less for (the next .+ you (?:play|shift) this turn)$/i, m =>
        ({ type: 'cost_reduction', amount: Number(m[1]), ...describeDiscount(m[2]) })],
    [/^(?:choose one of your characters|choose (an? opposing|a) character)$/i, m =>
        ({ type: 'choose', target: { type: /opposing/.test(m[1] ?? '') ? 'chosen_opposing_character' : 'chosen_character', ...(!m[1] && { filter: { mine: true } }) } })],
];

/** "At the end of your turn, banish them": theirs from now on, but only for this turn. */
const banishAtEndOfTurn = (target: any): Effect => ({
    type: 'grant_triggered_ability', target, duration: 'turn',
    ability: {
        event: GameEvent.TURN_END, effects: [{ type: 'banish', target: { type: 'self' } }],
        rawText: 'At the end of the turn, banish this character.',
    },
});

/** "Put 3 item cards from your discard on the bottom of your deck in any order." */
function putFromDiscard(sentence: string, may: boolean): Step | null {
    const m = sentence.match(/^put (up to )?(an?|\d+) (.+?) from your discard on the (top|bottom) of your deck(?: in any order)?$/i);
    const filter = m && describeExactly(m[3].replace(/cards\b/, 'card'));
    if (!m || !filter) return null;
    const count = amountOf(m[2]);
    return {
        effects: [{
            type: `put_on_${m[4].toLowerCase()}`,
            target: { type: 'chosen_card_in_discard', filter: { ...filter, mine: true }, count, ...((m[1] || (may && count === 1)) && { upTo: true }) },
        }],
        happened: outcome('chosen', { min: m[1] ? 1 : count }),
    };
}

/** "give chosen character +2 ¤ this turn" is "chosen character gets +2 ¤ this turn". */
const asChange = (sentence: string) => sentence.replace(
    /^give ((?:another )?chosen .*?character(?: of yours)?|them|him|her|(?:this|that) character) (?=(\+|-)?)/i,
    (_all, who, plus) => `${who} ${plus ? 'gets' : 'gains'} `);

function parseChange(sentence: string, may: boolean, told: Told): Step | null {
    const worded = asChange(sentence);
    const m = worded.match(/^(.+?) (?:gets?|gains?|loses?) /i);
    const target = m && parseTarget(m[1], may, told);
    if (!m || !target) return null;
    // Whoever it is, the changes are read as "they …": that parser knows fewer targets.
    // A character that was just played keeps what it gains: they are banished at the end of the turn
    const played = target.type === 'outcome' && !/ this turn$/.test(worded) ? ' this turn' : '';
    const effects = parseCharacterChanges(`They ${worded.slice(m[1].length + 1)}${played}`);
    if (!effects || effects.some(effect => !effect.duration)) return null;
    return { effects: effects.map((effect, i) => ({ ...effect, target: i === 0 ? target : SAME })), ...about(target) };
}

/** What a step on this target leaves for the next one. Only a choice can be asked about later. */
const about = (target: any, done?: OutcomeStep) => ({
    target: target === SAME || target.type === 'outcome' ? undefined : target,
    happened: done || target.type.startsWith('chosen') ? outcome(done ?? 'chosen') : undefined,
});

/** One step, without "you may". */
function parseStep(sentence: string, may: boolean, told: Told): Step | null {
    for (const [pattern, build] of PLAIN) {
        const m = sentence.match(pattern);
        const effect = m && build(m);
        if (effect) return { effects: [effect], ...(effect.type === 'choose' && about(effect.target)) };
    }
    for (const [pattern, build, done] of TARGETED) {
        const m = sentence.match(pattern);
        const words = m && (m.groups?.target ?? m[m.length - 1]);
        const target = words && parseTarget(words, may, told);
        if (target) return { effects: [build(target, m!)], ...about(target, done) };
    }
    const played = sentence.match(/^play (an? .+?) for free$/i);
    const playable = played && !/ from | same /.test(played[1]) && describeExactly(played[1]);
    if (playable) {
        return {
            effects: [{ type: 'play_for_free', target: { type: 'card_from_hand', filter: playable } }],
            target: playable, them: { type: 'outcome', step: 'played' }, happened: outcome('played'),
        };
    }
    const ending = sentence.match(/^at the end of (?:your|the) turn, banish (.+)$/i);
    const doomed = ending && parseTarget(ending[1], false, told);
    if (doomed) return { effects: [banishAtEndOfTurn(doomed)] };
    const counted = parseForEach(`${may ? 'you may ' : ''}${sentence}`);
    if (counted) return { effects: counted };
    const each = splitForEach(sentence);
    const discount = each && parseStep(each.sentence, may, told)?.effects;
    if (discount?.length === 1 && discount[0].type === 'cost_reduction') {
        return { effects: [{ ...discount[0], amount: each!.per(discount[0].amount) }] };
    }
    const discarded = sentence.match(/^(?:choose and )?discard (.+)$/i);
    const what = discarded && parseDiscardedCards(discarded[1]);
    if (what) return { effects: [{ type: 'choose_and_discard', ...what }], happened: outcome('discarded') };
    const body = parseCardBody(`${may ? 'you may ' : ''}${sentence}`);
    return putFromDiscard(sentence, may) ?? parseChange(sentence, may, told) ?? (body && whole(body));
}

/** "You may return a card from your discard. If you do, …": what a text read elsewhere leaves for the next step. */
function whole(effects: Effect[]): Step {
    const [{ type, target }] = effects;
    const done: OutcomeStep | undefined = target?.type?.startsWith('chosen_card') ? 'chosen'
        : ({ mill: 'milled', discard_to_deck_bottom: 'moved' } as const)[type as 'mill'];
    return { effects, ...(done && { happened: outcome(done) }) };
}

const after = (told: Told, step: Step): Told =>
    ({ ...told, ...(step.target && { target: step.target, them: step.them }), happened: step.happened });

/** "Gain 3 lore and draw 3 cards". */
function parseJoined(sentence: string, may: boolean, told: Told): Step | null {
    const whole = parseStep(sentence, may, told);
    if (whole) return whole;
    for (const { index } of sentence.matchAll(/,? and |, then /g)) {
        const first = parseStep(sentence.slice(0, index), may, told);
        const rest = first && parseJoined(sentence.slice(index).replace(/^(?:,? and |, then )/, ''), false, after(told, first));
        if (first && rest) return { effects: [...first.effects, ...rest.effects], target: rest.target ?? first.target, them: rest.target ? rest.them : first.them, happened: first.happened };
    }
    return null;
}

const asOne = (effects: Effect[], optional = false): Effect =>
    effects.length === 1 && !optional ? effects[0] : { type: 'sequence', effects, ...(optional && { optional: true }) };

/** Is it declined by choosing nothing? Otherwise "you may" is a question. */
const declinedByChoice = (step: Step) => !!step.effects[0].target?.upTo || step.effects[0].optional;

function parseSentence(sentence: string, told: Told): (Step & { several: boolean }) | null {
    const text = sentence.replace(/^then,? /i, '');
    const clause = text.match(/^if ([^,.]+), (.+)$/i);
    if (clause) {
        if (!told.started) return null; // it governs the whole text, so it is the ability's gate
        const gate = parseClause(clause[1]);
        const then = gate && parseSentence(clause[2], told);
        return then && { ...then, effects: [when({ type: 'gate', gate }, ...then.effects)] };
    }
    const may = /^you may /i.test(text);
    const rest = text.replace(/^you may /i, '').replace(/^./, first => first.toLowerCase());

    // "<Price> to <reward>": the reward only if the price was paid
    for (const { index } of rest.matchAll(/ to (?=\w)/g)) {
        const price = parseJoined(rest.slice(0, index), may, told);
        // Only a question can say whether something without a choice was done
        if (!price?.happened && !may) continue;
        if (!price) continue;
        if (price.effects[0].type === 'exert') { // an exerted one can't pay
            if (!price.target.type.startsWith('chosen')) return null;
            price.effects[0].target = { ...price.target, filter: { ...price.target.filter, ready: true } };
        }
        const reward = parseJoined(rest.slice(index + 4), false, after(told, price));
        if (!reward) continue;
        const both = [...price.effects, ...(price.happened ? [when(price.happened, ...reward.effects)] : reward.effects)];
        const ask = may && !declinedByChoice(price);
        const last = reward.target ? reward : price;
        return { effects: ask ? [asOne(both, true)] : both, target: last.target, them: last.them, happened: price.happened, several: true };
    }

    const step = parseJoined(rest, may, told);
    if (!step) return null;
    const several = step.effects.length > 1;
    if (!may || declinedByChoice(step)) return { ...step, several };
    const [only] = step.effects;
    return { ...step, effects: several ? [asOne(step.effects, true)] : [{ ...only, optional: true }], several };
}

/** "Look at the top 2 cards of your deck. Put one into your hand and …" is one step in several sentences. */
function parseLongBody(sentences: string[]): { step: Step & { several: boolean }; length: number } | null {
    for (let length = sentences.length; length > 1; length--) {
        const effects = parseCardBody(`${sentences.slice(0, length).join('. ')}.`);
        if (effects) return { step: { ...whole(effects), several: false }, length };
    }
    return null;
}

/** @param subject what "them" means before anything was chosen: this card, the one that set off the trigger, or unclear. */
export function parseSteps(text: string, subject: any | null = { type: 'self' }): Effect[] | null {
    const told: Told = { subject };
    const effects: Effect[] = [];
    let several = false;
    const sentences = text.trim().replace(/’/g, "'").replace(/\.$/, '').split('. ');
    for (let at = 0; at < sentences.length;) {
        const ifYouDo = sentences[at].match(/^if you do, (.+)$/i);
        const long = parseLongBody(sentences.slice(at));
        const parsed = long?.step ?? parseSentence(ifYouDo ? ifYouDo[1] : sentences[at], told);
        if (!parsed) return null;
        at += long?.length ?? 1;
        told.started = true;
        if (!ifYouDo) effects.push(...parsed.effects);
        else if (told.happened) effects.push(when(told.happened, ...parsed.effects));
        else {
            // Nothing to ask ("you may draw a card. If you do, …"): the question is about both.
            const last = effects.pop();
            if (!last?.optional) return null;
            const { optional, ...first } = last;
            effects.push(asOne([first, ...parsed.effects], true));
        }
        several ||= parsed.several;
        Object.assign(told, after(told, parsed));
    }
    return several || sentences.length > 1 ? effects : null;
}
