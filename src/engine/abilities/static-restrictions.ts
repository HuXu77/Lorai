/**
 * What a continuous ("static") effect forbids.
 *
 * The parser spells these many ways (`restriction` + `restriction`/`restrictionType`, or a bare
 * effect type). This is the one table that says what each spelling means, so the places that enforce
 * a rule only ask `abilitySystem.isRestricted(action, …)`. Whether the effect applies right now (its
 * gate, its conditions, its target) is decided there, once for all of them.
 */
import { matchesFilter } from './card-filter';

export type RestrictedAction =
    | 'quest' | 'challenge' | 'be_challenged' | 'sing' | 'play' | 'be_dealt_damage'
    /** Ready during its player's ready phase. */
    | 'ready'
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
    cant_be_challenged: ['be_challenged'],
    cant_be_challenged_by: ['be_challenged'],
    cant_be_challenged_by_subtype: ['be_challenged'],
    cant_challenge_target: ['be_challenged'],
    cant_challenge_yours: ['be_challenged'],
    jafars_locations_cant_be_challenged: ['be_challenged'],
    cant_sing: ['sing'],
    cant_exert_to_sing: ['sing'],
    cant_ready: ['ready'],
    conditional_cant_ready: ['ready'],
    cant_be_dealt_damage: ['be_dealt_damage'],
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
 * an "unless …" nobody understood: applying that one would forbid the action for good.
 */
export function forbiddenActions(effect: any): RestrictedAction[] {
    if (!isContinuous(effect) || (effect?.unless && !effect.condition)) return [];
    return FORBIDS[nameOf(effect) ?? ''] ?? [];
}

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
    if (['can_challenge_ready', 'challenge_ready_characters'].includes(effect.ability)) return true;
    return effect.ability === 'can_challenge_ready_damaged' && (!target || (target.damage ?? 0) > 0);
}
