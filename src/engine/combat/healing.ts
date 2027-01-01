/**
 * Healing Handler
 *
 * The single sanctioned way to remove damage from a character (architecture-review §7-class
 * de-duplication, APP-614). Before this, "heal" was hand-rolled at eight separate sites
 * (`resolve.ts` ×5, `executor.ts`, `damage-family.ts` ×2), each doing its own
 * `card.damage -= n` with slightly different clamping. Because there was no single place a
 * heal passed through, the `CARD_HEALED` event had nowhere to be emitted from — so the six
 * cards that listen for "whenever one of your characters is healed" (Rapunzel - Gifted Artist,
 * …) were silently dead. Same shape as the §6 zone bug: the state changed, but the surrounding
 * resolution (here, the trigger) never fired.
 *
 * Route every heal through {@link healCharacter}. It clamps, mutates once, and emits
 * `CARD_HEALED` exactly when damage actually came off — so a "heal 0" (no damage present) does
 * NOT fire the trigger, matching the rules ("healed" means damage was removed).
 */

import { CardInstance } from '../models';
import { GameEvent } from '../abilities/events';
import type { TurnManager } from '../actions';

/**
 * Remove up to `amount` damage from `card`, emitting `CARD_HEALED` if any was removed.
 *
 * The event context mirrors `CARD_BANISHED` (see banishment.ts): the healed card is both the
 * subject and its own `sourceCard`, and `player` is the card's owner — so a `{ mine: true }`
 * trigger filter ("one of YOUR characters is healed") resolves correctly, exactly as the
 * banish-side listeners do.
 *
 * @param byPlayerId the player whose effect removes it ("if YOU removed damage…").
 * @returns the amount of damage actually removed (0 if the card had none).
 */
export async function healCharacter(
    turnManager: TurnManager,
    card: CardInstance,
    amount: number,
    byPlayerId?: string
): Promise<number> {
    const before = card.damage || 0;
    const healed = Math.max(0, Math.min(before, amount || 0));
    if (healed <= 0 || turnManager?.abilitySystem?.damageStays?.()) return 0;

    card.damage = before - healed;

    // Emit only when damage was genuinely removed. `card_healed` is a real trigger for 6 cards;
    // firing it on a no-op heal would make those abilities trigger off nothing. `turnManager`
    // is optional-chained so bare-mock executors (no ability system) still heal, just silently.
    if (turnManager?.abilitySystem?.emitEvent) {
        await turnManager.abilitySystem.emitEvent(GameEvent.CARD_HEALED, {
            event: GameEvent.CARD_HEALED,
            card,
            sourceCard: card,
            player: turnManager.game.getPlayer(card.ownerId),
            amountHealed: healed,
            byPlayerId,
            timestamp: Date.now(),
        });
    }

    return healed;
}
