import type { Bot } from './models';
import type { TurnManager } from '../engine/actions';
import { ActionType, GameAction } from '../engine/models';
import { remainingDuties } from '../engine/game-actions/must-act';

const MAX_ACTIONS = 50;

/**
 * Plays the turn of the bot whose turn it is, to the end: when the bot goes on for too long, or an
 * action fails, its turn is ended for it. If a character must still quest or challenge, it does so first.
 * `onAction` is called after every action the engine accepted. Returns how many there were.
 */
export async function playBotTurn(
    turnManager: TurnManager,
    bot: Pick<Bot, 'decideAction'>,
    onAction: (action: GameAction) => void | Promise<void> = () => {},
): Promise<number> {
    const playerId = turnManager.game.state.turnPlayerId;
    const isActing = () => !turnManager.game.state.winnerId && turnManager.game.state.turnPlayerId === playerId;
    let count = 0;
    const act = async (choose: () => GameAction | Promise<GameAction>): Promise<boolean> => {
        try {
            const action = await choose();
            if (!await turnManager.resolveAction(action)) return false;
            count++;
            await onAction(action);
            return true;
        } catch (error) {
            turnManager.logger.error('[Bot] Error during an action', error);
            return false;
        }
    };

    while (isActing() && count < MAX_ACTIONS && await act(() => bot.decideAction(turnManager.game.state)));

    // Doing a duty exerts the character, so this ends; the limit is for one that keeps being readied.
    for (let i = 0; i < MAX_ACTIONS && isActing() && remainingDuties(turnManager, playerId).length > 0; i++) {
        const { card, action: duty } = remainingDuties(turnManager, playerId)[0];
        const type = duty === 'quest' ? ActionType.Quest : ActionType.Challenge;
        await act(() => turnManager.getValidActions(playerId).find(a => a.type === type && a.cardId === card.instanceId)!);
    }
    if (isActing()) await act(() => ({ type: ActionType.PassTurn, playerId }));
    return count;
}
