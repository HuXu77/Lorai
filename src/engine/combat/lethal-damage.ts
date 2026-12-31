/**
 * Lethal damage without a new hit
 *
 * A character or location is banished whenever its damage is at least its willpower, however that
 * came about. `checkBanishment` covers the card that was just damaged. This covers the rest: the
 * willpower went down, because a "while here" location left play, another card's bonus did, or a
 * "this turn" bonus ended.
 *
 * It is not checked inside `recalculateEffects`, which runs halfway through abilities and resets
 * every stat before reapplying the bonuses. It is checked once nothing is resolving any more (see
 * `whileResolving`), and by passTurn/startTurn where an effect's duration ends.
 */
import { CardInstance, CardType } from '../models';
import type { TurnManager } from '../actions';
import { announceBanish, putBanishedCard } from './banishment';

function lethallyDamaged(turnManager: TurnManager): CardInstance[] {
    return Object.values(turnManager.game.state.players).flatMap(player => player.play).filter(card =>
        (card.type === CardType.Character || card.type === CardType.Location)
        && typeof card.willpower === 'number' && (card.damage || 0) >= card.willpower);
}

/**
 * Banish every card whose damage is lethal. Cards that are lethal together leave together, and one
 * leaving can make others lethal, so this repeats until none are; only then do their triggers
 * resolve, which can start it again. Each round takes a card out of play, so it ends.
 *
 * Everything up to the first trigger happens before this returns its promise.
 */
export async function banishLethallyDamaged(turnManager: TurnManager): Promise<void> {
    for (;;) {
        const banished: CardInstance[] = [];
        for (;;) {
            turnManager.recalculateEffects();
            const lethal = lethallyDamaged(turnManager);
            if (!lethal.length) break;
            for (const card of lethal) putBanishedCard(turnManager, turnManager.game.getPlayer(card.ownerId), card);
            banished.push(...lethal);
        }
        if (!banished.length) return;
        for (const card of banished) await announceBanish(turnManager, turnManager.game.getPlayer(card.ownerId), card);
    }
}

/** How many actions and abilities are being resolved, one inside another or side by side. */
const resolving = new WeakMap<object, number>();

/**
 * Run (part of) an action or ability. When the outermost one is done, cards left with lethal damage
 * are banished. Not before: a challenge banishes its own two characters, and an ability may still
 * take the damage off again. An action that returns false was refused and changed nothing.
 */
export async function whileResolving<T>(turnManager: TurnManager, resolve: () => Promise<T>): Promise<T> {
    const change = (by: number) => {
        const count = (resolving.get(turnManager) ?? 0) + by;
        resolving.set(turnManager, count);
        return count;
    };
    change(1);
    try {
        const result = await resolve();
        // Tests run the ability system on a bare mock, which has no board to look at.
        const isMock = !(turnManager as Partial<TurnManager>).recalculateEffects || !turnManager.game?.state?.players;
        // Still counted while banishing, so that the abilities this triggers don't start it again.
        if (result !== false && resolving.get(turnManager) === 1 && !isMock) await banishLethallyDamaged(turnManager);
        return result;
    } finally {
        change(-1);
    }
}
