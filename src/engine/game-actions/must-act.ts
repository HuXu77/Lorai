/**
 * What a player must still do before their turn can end: "must challenge if able" (Reckless) and
 * "must quest if able". The engine's passTurn, the bots (ai/valid-actions.ts) and the UI all ask here.
 *
 * "If able" is decided by the same checks the quest and the challenge themselves make, so whatever
 * is demanded here is an action the engine accepts: a player can always get out of it by taking it.
 */
import { CardInstance } from '../models';
import { isInForce, KEYWORD_RULES, keywordRules, RequiredAction, requiredAction } from '../abilities/static-restrictions';
import { challengeProblem } from '../combat/challenge';
import { questProblem } from './quest-action';
import type { TurnManager } from '../actions';

export interface Duty {
    card: CardInstance;
    action: RequiredAction;
    /** For the player: why the turn can't end yet. */
    reason: string;
}

/** The ready characters that must still quest or challenge this turn, and are able to. */
export function remainingDuties(turnManager: TurnManager, playerId: string): Duty[] {
    const { players, turnPlayerId, winnerId } = turnManager.game.state;
    if (winnerId || playerId !== turnPlayerId) return [];

    const opposing = Object.values(players).filter(p => p.id !== playerId).flatMap(p => p.play);
    // Nobody has to pay for it: a character that costs ink to quest with is not "able"
    const isAble = (card: CardInstance, action: RequiredAction) => !turnManager.abilitySystem.priceOf(action, card) && (action === 'quest'
        ? !questProblem(turnManager, card)
        : opposing.some(target => !challengeProblem(turnManager, card, target)));

    return players[playerId].play.filter(card => card.type === 'Character' && card.ready).flatMap(card => {
        const name = card.fullName || card.name;
        const keyword = keywordRules(turnManager.abilitySystem, card).find(k => isAble(card, KEYWORD_RULES[k].must));
        if (keyword) {
            const { must } = KEYWORD_RULES[keyword];
            return [{ card, action: must, reason: `${name} has ${keyword} and must ${must} before you can end your turn.` }];
        }
        const effect = turnManager.game.state.activeEffects.find(e => {
            const action = requiredAction(e);
            return action && e.targetCardIds?.includes(card.instanceId) && isInForce(turnManager.game.state, e, card) && isAble(card, action);
        });
        const action = effect && requiredAction(effect);
        return action ? [{ card, action, reason: `${name} must ${action} before you can end your turn.` }] : [];
    });
}

/** Why this player can't end their turn right now, or undefined if they can. */
export function passProblem(turnManager: TurnManager, playerId: string): string | undefined {
    return remainingDuties(turnManager, playerId)[0]?.reason;
}
