import type { ChoiceRequest } from '../engine/models';

/**
 * Which cards the bot chooses for an effect: harm goes to the opponent's cards and help to its own, as many
 * as are worth it. A price ("banish one of your items to …") is paid with the card worth least.
 */

const GOOD = new Set(['heal', 'ready', 'grant_ability', 'grant_triggered_ability', 'put_card_under', 'prevent_next_damage', 'move_to_location', 'modify_sing_cost']);
const BAD = new Set(['damage', 'damage_from_trigger', 'damage_reflection', 'put_damage_counter', 'banish', 'exert', 'cant_challenge', 'cant_quest', 'cant_ready',
    'put_into_inkwell', 'put_on_bottom', 'put_on_top', 'return_to_hand', 'shuffle_into_deck']);
const GOOD_RESTRICTIONS = new Set(['cant_be_challenged', 'no_damage_while_challenging']);
/** These cost a ready character its turn, so a ready one is the better target; the good ones need a ready one too. */
const MATTERS_WHEN_READY = new Set(['exert', 'cant_challenge', 'cant_quest', 'restriction', 'modify_stats', 'grant_keyword', 'grant_ability']);

/** Is this effect good for the card it is for? Undefined if that can't be told. */
export function isGoodFor(effect: any): boolean | undefined {
    if (!effect) return undefined;
    if (effect.type === 'modify_stats') return typeof effect.amount === 'number' ? effect.amount > 0 : undefined;
    if (effect.type === 'grant_keyword') return !/^(reckless|adventurous)$/i.test(effect.keyword ?? '');
    if (effect.type === 'restriction') return GOOD_RESTRICTIONS.has(effect.restriction);
    return GOOD.has(effect.type) ? true : BAD.has(effect.type) ? false : undefined;
}

/** What a card in play is worth to the player who has it. */
export const worth = (card: any): number =>
    (card.cost ?? 0) * 5 + (card.lore ?? 0) * 15 + (card.strength ?? 0) * 8 + Math.max(0, (card.willpower ?? 0) - (card.damage ?? 0)) * 6;

/** How much the bot wants this effect on this card; 0 or less: rather not. */
function gain(card: any, effect: any, good: boolean, mine: boolean): number {
    const value = worth(card) + 1;
    const amount = typeof effect.amount === 'number' ? effect.amount : 1;
    if (effect.type === 'heal') return (mine ? 1 : -1) * Math.min(card.damage ?? 0, amount) * (100 + value);
    if (effect.type === 'ready') return (mine ? 1 : -1) * (card.ready ? 0 : value);
    if (effect.type === 'damage' || effect.type === 'put_damage_counter') {
        const left = (card.willpower ?? 0) - (card.damage ?? 0);
        const dealt = Math.max(0, amount - (effect.type === 'damage' ? card.meta?.resist ?? 0 : 0));
        const harm = dealt >= left ? 1000 + value : dealt * (10 + value / Math.max(1, left)); // the closer to banished, the better
        return mine ? -harm : harm;
    }
    if (effect.type === 'exert' && !card.ready) return 0;
    const now = MATTERS_WHEN_READY.has(effect.type) && card.ready ? 50 : 0;
    return good === mine ? value + now : -value;
}

/** Too dear to play next turn; the dearest first. */
const outOfReach = (cards: any[], player: any) => cards.filter(card => card.cost > (player?.inkwell?.length ?? 0) + 1).sort((a, b) => b.cost - a.cost);

/** Cards in its own hand or discard: undefined if it can't judge what they are chosen for. */
function chooseOwnCards(request: ChoiceRequest, cards: any[], player: any): any[] | undefined {
    const text = (request.source?.abilityText ?? '').replace(/\s+/g, ' ');
    const most = request.max ?? 1;
    if (request.source?.effect?.type === 'put_into_inkwell' && cards.every(card => card.zone === 'Discard')) {
        return [...cards].sort((a, b) => a.cost - b.cost).slice(0, most); // ink for cards that are gone anyway
    }
    if (!cards.every(card => card.zone === 'Hand')) return undefined;
    if (/\bany number of\b/i.test(text) && !request.min) {
        if (/\bgain \d+ lore for each\b/i.test(text)) return cards;
        return /\bdraw that (?:many|number of) cards\b/i.test(text) ? outOfReach(cards, player) : undefined;
    }
    if (request.type !== 'discard_from_hand' || !request.min) return undefined;
    const far = outOfReach(cards, player);
    return [...far, ...cards.filter(card => !far.includes(card)).sort((a, b) => worth(a) - worth(b))].slice(0, request.min);
}

/** The chosen options, or undefined if this is not a choice the bot can judge. `players`: everybody, by id. */
export function chooseCards(request: ChoiceRequest, players: Record<string, any> = {}): string[] | undefined {
    const effect: any = request.source?.effect;
    const options = request.options.filter(option => option.valid);
    if (effect?.type === 'discard_hand_draw' && options.every(option => players[option.id])) {
        const better = options.filter(({ id }) => {
            const more = effect.amount - players[id].hand.length; // cards this player would gain
            return id === request.playerId ? more > 0 : more < 0;
        });
        return better.length >= (request.min ?? 1) ? better.slice(0, request.max ?? 1).map(option => option.id) : undefined;
    }
    if (/\bany number of\b.*\bput them in(?:to)? your hand\b/i.test((request.source?.abilityText ?? '').replace(/\s+/g, ' ')) && !request.min && (request.max ?? 1) > 1) {
        return options.slice(0, request.max).map(option => option.id);
    }
    if (options.every(option => option.card?.ownerId === request.playerId)) {
        const own = chooseOwnCards(request, options.map(option => option.card), players[request.playerId]);
        if (own) return own.map(card => card.instanceId);
    }
    const good = isGoodFor(effect);
    if (good === undefined || !options.every(option => option.card?.zone === 'Play')) return undefined;
    const { mine, maxTotalStrength } = effect.target?.filter ?? {};
    if (!good && mine && effect.target.count === 'any') { // Royal Tantrum: a card for each, so only what costs less than a card is worth
        return options.filter(option => option.card!.cost <= 2).map(option => option.id);
    }
    const ranked = options
        .map(({ id, card }) => ({ id, gain: gain(card, effect, good, card!.ownerId === request.playerId) / (maxTotalStrength ? (card!.strength ?? 0) + 1 : 1) }))
        .sort((a, b) => b.gain - a.gain);
    const price = !good && mine; // only its own can be chosen: what the rest of the ability costs
    const least = Math.max(request.min ?? (request.optional ? 0 : 1), price ? 1 : 0);
    const most = Math.max(request.max ?? 1, least);
    const wanted = ranked.filter(option => option.gain > 0).slice(0, most);
    return (wanted.length < least ? ranked.slice(0, least) : wanted).map(option => option.id);
}
