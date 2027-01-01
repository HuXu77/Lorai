/**
 * Card Play Helpers
 * 
 * Pure functions for card playing validation and cost calculations.
 * Uses loose typing for runtime card state compatibility.
 */

import type { TurnManager } from '../actions';
import type { CardInstance } from '../models';
import { matchesFilter } from '../abilities/card-filter';
import { gateOpen } from '../conditions';
import { alternativeCost } from '../game-actions/alternative-cost';
import { inkDrops } from '../effects/ink-drops';
import { payableInk } from '../game-actions/pay-ink';
import type { Payment } from '../game-actions/pay-ink';

export interface PlayValidation {
    valid: boolean;
    reason?: string;
}

export interface SingerValidationCandidate {
    id: string;
    card?: any;
    singingValue: number;
}

interface BasePlayValidationOptions {
    phase: string;
    /** An effect plays the card, which it can do in any phase and from any zone. */
    byEffect?: boolean;
    activeEffects?: any[];
    /** An effect lets this card be played from the discard. */
    fromDiscard?: boolean;
}

export type PlayCardValidationOptions = BasePlayValidationOptions & (
    | {
        mode: 'normal';
        effectiveCost: number;
    }
    | {
        mode: 'shift';
        shiftTarget?: any;
        shiftEffect?: any;
        effectiveCost: number;
        /** Without paying anything, cards to discard included. */
        free?: boolean;
    }
    | {
        mode: 'sing';
        singers: SingerValidationCandidate[];
        requiredSingingValue: number;
    }
);

/**
 * Validate a complete card-play attempt without mutating game state.
 *
 * Cost modification, Shift-cost modification, and singing-value calculation are
 * supplied as values because those belong to the ability system. This predicate owns
 * the verdict only: phase, hand membership, restrictions, mode-specific legality,
 * and affordability. Callers may safely run it before exerting ink/singers, consuming
 * one-use reductions, moving cards, or registering abilities.
 */
export function canPlayCard(
    player: any,
    card: any | undefined,
    options: PlayCardValidationOptions
): PlayValidation {
    if (options.phase !== 'Main' && !options.byEffect) {
        return {
            valid: false,
            reason: `Cards can only be played during Main Phase. Current: ${options.phase}`,
        };
    }

    if (!card || !(options.byEffect || options.fromDiscard || player.hand?.some((candidate: any) => candidate.instanceId === card.instanceId))) {
        return { valid: false, reason: 'Card not found in hand' };
    }

    if (isPlayRestricted(player, card, options.activeEffects || [])) {
        return { valid: false, reason: 'Cannot play actions due to restriction' };
    }

    if (options.mode === 'normal') {
        return canAffordCard(options.effectiveCost, payableInk(player));
    }

    if (options.mode === 'shift') {
        if (!options.shiftTarget) {
            return { valid: false, reason: 'Shift target not found' };
        }

        const shiftCheck = canShift(card, options.shiftTarget, player.play);
        if (!shiftCheck.valid) return shiftCheck;

        if (!options.shiftEffect) {
            return { valid: false, reason: `${card.name} does not have a Shift variant keyword` };
        }

        const discard = options.free ? null : shiftDiscard(player, card);
        if (discard && discard.payable.length < discard.amount) {
            return { valid: false, reason: `Not enough cards to discard (need ${discard.amount}, have ${discard.payable.length})` };
        }

        const drops = options.free ? 0 : shiftDrops(card);
        if (inkDrops(player) < drops) {
            return { valid: false, reason: `Not enough ink drops (need ${drops}, have ${inkDrops(player)})` };
        }
        return canAffordCard(options.effectiveCost, payableInk(player) - drops);
    }

    if (!card.subtypes?.includes('Song')) {
        return { valid: false, reason: `${card.name} is not a Song` };
    }

    let totalSingingValue = 0;
    for (const singer of options.singers) {
        if (!singer.card) {
            return { valid: false, reason: `Singer ${singer.id} not found` };
        }
        if (!singer.card.ready) {
            return { valid: false, reason: `${singer.card.name} is exerted and cannot sing` };
        }
        if (singer.singingValue <= 0) {
            return {
                valid: false,
                reason: `${singer.card.name} cannot sing (value: ${singer.singingValue})`,
            };
        }
        totalSingingValue += singer.singingValue;
    }

    if (totalSingingValue < options.requiredSingingValue) {
        return {
            valid: false,
            reason: `Not enough singing value. Need ${options.requiredSingingValue}, have ${totalSingingValue}`,
        };
    }

    return { valid: true };
}

const CANT_PLAY: Record<string, string> = { action: 'cant_play_actions', item: 'cant_play_items' };

function isPlayRestricted(player: any, card: any, activeEffects: any[]): boolean {
    const restriction = CANT_PLAY[String(card.type).toLowerCase()];
    if (!restriction) return false;

    const restrictions = [...activeEffects, ...(player.restrictions || [])];
    return restrictions.some(effect => {
        if (effect.restrictionType !== restriction) return false;
        if (effect.targetPlayerIds?.includes(player.id)) return true;
        if (effect.target === 'opponent' && effect.sourcePlayerId) {
            return effect.sourcePlayerId !== player.id;
        }
        if (!effect.target && !effect.targetPlayerIds && !effect.sourcePlayerId) return true;
        if ((player.restrictions || []).includes(effect)) return true;
        return effect.target === 'all';
    });
}

/**
 * Check if a card can be played based on ink cost
 */
export function canAffordCard(
    cardCost: number,
    availableInk: number
): PlayValidation {
    if (availableInk < cardCost) {
        return {
            valid: false,
            reason: `Not enough ink (need ${cardCost}, have ${availableInk})`
        };
    }
    return { valid: true };
}

/**
 * "Shift: Discard a song card": how many cards it takes, and which cards in hand can pay it. Never
 * the card that is being played. Null when Shift costs ink.
 */
export function shiftDiscard(player: any, card: any): { amount: number; payable: any[] } | null {
    const discard = card.parsedEffects?.find((effect: any) => effect.discard && /shift$/.test(effect.keyword ?? ''))?.discard;
    if (!discard) return null;
    return {
        amount: discard.amount,
        payable: player.hand.filter((other: any) =>
            other.instanceId !== card.instanceId && matchesFilter(other, discard.filter)),
    };
}

/** "Shift Remove 2 ink drops": how many it takes, whatever is paid in ⬡. 0 for any other Shift. */
export const shiftDrops = (card: any): number =>
    card.parsedEffects?.find((effect: any) => effect.inkDrops && /shift$/.test(effect.keyword ?? ''))?.inkDrops ?? 0;

/** "Flotsam & Jetsam" counts as being named both Flotsam and Jetsam. */
const characterNames = (card: any): string[] => (card.name ?? '').split(' - ')[0].split(/ (?:&|'n') /);

/** Morph - Space Goo: "… as if this character had any name". Morph - Little Imitator: also for every Shift variant. */
const hasEffect = (card: any, type: string) =>
    !!card.parsedEffects?.some((ability: any) => ability.effects?.some((effect: any) => effect.type === type));
const takesAnyShift = (card: any) => hasEffect(card, 'wildcard_shift_target');
/** Turbo - Royal Hack: "This character also counts as being named King Candy for Shift." */
const shiftNames = (card: any): string[] => [...characterNames(card), ...(card.parsedEffects ?? [])
    .flatMap((ability: any) => ability.effects ?? [])
    .filter((effect: any) => effect.type === 'alternative_name' && effect.purpose === 'shift').map((effect: any) => effect.name)];
const isNamed = (card: any, names: string[]) =>
    takesAnyShift(card) || hasEffect(card, 'allow_shift_on_self') || shiftNames(card).some(name => names.includes(name));

/** The ability that lets a card be shifted right now, whichever variant it is. */
export const shiftAbility = (turnManager: TurnManager, player: any, card: any): any => card.parsedEffects?.find((ability: any) =>
    (ability.action === 'keyword_shift'
        || (ability.type === 'static' && typeof ability.keyword === 'string' && ability.keyword.endsWith('shift')))
    && gateOpen(ability.gate, { turnManager, player, card }));

/** The ink it takes to shift this card onto that one; Belle - Always Reading makes only the shift onto her cheaper. */
export function shiftCost(turnManager: TurnManager, player: any, card: any, onto?: any): number {
    const ability = shiftAbility(turnManager, player, card);
    return turnManager.abilitySystem.getModifiedShiftCost(card, player, ability?.amount ?? ability?.value ?? 0, onto);
}

/**
 * What it takes to shift this card and what it can go on, for the bots and the UI; null if it has no
 * Shift. `cost` is the lowest there is, `costOnto` that of one target.
 */
export function shiftOptions(turnManager: TurnManager, player: any, card: any) {
    if (!shiftAbility(turnManager, player, card)) return null;
    const alternative = alternativeCost(turnManager, player, card, 'shift');
    const costOnto = (target?: any) => alternative ? 0 : shiftCost(turnManager, player, card, target);
    const targets: CardInstance[] = player.play.filter((target: any) => canShift(card, target, player.play).valid);
    return {
        cost: targets.length ? Math.min(...targets.map(costOnto)) : costOnto(),
        costOnto,
        discard: shiftDiscard(player, card),
        drops: shiftDrops(card),
        targets,
    };
}

/** Can the player who has `payable` pay for this Shift onto that character? */
export const canPayShift = (
    { costOnto, discard, drops = 0 }: NonNullable<ReturnType<typeof shiftOptions>>, payable: Payment, onto: CardInstance,
): boolean => drops <= payable.drops && costOnto(onto) <= payable.ink + payable.drops - drops
    && (!discard || discard.payable.length >= discard.amount);

const hasShiftVariant = (card: any, variant: string) =>
    !!card.parsedEffects?.some((ability: any) => ability.keyword === variant);
export const isDuoShift = (card: any) => hasShiftVariant(card, 'duo_shift');

/**
 * Duo and Combo Shift go on top of two characters, one with each name on the card: those that can go
 * along with `target`. Empty for every other Shift.
 */
export function shiftPartners(card: any, target: any, inPlay: any[]): CardInstance[] {
    if (!isDuoShift(card) && !hasShiftVariant(card, 'combo_shift')) return [];
    const names = characterNames(card);
    return inPlay.filter(other => other !== target && names.some(name =>
        isNamed(target, [name]) && isNamed(other, names.filter(n => n !== name))));
}

/**
 * Check if a character can be shifted onto a target. `inPlay` is what the player has in play: Duo
 * Shift needs both of its characters there.
 */
export function canShift(
    shiftingCard: any,
    targetCard: any,
    inPlay: any[] = []
): PlayValidation {
    const keywords = shiftingCard.keywords || shiftingCard.baseKeywords || [];
    const lowerKeywords = new Set<string>(keywords.map((k: string) => (k || '').toLowerCase()));

    if (shiftingCard.parsedEffects) {
        for (const effect of shiftingCard.parsedEffects) {
            if (typeof effect.keyword === 'string' && effect.keyword.endsWith('shift')) {
                lowerKeywords.add(effect.keyword.toLowerCase().replace(/_/g, ' '));
            }
            if (typeof effect.type === 'string' && effect.type.endsWith('shift')) {
                lowerKeywords.add(effect.type.toLowerCase().replace(/_/g, ' '));
            }
            if (effect.effects && Array.isArray(effect.effects)) {
                for (const eff of effect.effects) {
                    if (typeof eff.type === 'string' && eff.type.endsWith('shift')) {
                        lowerKeywords.add(eff.type.toLowerCase().replace(/_/g, ' '));
                    }
                }
            }
        }
    }
    
    const hasKeyword = (search: string) => Array.from(lowerKeywords).some(k => k.includes(search));

    if (takesAnyShift(targetCard) && !hasKeyword('duo shift')) return { valid: true };

    if (hasKeyword('madrigal shift')) {
        if (!targetCard.subtypes?.includes('Madrigal')) {
            return { valid: false, reason: 'Target must be a Madrigal character' };
        }
        return { valid: true };
    }

    if (hasKeyword('potato shift')) {
        if (targetCard.name !== 'Potato' || targetCard.type !== 'Item') {
            return { valid: false, reason: 'Target must be an Item named Potato' };
        }
        return { valid: true };
    }

    if (hasKeyword('universal shift')) {
        if (targetCard.type !== 'Character') {
            return { valid: false, reason: 'Target must be a character' };
        }
        return { valid: true };
    }

    if (hasKeyword('combo shift') || hasKeyword('duo shift')) {
        const names = characterNames(shiftingCard);
        if (!isNamed(targetCard, names)) {
            return { valid: false, reason: `Target must be named ${names.join(' or ')}` };
        }
        if (hasKeyword('duo shift') && !shiftPartners(shiftingCard, targetCard, inPlay).length) {
            return { valid: false, reason: `You need characters named ${names.join(' and ')} in play` };
        }
        return { valid: true };
    }

    if (hasKeyword('floodborn shift')) {
        if (!targetCard.subtypes?.includes('Floodborn')) {
            return { valid: false, reason: 'Target must be a Floodborn character' };
        }
        return { valid: true };
    }

    if (hasKeyword('puppy shift')) {
        if (!targetCard.subtypes?.includes('Puppy')) {
            return { valid: false, reason: 'Target must be a Puppy character' };
        }
        return { valid: true };
    }

    if (hasKeyword('temporary red panda shift')) {
        if (!targetCard.subtypes?.includes('Red Panda')) {
            return { valid: false, reason: 'Target must be a Red Panda character' };
        }
        return { valid: true };
    }

    // Default shift
    if (!isNamed(targetCard, characterNames(shiftingCard))) {
        return { valid: false, reason: 'Cards must share the same character name to Shift' };
    }

    return { valid: true };
}

/**
 * Get the Shift cost for a card (if it has Shift keyword)
 */
export function getShiftCost(card: any): number | null {
    const keywords = card.keywords || card.baseKeywords || [];

    for (const keyword of keywords) {
        if (typeof keyword === 'string') {
            const match = keyword.match(/(?:madrigal |potato |combo |duo )?shift\s+(\d+)/i);
            if (match) {
                return parseInt(match[1]);
            }
        }
    }

    return null;
}

const singTogether = (song: any): any => song.parsedEffects?.find((effect: any) =>
    effect.action === 'keyword_sing_together' || effect.keyword === 'sing_together'
    || (effect.type === 'static' && effect.effects?.some((nested: any) => nested.type === 'sing_together')));
export const isSingTogether = (song: any): boolean => !!singTogether(song) || !!song.keywordAbilities?.includes('Sing Together');

/** What the singers' costs must add up to: the song's printed cost, whatever it costs to pay for now (rules 4.3.5 and 5.4.4.2). */
export function singingRequirement(song: any): number {
    const together = singTogether(song);
    return together?.amount || together?.value || (song.baseCost ?? song.cost ?? 0);
}

/** The characters that could sing something now: ready, dry and allowed to. */
export const eligibleSingers = (turnManager: TurnManager, player: any): CardInstance[] => player.play.filter((c: CardInstance) =>
    c.type === 'Character' && c.ready && c.turnPlayed < turnManager.game.state.turnCount && !turnManager.abilitySystem.isRestricted('sing', c));

/** Those who can sing this song by themselves. */
export const soloSingers = (turnManager: TurnManager, player: any, song: any): CardInstance[] => eligibleSingers(turnManager, player).filter(singer =>
    turnManager.getSingingValue(singer) >= singingRequirement(song) && !turnManager.abilitySystem.isRestricted('sing_alone', singer));

/**
 * Check if a song can be sung by a character
 * 
 * @param songCost - Cost of the song
 * @param singer - The character attempting to sing
 * @param getSingValue - Function to get the sing value of a character
 */
export function canSingSong(
    songCost: number,
    singer: any,
    getSingValue: (card: any) => number
): PlayValidation {
    const singerValue = getSingValue(singer);

    if (singerValue < songCost) {
        return {
            valid: false,
            reason: `Singer cost (${singerValue}) is less than song cost (${songCost})`
        };
    }

    // Singer must not be exerted
    const isExerted = singer.exerted === true || singer.ready === false;
    if (isExerted) {
        return { valid: false, reason: 'Singer is already exerted' };
    }

    // Check "can't sing" restrictions
    if (singer.cantSing) {
        return { valid: false, reason: 'Character cannot sing songs' };
    }

    return { valid: true };
}
