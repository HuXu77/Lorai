
import { TurnManager } from '../actions';
import { PlayerState } from '../state';
import { CardInstance, ZoneType } from '../models';
import { recordPaidMove } from '../conditions';
import { moveCharacterToLocation } from './move-to-location';

/** Why this character can't move to this location now, or null: for the engine, the bots and the UI. */
export function moveProblem(turnManager: TurnManager, player: PlayerState, character: CardInstance, location: CardInstance): string | null {
    if (character.type !== 'Character') return 'only characters move';
    if (location.type !== 'Location') return 'not a location';
    if (character.locationId === location.instanceId) return 'already there';
    const cost = turnManager.abilitySystem.getModifiedMoveCost(character, location);
    return cost > player.inkwell.filter(c => c.ready).length ? `costs ${cost} ⬡` : null;
}

/**
 * Execute Move Action
 * Moves a character to a location by paying the move cost
 */
export async function executeMove(
    turnManager: TurnManager,
    player: PlayerState,
    characterId: string,
    locationId: string
): Promise<boolean> {
    const character = player.play.find(c => c.instanceId === characterId);
    const location = player.play.find(c => c.instanceId === locationId);

    if (!character || !location) {
        turnManager.logger.warn(`Invalid move target or source: Character ${characterId}, Location ${locationId}`);
        return false;
    }
    const problem = moveProblem(turnManager, player, character, location);
    if (problem) {
        turnManager.logger.warn(`${character.name} can't move to ${location.name}: ${problem}`);
        return false;
    }
    const moveCost = turnManager.abilitySystem.getModifiedMoveCost(character, location);

    // Pay cost (Exert ink)
    let costPaid = 0;
    for (const ink of player.inkwell) {
        if (ink.ready && costPaid < moveCost) {
            ink.ready = false;
            costPaid++;
        }
    }

    if (location.moveCost) recordPaidMove(turnManager, character);

    // Move character (the one sanctioned path, so CARD_MOVED_TO_LOCATION fires for the
    // "when this character moves to a location" triggers).
    await moveCharacterToLocation(turnManager, character, location);

    turnManager.logger.action(player.name, `Moves ${character.name} to ${location.name} (Cost: ${moveCost}⬡)`);

    return true;
}
