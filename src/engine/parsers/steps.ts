import { parseClause } from '../conditions';
import { GameEvent } from '../abilities/events';
import { asChange, parseCharacterChanges } from './character-changes';
import { parseDiscardedCards, parseDiscardText } from './discard-parser';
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
    /** What "that location" is, once something was moved or played there. */
    place?: any;
}

type Step = { effects: Effect[]; /** No other parser reads it, even if it is the only step. */ ours?: boolean } & Pick<Told, 'target' | 'them' | 'happened' | 'place'>;

const SAME = { type: 'same_target' };

const PRONOUN = /^(?:them|him|her|it|they|he|she|that (?:character|card|item|location)|those characters)$/i;
const THIS = /^this (?:character|item|location|card)$/i;

const withFilter = (type: string, filter: any) => ({ type, ...(Object.keys(filter).length > 0 && { filter }) });

/** "Another chosen character of yours", "one of your items", "up to 2 chosen characters", "all opposing characters". */
function parseTarget(text: string, may: boolean, told: Told): any | null {
    if (THIS.test(text)) return { type: 'self' };
    if (/^that location$/i.test(text) && told.place) return told.place;
    if (/^the other character$/i.test(text)) return told.target?.type === 'self_and_chosen_other' ? { ...MOVED, filter: { excludeSelf: true } } : null;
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

    const m = text.match(/^(?:up to (\d+) |(\d+) )?(another )?(?:chosen (.+?)|(one|any number) of (your .+?))( of yours)?( at a location| here)?( with .+)?$/i);
    if (!m) return null;
    const [, upTo, count, another, chosen, howMany, own, mine, place, quality] = m;
    const weaker = /^ with less ¤ than that character$/i.test(quality ?? '');
    const kind = mine && /^[A-Z]\w+$/.test(chosen ?? '') ? ' character' : ''; // "chosen Villain of yours"
    const described = describeExactly((chosen ?? own) + kind + (weaker ? '' : quality ?? ''));
    if (!described || described.type) return null;
    const { cardType, ...filter } = described;
    const kinds = [cardType].flat();
    if (kinds.some(kind => !['character', 'item', 'location'].includes(kind))) return null;
    if (another) filter.excludeSelf = true;
    if (another && told.target?.type?.startsWith('chosen')) filter.notChosenBefore = true;
    if (mine) filter.mine = true;
    if (place) filter.at_location = place === ' here' ? 'self' : true;
    if (weaker) filter.lessStrengthThan = 'chosen';
    const any = /^any/i.test(howMany ?? '');
    const { opposing, ...rest } = filter;
    return {
        ...(kinds.length > 1 ? withFilter('chosen_permanent', { ...filter, cardType })
            : opposing ? withFilter(`chosen_opposing_${cardType}`, rest) : withFilter(`chosen_${cardType}`, filter)),
        ...((upTo || count || any) && { count: any ? 'any' : Number(upTo ?? count) }),
        ...((may || upTo || any) && { upTo: true }), // choosing nothing declines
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
    [/^remove all damage from (.+)$/i, target => ({ type: 'heal', amount: 99, target })],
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
    [/^(?:put|return) all cards (?:from )?under (?:her|him|it|this \w+) (?:in)?to your hand$/i, () =>
        ({ type: 'return_to_hand', target: { type: 'card_put_under_this_turn' } })],
    [/^put the top card of your deck (?:facedown )?under (?:this \w+|(them))(?: facedown)?$/i, m =>
        ({ type: 'put_card_under', source: 'top_of_deck', facedown: true, target: { type: m[1] ? 'trigger_card' : 'self' } })],
    [/^shuffle this card into your deck$/i, () => ({ type: 'shuffle_self_into_deck' })],
    [/^exert all cards in your inkwell$/i, () => ({ type: 'exert_inkwell', target: { type: 'all_inkwell_cards' } })],
    [/^put (an?|\d+) cards? from your hand on the (top|bottom) of your deck$/i, m =>
        ({ type: 'put_from_hand_to_deck', amount: amountOf(m[1]), destination: m[2] })],
    [/^you pay (\d+) ⬡ less for (the next .+ you (?:play|shift) this turn)$/i, m =>
        ({ type: 'cost_reduction', amount: Number(m[1]), ...describeDiscount(m[2]) })],
    [/^(?:choose one of your characters|choose (an? opposing|a) character)$/i, m =>
        ({ type: 'choose', target: { type: /opposing/.test(m[1] ?? '') ? 'chosen_opposing_character' : 'chosen_character', ...(!m[1] && { filter: { mine: true } }) } })],
];

const MOVED = { type: 'outcome', step: 'moved' };

/** Who "that location" is before any step named one: where this character just moved to, or the location that was played. */
const triggerPlace = ({ target, them, subject }: Told) => target ? them ?? SAME : subject?.type === 'self' ? { type: 'location_at_self' } : subject;

/** "Move up to 2 of your characters to the same location for free." */
function parseMove(sentence: string, may: boolean, told: Told): Step | null {
    const m = sentence.match(/^move (.+) to (?:(that)|a|another|the same|one of your) (?:([A-Z]\w+(?: [A-Z]\w+)*) )?locations? for free$/);
    if (!m) return null;
    const [, who, that, subtype] = m;
    const pair = who.match(/^(?:him|her|them|this character) and (?:(up to 1)|one) of your other characters$/);
    const target = pair ? { type: 'self_and_chosen_other', filter: { mine: true }, ...(pair[1] && { upTo: true }) }
        : who === 'any number of your characters' ? { type: 'chosen_character', filter: { mine: true }, count: 'any', upTo: true }
        : who === 'chosen character from here' ? { type: 'chosen_character', filter: { mine: true, at_location: 'self' } }
        : parseTarget(who.replace(/^a character of yours$/, 'chosen character of yours')
            .replace(/^(up to \d+) (?:of your characters|characters of yours)$/, '$1 chosen character of yours'), may, told);
    const place = that ? told.place ?? triggerPlace(told) : { type: 'chosen_location', filter: { mine: true, ...(subtype && { subtype }) } };
    if (!target || !place) return null;
    // Declined by choosing nobody, or else no location. If there is neither to choose, or it takes both, "you may" is a question.
    const optional = may && !!(pair || (that && !target.upTo));
    return {
        effects: [{
            type: 'move_to_location', free: true, target,
            destination: may && !target.upTo && !optional ? { ...place, upTo: true } : place, ...(optional && { optional }),
        }],
        target, them: MOVED, happened: outcome('moved'), place: that ? place : SAME, ours: true,
    };
}

/** "Move up to 2 damage counters from chosen character to chosen opposing character." */
function parseMovedDamage(sentence: string, may: boolean, told: Told): Step | null {
    const m = sentence.match(/^move (?:up to )?(\d+|all) damage(?: counters?)? from (.+) to (.+)$/i);
    const from = m && parseTarget(m[2], may, told);
    const to = m && parseTarget(m[3], may && from?.type === 'self', told);
    return from && to && { effects: [{ type: 'move_damage', amount: m[1] === 'all' ? 'all' : Number(m[1]), from, to }], ours: true };
}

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
        happened: outcome('chosen', { min: m[1] ? 1 : count }), ours: true,
    };
}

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
    return { effects: effects.map((effect, i) => ({ ...effect, target: i === 0 ? target : SAME })), ...about(target), ours: !!target.count || !!target.filter?.excludeSelf };
}

/** What a step on this target leaves for the next one. Only a choice can be asked about later. */
const about = (target: any, done?: OutcomeStep) => ({
    target: target === SAME || target.type === 'outcome' ? undefined : target,
    happened: done || target.type.startsWith('chosen') ? outcome(done ?? 'chosen') : undefined,
});

/** One step, without "you may". */
function parseStep(sentence: string, may: boolean, told: Told): Step | null {
    const move = parseMove(sentence, may, told) ?? parseMovedDamage(sentence, may, told);
    if (move) return move;
    if (told.place && /^draw cards equal to that location's ◊$/i.test(sentence)) {
        return { effects: [{ type: 'draw', amount: { type: 'outcome_stat', step: 'moved', stat: 'lore', of: 'location' } }] };
    }
    for (const [pattern, build] of PLAIN) {
        const m = sentence.match(pattern);
        const effect = m && build(m);
        if (effect?.target?.type === 'card_put_under_this_turn') return { effects: [effect], happened: outcome('returned'), ours: true };
        if (effect) return { effects: [effect], ours: effect.type === 'put_card_under', ...(effect.type === 'choose' && about(effect.target)) };
    }
    for (const [pattern, build, done] of TARGETED) {
        const m = sentence.match(pattern);
        const words = m && (m.groups?.target ?? m[m.length - 1]);
        const target = words && parseTarget(words, may, told);
        if (target) {
            // The ordinary parsers ask yes or no besides the choice, and heal whoever is chosen
            const ours = !!target.upTo || !!target.filter || (/^remove/i.test(sentence) && target.type !== 'chosen_character');
            return { effects: [build(target, m!)], ...about(target, done), ours };
        }
    }
    const played = sentence.match(/^play (an? .+?) for free$/i);
    const playable = played && !/ from | same /.test(played[1]) && describeExactly(played[1]);
    if (playable) {
        return {
            effects: [{ type: 'play_for_free', target: { type: 'card_from_hand', filter: playable } }],
            target: playable, them: { type: 'outcome', step: 'played' }, happened: outcome('played'), ours: true,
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
    const theirs = /^chosen opponent chooses and discards /i.test(sentence) && parseDiscardText(sentence);
    if (theirs) return { effects: theirs };
    const body = parseCardBody(`${may ? 'you may ' : ''}${sentence}`);
    return putFromDiscard(sentence, may) ?? parseChange(sentence, may, told) ?? (body && whole(body));
}

/** "You may return a card from your discard. If you do, …": what a text read elsewhere leaves for the next step. */
function whole(effects: Effect[]): Step {
    const [{ type, target, filter }] = effects;
    if (type === 'play_from_hand_or_discard') {
        return { effects, target: filter, them: { type: 'outcome', step: 'played' }, happened: outcome('played') };
    }
    const done: OutcomeStep | undefined = target?.type?.startsWith('chosen_card') ? 'chosen'
        : ({ mill: 'milled', discard_to_deck_bottom: 'moved' } as const)[type as 'mill'];
    return { effects, ...(done && { happened: outcome(done) }) };
}

const after = (told: Told, step: Step): Told =>
    ({ ...told, ...(step.target && { target: step.target, them: step.them }), happened: step.happened, place: step.place ?? told.place });

/** "Gain 3 lore and draw 3 cards". */
function parseJoined(sentence: string, may: boolean, told: Told): Step | null {
    const whole = parseStep(sentence, may, told);
    if (whole) return whole;
    for (const { index } of sentence.matchAll(/,? and |, then /g)) {
        const first = parseStep(sentence.slice(0, index), may, told);
        const rest = first && parseJoined(sentence.slice(index).replace(/^(?:,? and |, then )/, ''), false, after(told, first));
        if (first && rest) return { effects: [...first.effects, ...rest.effects], target: rest.target ?? first.target, them: rest.target ? rest.them : first.them, happened: first.happened, place: rest.place ?? first.place };
    }
    return null;
}

const asOne = (effects: Effect[], optional = false): Effect =>
    effects.length === 1 && !optional ? effects[0] : { type: 'sequence', effects, ...(optional && { optional: true }) };

/** Is it declined by choosing nothing? Otherwise "you may" is a question. */
const declinedByChoice = ({ effects: [first] }: Step) =>
    [first.target, first.destination, first.from, first.to].some(target => target?.upTo) || first.optional;

function parseSentence(sentence: string, told: Told): (Step & { several: boolean }) | null {
    const text = sentence.replace(/^then,? /i, '').replace(/^(?:they|he|she) may move to /i, 'you may move them to ');
    const clause = text.match(/^if ([^,.]+), (.+)$/i);
    if (clause) {
        if (!told.started) return null; // it governs the whole text, so it is the ability's gate
        const gate = parseClause(clause[1]);
        const singers = /^a character sang this song$/i.test(clause[1]) && { type: 'singing_characters' };
        const then = gate && parseSentence(clause[2], singers ? { ...told, target: singers, them: singers, place: told.place ?? told.them } : told);
        return then && { ...then, effects: [when({ type: 'gate', gate }, ...then.effects)] };
    }
    const may = /^you may /i.test(text);
    const rest = text.replace(/^you may /i, '').replace(/^./, first => first.toLowerCase());

    const paid = rest.match(/^pay (\d+) ⬡ to (.+)$/);
    const bought = paid && parseJoined(paid[2], false, told);
    if (paid && bought) {
        const effect = { type: 'pay_to_resolve', cost: Number(paid[1]), effect: asOne(bought.effects), ...(may && { optional: true }) };
        return { effects: [effect], target: bought.target, them: bought.them, several: true };
    }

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
    const several = step.effects.length > 1 || !!step.ours;
    if (!may || declinedByChoice(step)) return { ...step, several };
    const [only] = step.effects;
    return { ...step, effects: step.effects.length > 1 ? [asOne(step.effects, true)] : [{ ...only, optional: true }], several };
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
