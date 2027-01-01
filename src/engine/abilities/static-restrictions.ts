/**
 * What a continuous ("static") effect forbids.
 *
 * The parser spells these many ways (`restriction` + `restriction`/`restrictionType`, or a bare
 * effect type). This is the one table that says what each spelling means, so the places that enforce
 * a rule only ask `abilitySystem.isRestricted(action, …)`. Whether the effect applies right now (its
 * gate, its conditions, its target) is decided there, once for all of them.
 */
import type { GameState } from '../models';
import type { AbilitySystemManager } from './ability-system';
import { matchesFilter } from './card-filter';

export type RestrictedAction =
    | 'quest' | 'challenge' | 'challenge_after_another' | 'be_challenged' | 'sing' | 'sing_alone' | 'play' | 'be_dealt_damage'
    /** Asked only for the damage of a challenge; effects still damage it. */
    | 'be_dealt_challenge_damage'
    /** By anything, during a challenge it started. */
    | 'be_dealt_damage_while_challenging'
    /** Ready during its player's ready phase. */
    | 'ready'
    /** Be readied by an effect. */
    | 'be_readied'
    /** Enter play ready: when forbidden, it enters exerted. */
    | 'enter_play_ready'
    // The rest are asked about a player, not a card.
    | 'enter_inkwell_ready' | 'gain_lore' | 'lose_lore'
    /** Because of an effect; paying a cost is not one. Ask through effects/discard.ts. */
    | 'discard';

const FORBIDS: Record<string, RestrictedAction[]> = {
    cant_quest: ['quest'],
    cant_challenge: ['challenge'],
    cant_challenge_or_quest: ['challenge', 'quest'],
    one_challenger_per_turn: ['challenge_after_another'],
    cant_be_challenged: ['be_challenged'],
    cant_be_challenged_by: ['be_challenged'],
    cant_be_challenged_by_subtype: ['be_challenged'],
    cant_challenge_target: ['be_challenged'],
    cant_challenge_yours: ['be_challenged'],
    jafars_locations_cant_be_challenged: ['be_challenged'],
    cant_sing: ['sing'],
    cant_sing_alone: ['sing_alone'],
    cant_exert_to_sing: ['sing'],
    cant_ready: ['ready'],
    cant_ready_at_all: ['ready', 'be_readied'], // "can't ready", not only "at the start of …"
    conditional_cant_ready: ['ready'],
    cant_be_dealt_damage: ['be_dealt_damage'],
    no_damage_from_challenges: ['be_dealt_challenge_damage'],
    no_damage_while_challenging: ['be_dealt_damage_while_challenging'],
    cant_play_actions: ['play'],
    cant_play_unless: ['play'],
    cant_gain_lore: ['gain_lore'],
    cant_lose_lore: ['lose_lore'],
    enter_exerted: ['enter_inkwell_ready'],
    enter_play_exerted: ['enter_play_ready'],
    // "If an effect would cause you to discard one or more cards, you don't discard."
    prevent_discard: ['discard'],
};

const nameOf = (effect: any): string | undefined => {
    if (['restriction', 'inkwell_restriction'].includes(effect?.type)) return effect.restriction ?? effect.restrictionType;
    if (effect?.type === 'protection') return effect.protectionType; // Kronk - Laid Back
    if (effect?.type === 'prevention' && effect.preventionType === 'discard') return 'prevent_discard'; // Magica De Spell
    return effect?.type;
};

/** A one-shot ("for the rest of this turn") carries its own duration; it is not continuous. */
const isContinuous = (effect: any) =>
    [undefined, 'permanent', 'while_condition', 'turn_start'].includes(effect?.duration);

/**
 * The actions an effect forbids for as long as its card is in play. Empty for a one-shot, and for
 * an "unless …" nobody understood: applying that one would forbid the action for good. "Unless you
 * pay 1 ⬡" doesn't forbid it either, but sets a price: see pricedActions.
 */
export function forbiddenActions(effect: any): RestrictedAction[] {
    if (effect?.unlessPay || !isContinuous(effect) || (effect?.unless && !effect.condition)) return [];
    return FORBIDS[nameOf(effect) ?? ''] ?? [];
}

/** The actions this effect asks `effect.unlessPay` ink for, each time. */
export const pricedActions = (effect: any): RestrictedAction[] => effect?.unlessPay ? FORBIDS[nameOf(effect) ?? ''] ?? [] : [];

export type RequiredAction = 'quest' | 'challenge';

/**
 * Keywords that forbid one of questing and challenging and demand the other ("must … if able"). Their
 * enforcement is in game-actions/must-act.ts, quest-action.ts and combat/challenge.ts, which only read this.
 */
export const KEYWORD_RULES: Record<string, { cant: RequiredAction; must: RequiredAction }> = {
    Reckless: { cant: 'quest', must: 'challenge' },
    Adventurous: { cant: 'challenge', must: 'quest' },
};

/** The keywords of KEYWORD_RULES this character has right now. */
export function keywordRules(abilitySystem: AbilitySystemManager, card: any): string[] {
    return Object.keys(KEYWORD_RULES).filter(name => abilitySystem.hasKeyword(card, name)
        // Set by the legacy keyword effect (effects/resolve.ts)
        || (name === 'Reckless' && card.meta?.hasReckless && !abilitySystem.getLostKeywords(card).includes('reckless')));
}

/** What an effect on a character demands of it: "must quest during their next turn if able". */
export function requiredAction(effect: any): RequiredAction | undefined {
    return ({ must_challenge: 'challenge', force_quest: 'quest' } as Record<string, RequiredAction>)[nameOf(effect) ?? ''];
}

/**
 * Does an effect with a duration apply to this card yet? "During their next turn", said of a character
 * whose turn it is now, is about the turn after this one.
 */
export function isInForce(state: GameState, effect: any, card: any): boolean {
    return effect.duration !== 'next_turn' || effect.addedOnTurn !== state.turnCount || card.ownerId !== state.turnPlayerId;
}

/** Does an effect with a duration, kept on the game by card, forbid this character to do something? */
export function isForbiddenByActiveEffect(state: GameState, action: RestrictedAction, card: any, applies = (_effect: any) => true): boolean {
    const isAmong = ({ includesLater, sourcePlayerId }: any) => includesLater === 'all' || (includesLater === 'mine' && card.ownerId === sourcePlayerId);
    return (state.activeEffects as any[]).some(effect => (isAmong(effect) || effect.targetCardIds?.includes(card.instanceId))
        && forbiddenActions({ ...effect, duration: undefined }).includes(action) && isInForce(state, effect, card) && applies(effect));
}

/** "Takes no damage while challenging this turn", and it is challenging. */
export const isUnharmedNow = (state: GameState, card: any): boolean =>
    state.challenge?.attackerId === card.instanceId && isForbiddenByActiveEffect(state, 'be_dealt_damage_while_challenging', card);

/** "Characters with cost 3 or less can't challenge this character": is this challenger one of them? */
export function restrictsChallenger(effect: any, challenger: any): boolean {
    const { challengerSubtype, stat, minStat } = effect.params ?? {};
    if (!effect.sourceFilter && !challengerSubtype && minStat === undefined) return true;
    if (!challenger) return false;
    if (effect.sourceFilter && !matchesFilter(challenger, effect.sourceFilter)) return false;
    if (challengerSubtype && !matchesFilter(challenger,
        challengerSubtype === 'damaged' ? { damaged: true } : { subtype: challengerSubtype })) return false;
    return minStat === undefined || (challenger[stat] ?? 0) >= minStat;
}

/** Does an effect let a character challenge ready characters, and this one in particular? */
export function allowsChallengingReady(effect: any, target?: any): boolean {
    if (!isContinuous(effect) || !['grant_ability', 'ability_grant'].includes(effect?.type)) return false;
    if (['can_challenge_ready', 'challenge_ready_characters'].includes(effect.ability)) {
        return !effect.defenderFilter || !target || matchesFilter(target, effect.defenderFilter);
    }
    return effect.ability === 'can_challenge_ready_damaged' && (!target || (target.damage ?? 0) > 0);
}
