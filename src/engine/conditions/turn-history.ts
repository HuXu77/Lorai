import { cardsUnder, hasCardUnder } from '../cards-under';
import { ConditionRule, GateCondition, GateContext } from './types';
import { CARD_MOVED, PAID_TO_MOVE, singersOf, turnEntries, TurnLogCard, TurnLogEntry } from './turn-log';
import { isNamed } from '../abilities/card-filter';
import { GameEvent } from '../abilities/events';
import { ZoneType } from '../models';

/** What a noun phrase says about a card: "Toy character", "character with cost 5 or more". */
interface CardNoun {
    type?: string;
    subtype?: string;
    name?: string;
    minCost?: number;
    maxCost?: number;
}

/** "a character", "one of your Toy characters", "none of your characters", "2 or more characters". */
interface Subject {
    noun: CardNoun;
    owner?: 'you' | 'opponent';
    /** At least this many; 0 means "none". */
    min: number;
    /** "no OTHER character": leave out the card carrying the ability. */
    other?: boolean;
}

/** `text` is a noun phrase without its article or count. Case matters: subtypes are capitalised. */
function parseNoun(text: string): CardNoun | null {
    const m = text.match(
        /^((?:[A-Z][\w'-]*(?: [A-Z][\w'-]*)*) )?(card|character|action|item|location|song)s?(?: named ([A-Z].*?))?(?: with cost (\d+) or (more|less))?$/
    );
    if (!m) return null;
    const [, subtype, kind, name, cost, direction] = m;
    if (name && /,| (?:and|or|with) /.test(name)) return null;
    if (subtype && kind === 'song') return null;
    const noun: CardNoun = {};
    if (kind === 'song') noun.subtype = 'Song';
    else if (kind !== 'card') noun.type = kind[0].toUpperCase() + kind.slice(1);
    if (subtype) noun.subtype = subtype.trim();
    if (name) noun.name = name;
    if (cost) noun[direction === 'more' ? 'minCost' : 'maxCost'] = Number(cost);
    return noun;
}

function matchesNoun(card: TurnLogCard | undefined, noun: CardNoun): boolean {
    return !!card
        && (!noun.type || card.type === noun.type)
        && (!noun.subtype || card.subtypes.includes(noun.subtype))
        && (!noun.name || isNamed(card, noun.name))
        && (noun.minCost === undefined || card.cost >= noun.minCost)
        && (noun.maxCost === undefined || card.cost <= noun.maxCost);
}

/** "a song", "another character", "2 or more actions" */
function parseCount(text: string): { noun: CardNoun; min: number; other?: boolean } | null {
    const m = text.match(/^(an?|another|(\d+) or more) (.+)$/);
    const noun = m && parseNoun(m[3]);
    if (!m || !noun) return null;
    return { noun, min: m[2] ? Number(m[2]) : 1, ...(m[1] === 'another' && { other: true }) };
}

function parseSubject(text: string): Subject | null {
    const forms: [RegExp, (m: RegExpMatchArray) => Omit<Subject, 'noun'>][] = [
        [/^one of your (.+)$/, () => ({ owner: 'you', min: 1 })],
        [/^none of your (.+)$/, () => ({ owner: 'you', min: 0 })],
        [/^an? (.+) of yours$/, () => ({ owner: 'you', min: 1 })],
        [/^an opposing (.+)$/, () => ({ owner: 'opponent', min: 1 })],
        [/^no other (.+)$/, () => ({ min: 0, other: true })],
        [/^(\d+) or more opposing (.+)$/, m => ({ owner: 'opponent', min: Number(m[1]) })],
        [/^(\d+) or more of your (.+)$/, m => ({ owner: 'you', min: Number(m[1]) })],
        [/^(\d+) or more (.+)$/, m => ({ min: Number(m[1]) })],
        [/^an? (.+)$/, () => ({ min: 1 })],
    ];
    for (const [pattern, build] of forms) {
        const m = text.match(pattern);
        if (!m) continue;
        const noun = parseNoun(m[m.length - 1]);
        return noun && { noun, ...build(m) };
    }
    return null;
}

function matchesSubject(card: TurnLogCard | undefined, subject: Subject, ctx: GateContext): boolean {
    return matchesNoun(card, subject.noun)
        && (!subject.owner || (card!.ownerId === ctx.player.id) === (subject.owner === 'you'))
        && !(subject.other && card!.instanceId === ctx.card?.instanceId);
}

const entriesOf = (ctx: GateContext, event: string) => turnEntries(ctx.turnManager, event, ctx.eventContext);

const cardsPlayedBy = (ctx: GateContext, playerId: string) =>
    entriesOf(ctx, CARD_MOVED).filter(e => e.reason === 'played' && e.playerId === playerId);

/** "<subject> <verb> this turn", where `cards` lists the cards the verb happened to (or that did it). */
function subjectRule(type: string, verb: RegExp, cards: (ctx: GateContext, condition: any) => (TurnLogCard | undefined)[],
    extra?: (verbMatch: RegExpMatchArray) => object): ConditionRule {
    const pattern = new RegExp(`^(.+?) (${verb.source}) this turn$`);
    return {
        type,
        parse: clause => {
            const m = clause.match(pattern);
            const subject = m && parseSubject(m[1]);
            return subject ? { type, subject, ...extra?.(m!) } : null;
        },
        evaluate: (condition, ctx) => {
            const matching = cards(ctx, condition).filter(c => matchesSubject(c, condition.subject, ctx));
            const distinct = new Set(matching.map(c => c!.instanceId)).size;
            return condition.subject.min === 0 ? distinct === 0 : distinct >= condition.subject.min;
        },
    };
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth'];

const RULES: ConditionRule[] = [
    {
        // "you've played 2 or more actions this turn", "you played another character this turn".
        // A card counts as played once it is paid for, so an action counts itself.
        type: 'gate_played',
        parse: clause => {
            const m = clause.match(/^you(?:'ve)? played (.+) this turn$/);
            const count = m && parseCount(m[1]);
            return count ? { type: 'gate_played', ...count } : null;
        },
        evaluate: ({ noun, min, other }, ctx) => cardsPlayedBy(ctx, ctx.player.id).filter(e =>
            matchesNoun(e.card, noun) && !(other && e.card!.instanceId === ctx.card?.instanceId)).length >= min,
    },
    {
        // Grandmother Willow: "Once during your turn, you pay 1 ⬡ less for the next character you play"
        type: 'gate_played_since_entering',
        parse: clause => {
            const m = clause.match(/^you've played (.+) since this character entered play this turn$/);
            const count = m && parseCount(m[1]);
            return count && { type: 'gate_played_since_entering', noun: count.noun, min: count.min };
        },
        evaluate: ({ noun, min }, ctx) => {
            const entries = entriesOf(ctx, CARD_MOVED);
            const entered = entries.map(e => e.to === ZoneType.Play && e.card?.instanceId === ctx.card?.instanceId).lastIndexOf(true);
            return entries.slice(entered + 1).filter(e =>
                e.reason === 'played' && e.playerId === ctx.player.id && matchesNoun(e.card, noun)).length >= min;
        },
    },
    {
        type: 'gate_paid_to_move',
        parse: clause => /^you've paid to move this character this turn$/.test(clause) ? { type: 'gate_paid_to_move' } : null,
        evaluate: (_condition, ctx) => entriesOf(ctx, PAID_TO_MOVE).some(e => e.card?.instanceId === ctx.card?.instanceId),
    },
    {
        // From anywhere: discarded, milled, banished, or an action that was played and is over.
        type: 'gate_put_into_discard',
        parse: clause => {
            const m = clause.match(/^(?:a card was|(\d+) or more( other)? cards were) put into your discard this turn$/);
            return m ? { type: 'gate_put_into_discard', min: Number(m[1] ?? 1), ...(m[2] && { other: true }) } : null;
        },
        evaluate: ({ min, other }, ctx) => entriesOf(ctx, CARD_MOVED).filter(e =>
            e.to === ZoneType.Discard && e.playerId === ctx.player.id
            && !(other && e.card?.instanceId === ctx.card?.instanceId)).length >= min,
    },
    {
        // Discarding is from hand only, whoever's effect caused it.
        type: 'gate_discarded',
        parse: clause => {
            const m = clause.match(/^you(?:'ve)? discarded (.+) this turn$/);
            const count = m && parseCount(m[1]);
            return count && !count.other ? { type: 'gate_discarded', ...count } : null;
        },
        evaluate: ({ noun, min }, ctx) => entriesOf(ctx, CARD_MOVED).filter(e =>
            e.from === ZoneType.Hand && e.to === ZoneType.Discard
            && e.playerId === ctx.player.id && matchesNoun(e.card, noun)).length >= min,
    },
    {
        type: 'gate_left_discard',
        parse: clause => {
            const m = clause.match(/^(?:a card(?: has)?|(\d+) or more cards(?: have)?) left (a player's|your) discard this turn$/);
            return m ? { type: 'gate_left_discard', min: Number(m[1] ?? 1), yours: m[2] === 'your' } : null;
        },
        evaluate: ({ min, yours }, ctx) => entriesOf(ctx, CARD_MOVED).filter(e =>
            e.from === ZoneType.Discard && (!yours || e.playerId === ctx.player.id)).length >= min,
    },
    // Every banish moves the card from play to discard; several paths emit no CARD_BANISHED. Being
    // banished IN A CHALLENGE leaves its own event, flagged because effect damage emits it too.
    subjectRule('gate_banished', /(?:was|were) banished( in a challenge)?/,
        (ctx, { inChallenge }) => (inChallenge
            ? entriesOf(ctx, GameEvent.CHARACTER_BANISHED_IN_CHALLENGE).filter(e => e.inChallenge)
            : entriesOf(ctx, CARD_MOVED).filter(e => e.from === ZoneType.Play && e.to === ZoneType.Discard)
        ).map(e => e.card),
        m => ({ inChallenge: !!m[3] })),
    subjectRule('gate_took_damage', /took damage|was damaged/,
        ctx => entriesOf(ctx, GameEvent.CARD_DAMAGED).map(e => e.card)),
    subjectRule('gate_quested', /(?:has |have )?quested/,
        ctx => entriesOf(ctx, GameEvent.CARD_QUESTED).map(e => e.card)),
    // CARD_CHALLENGED is emitted at the start of every challenge; CARD_CHALLENGES only after damage.
    subjectRule('gate_challenged', /(?:has |have )?challenged/,
        ctx => entriesOf(ctx, GameEvent.CARD_CHALLENGED).map(e => e.challenger)),
    {
        type: 'gate_removed_damage',
        parse: clause => {
            const m = clause.match(/^you(?:'ve)? removed (?:(\d+) or more )?damage from (.+) this turn$/);
            const subject = m && parseSubject(m[2]);
            return subject && subject.min === 1
                ? { type: 'gate_removed_damage', amount: Number(m![1] ?? 1), subject } : null;
        },
        evaluate: ({ amount, subject }, ctx) => {
            const removed = new Map<string, number>();
            for (const e of entriesOf(ctx, GameEvent.CARD_HEALED)) {
                if (e.byPlayerId !== ctx.player.id || !matchesSubject(e.card, subject, ctx)) continue;
                removed.set(e.card!.instanceId, (removed.get(e.card!.instanceId) ?? 0) + (e.amount ?? 0));
            }
            return [...removed.values()].some(total => total >= amount);
        },
    },
    {
        type: 'gate_song_sung',
        parse: clause => {
            const m = clause.match(/^(?:a character|(\d+) or more characters) sang this song$/);
            return m ? { type: 'gate_song_sung', min: Number(m[1] ?? 1) } : null;
        },
        evaluate: ({ min }, { turnManager, card }) => singersOf(turnManager, card).length >= min,
    },
    {
        type: 'gate_nth_challenge',
        parse: clause => {
            const m = clause.match(/^it's the (\w+) challenge this turn$/);
            const n = m ? ORDINALS.indexOf(m[1]) + 1 : 0;
            return n ? { type: 'gate_nth_challenge', n } : null;
        },
        evaluate: ({ n }, ctx) => entriesOf(ctx, GameEvent.CARD_CHALLENGED).length === n,
    },
    {
        type: 'gate_first_turn_not_first_player',
        parse: clause => /^this is your first turn and you're not the first player$/.test(clause)
            ? { type: 'gate_first_turn_not_first_player' } : null,
        evaluate: (_condition, { turnManager, player }) => {
            const state = turnManager.game.state;
            return state.turnPlayerId === player.id
                && state.turnCount > 1 && state.turnCount <= Object.keys(state.players).length;
        },
    },
    {
        // About the card carrying the ability. "Them" is another card (Baymax's Charging Station),
        // which the triggered parser handles.
        type: 'gate_used_shift',
        parse: clause => /^you used Shift to play (?:this character|her|him|it)$/.test(clause)
            ? { type: 'gate_used_shift' } : null,
        evaluate: (_condition, ctx) => {
            const plays = entriesOf(ctx, GameEvent.CARD_PLAYED)
                .filter((e: TurnLogEntry) => e.card?.instanceId === ctx.card?.instanceId);
            return !!plays[plays.length - 1]?.wasShifted;
        },
    },
    {
        // The entry is about the card it was put under (Lady Tremaine - Sinister Socialite).
        type: 'gate_put_card_under',
        parse: clause => {
            const m = clause.match(/^you've put a card under (?:this character|her|him|it|(one of your characters or locations)) this turn$/);
            return m && { type: 'gate_put_card_under', ...(m[1] && { anyOfYours: true }) };
        },
        evaluate: ({ anyOfYours }, ctx) => entriesOf(ctx, GameEvent.CARD_PUT_UNDER)
            .some((e: TurnLogEntry) => anyOfYours ? e.card?.ownerId === ctx.player.id : e.card?.instanceId === ctx.card?.instanceId),
    },
    {
        // "When this character is banished in a challenge, if he had a card under him": the trigger
        // resolves before the banished card leaves play, so what was under it is still there.
        type: 'gate_had_card_under',
        parse: clause => /^s?he had a card under (?:him|her)$/.test(clause)
            ? { type: 'gate_had_card_under' } : null,
        evaluate: (_condition, { card }) => hasCardUnder(card),
    },
    {
        // Sulley & Boo - Scare Buddies
        type: 'gate_had_character_under',
        parse: clause => /^any of the cards that were under (?:them|him|her|it) are character cards$/.test(clause)
            ? { type: 'gate_had_character_under' } : null,
        evaluate: (_condition, { card }) => cardsUnder(card).some(c => c.type === 'Character'),
    },
];

/** Conditions about what has already happened THIS TURN, answered from the turn log. */
export const TURN_HISTORY_RULES: ConditionRule[] = RULES.map(rule => ({
    ...rule,
    parse: (clause: string): GateCondition | null => rule.parse(clause.replace(/’/g, "'")),
}));
