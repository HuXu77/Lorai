import { CardInstance } from '../models';
import type { TurnManager } from '../actions';

/**
 * An effect deals `amount` damage to each of `targets`: Resist and prevention apply, the damage
 * events fire, and those it was lethal for are banished. Every target is dealt its damage first,
 * because it is dealt at the same time.
 *
 * Adding to `card.damage` directly skips all of that. Only moving damage counters, or entering play
 * with some, may do so: neither is dealing damage.
 *
 * @returns the damage dealt in all, after Resist and prevention.
 */
export async function dealDamage(
    turnManager: TurnManager,
    targets: CardInstance[],
    amount: number | ((target: CardInstance) => number),
    source?: CardInstance
): Promise<number> {
    const ownerOf = (card: CardInstance) => turnManager.game.getPlayer(card.ownerId);
    const damageable = targets.filter(card => card.willpower !== undefined); // not items
    let dealt = 0;
    for (const card of damageable) {
        const each = typeof amount === 'number' ? amount : amount(card);
        dealt += turnManager.applyDamage(ownerOf(card), card, each, source?.instanceId);
    }
    for (const card of damageable) {
        // A trigger may have banished it already, which takes its damage off
        await turnManager.checkBanishment(ownerOf(card), card, source);
    }
    return dealt;
}
