/**
 * Move-to-location Handler
 *
 * The single sanctioned way to move a character to a location, and the one place
 * `CARD_MOVED_TO_LOCATION` is emitted (APP-614). Before this, the move was a bare
 * `character.locationId = …` at three sites (the player Move action, and two effect handlers),
 * none of which emitted — so the five "when this character moves to a location" cards
 * (Peter Pan, Cubby, Sugar Rush Speedway, Graveyard of Christmas Future, …) were silently dead.
 *
 * The event carries what the triggers gate on (see event-bus.ts):
 *   - `destinationLocation` — the location moved to. Sugar Rush ("move a character HERE")
 *     gates on `destination: 'self'`, i.e. it IS the destination; Peter Pan reads its ◊.
 *   - `sourceType` — 'location' if the character came from another location, else 'play'.
 *     Sugar Rush requires 'location' ("from a location").
 */

import { CardInstance } from '../models';
import { GameEvent } from '../abilities/events';
import type { TurnManager } from '../actions';

/**
 * Set `character.locationId` to `location` and emit `CARD_MOVED_TO_LOCATION`. The caller owns
 * cost/legality (this is the mutation + event only), mirroring the other centralized movers.
 */
export async function moveCharacterToLocation(
    turnManager: TurnManager,
    character: CardInstance,
    location: CardInstance
): Promise<void> {
    const fromLocationId = character.locationId;
    character.locationId = location.instanceId;

    if (turnManager?.abilitySystem?.emitEvent) {
        await turnManager.abilitySystem.emitEvent(GameEvent.CARD_MOVED_TO_LOCATION, {
            event: GameEvent.CARD_MOVED_TO_LOCATION,
            card: character,
            sourceCard: character,
            player: turnManager.game.getPlayer(character.ownerId),
            destinationLocation: location,
            fromLocationId,
            // A character already at a location moved between locations; otherwise it came from
            // the play area. Sugar Rush only fires on the "from a location" case.
            sourceType: fromLocationId ? 'location' : 'play',
            timestamp: Date.now(),
        });
    }
}

/** A shifted character is where the character under it was. That is not a move, so nothing is emitted. */
export function keepLocationOnShift(card: CardInstance, shiftedOnto: CardInstance): void {
    card.locationId = shiftedOnto.locationId;
}
