import { cardsUnder } from '../cards-under';
import { matchesFilter } from '../abilities/card-filter';
import { CardPhrase, countPhrase, parseCardPhrase } from './board';
import { GameEvent } from '../abilities/events';
import { turnEntries } from './turn-log';
import type { GateContext } from './types';
import type { Outcomes, OutcomeStep } from './outcome';

/**
 * "… for each other Villain character you have in play": an amount that is counted. The one place that
 * reads the words after "for each" and the one place that counts them, for lasting effects and
 * one-time effects alike.
 */
export interface PerAmount {
    type: 'per';
    /** How much for each one. */
    each: number;
    count: Count;
}

type Count =
    | { of: 'cards', who: 'you' | 'opponent' | 'anyone', here?: boolean, phrase: CardPhrase }
    | { of: 'discard', phrase: CardPhrase }
    | { of: 'zone', who: 'you' | 'opponent', zone: 'hand' | 'discard' | 'inkwell' }
    /** 'self' is this card, 'target' the card the effect is applied to. */
    | { of: 'damage', on: 'self' | 'target' | 'opposing_characters' }
    /** Opposing characters, this turn. */
    | { of: 'banished_in_challenge' }
    | { of: 'cards_under' }
    | { of: 'ink_types' }
    | { of: 'item_names' }
    /** "Each different ink type of cards revealed this way." */
    | { of: 'outcome_ink_types', step: OutcomeStep }
    | { of: 'outcome', step: OutcomeStep }
    /** The cards an earlier step was about: "each item card put into your discard this way". */
    | { of: 'outcome_cards', step: OutcomeStep, cardType: string };

const WHAT_HAPPENED: [RegExp, OutcomeStep][] = [
    [/^(?:1 )?damage removed this way$/i, 'healed'],
    [/^damage counter moved this way$/i, 'damage_moved'],
    [/^1 lore lost this way$/i, 'lore_lost'],
    [/^(?:item )?card moved this way$/i, 'chosen'],
    [/^(?:item|character) banished this way$/i, 'banished'],
    [/^character you moved$/i, 'moved'],
];

/** The words after "for each". Null when they are not fully understood. */
export function parseCount(text: string): Count | null {
    let m: RegExpMatchArray | null;
    for (const [pattern, step] of WHAT_HAPPENED) if (pattern.test(text)) return { of: 'outcome', step };

    if ((m = text.match(/^(item|character|action|location) card put into your discard this way$/i))) {
        return { of: 'outcome_cards', step: 'milled', cardType: m[1].toLowerCase() };
    }
    if ((m = text.match(/^1 damage on (him|her|this character|them)$/i))) {
        return { of: 'damage', on: /them/i.test(m[1]) ? 'target' : 'self' };
    }
    if (/^1 damage on opposing characters$/i.test(text)) return { of: 'damage', on: 'opposing_characters' };
    if (/^opposing character banished in a challenge this turn$/i.test(text)) return { of: 'banished_in_challenge' };
    if (/^cards? under (?:him|her|it|them|this character)$/i.test(text)) return { of: 'cards_under' };
    if ((m = text.match(/^card in your (hand|discard|inkwell)$/i))) return { of: 'zone', who: 'you', zone: m[1].toLowerCase() as 'hand' };
    if ((m = text.match(/^(.+ card) in your discard$/i))) {
        const phrase = parseCardPhrase(`a ${m[1]}`, 'discard');
        return phrase && { of: 'discard', phrase };
    }
    if (/^card in (?:your )?opponents['’] hands$/i.test(text)) return { of: 'zone', who: 'opponent', zone: 'hand' };
    if (/^item with a different name you have in play$/i.test(text)) return { of: 'item_names' };
    if (/^different ink type of characters you have in play$/i.test(text)) return { of: 'ink_types' };
    if (/^different ink (?:type of|symbol on) cards revealed this way$/i.test(text)) return { of: 'outcome_ink_types', step: 'revealed' };

    m = text.match(/^(other |opposing )?(.+?)(?: (you have in play|opponents have in play|in play|you have here|here))?$/i)!;
    const [, prefix, cards, where] = m;
    const opposing = /opposing/i.test(prefix ?? '');
    if (!where && !opposing) return null;
    const phrase = parseCardPhrase(`${/other/i.test(prefix ?? '') ? 'another' : 'a'} ${cards}`, 'play');
    if (!phrase) return null;
    return {
        of: 'cards', phrase,
        who: opposing || /^opponents/i.test(where) ? 'opponent' : /^you/i.test(where) ? 'you' : 'anyone',
        ...(/here$/i.test(where ?? '') && { here: true }),
    };
}

export interface CountContext extends GateContext {
    /** The card the effect is applied to. */
    target?: any;
    outcomes?: Outcomes;
}

const inkTypes = (cards: any[]) => new Set(cards.flatMap(c => String(c.color ?? '').split('-')).filter(Boolean)).size;

function countOf(count: Count, ctx: CountContext): number {
    const { player, card } = ctx;
    const players = Object.values(ctx.turnManager.game.state.players) as any[];
    const of = (who: 'you' | 'opponent' | 'anyone') =>
        players.filter(p => who === 'anyone' || (p.id === player.id) === (who === 'you'));

    switch (count.of) {
        case 'cards': {
            const inPlay = of(count.who).flatMap(p => p.play);
            return countPhrase(count.here ? inPlay.filter(c => c.locationId === card?.instanceId) : inPlay, count.phrase, ctx);
        }
        case 'discard': return countPhrase(player.discard, count.phrase, ctx);
        case 'zone': return of(count.who).reduce((sum, p) => sum + p[count.zone].length, 0);
        case 'damage':
            if (count.on === 'opposing_characters') {
                return of('opponent').flatMap(p => p.play).filter((c: any) => c.type === 'Character')
                    .reduce((sum: number, c: any) => sum + (c.damage ?? 0), 0);
            }
            return (count.on === 'self' ? card : ctx.target)?.damage ?? 0;
        case 'banished_in_challenge': return new Set(turnEntries(ctx.turnManager, GameEvent.CHARACTER_BANISHED_IN_CHALLENGE)
            .filter(e => e.inChallenge && e.card?.ownerId !== player.id).map(e => e.card?.instanceId)).size;
        case 'cards_under': return cardsUnder(card).length;
        case 'ink_types': return inkTypes(player.play.filter((c: any) => c.type === 'Character'));
        case 'item_names': return new Set(player.play.filter((c: any) => c.type === 'Item').map((c: any) => c.name)).size;
        case 'outcome_ink_types': return inkTypes(ctx.outcomes?.[count.step]?.cards ?? []);
        case 'outcome': return ctx.outcomes?.[count.step]?.amount ?? 0;
        case 'outcome_cards':
            return (ctx.outcomes?.[count.step]?.cards ?? []).filter(c => matchesFilter(c, { cardType: count.cardType })).length;
    }
}

export const isPerAmount = (amount: any): amount is PerAmount => amount?.type === 'per';

export function perAmount({ each, count }: PerAmount, ctx: CountContext): number {
    return each * countOf(count, ctx);
}
