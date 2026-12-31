import { GameEvent } from '../abilities/events';
import { ZoneType } from '../models';
import { moveCardToZone } from '../state';

/** Put these cards of a player's deck into their discard, all at once. `by`: the player who does it. */
export async function millCards(turnManager: any, owner: any, cards: any[], by: any = owner): Promise<void> {
    for (const card of cards) {
        moveCardToZone(owner, card, ZoneType.Discard);
        turnManager.trackZoneChange?.(card, 'deck', 'discard');
    }
    if (cards.length === 0) return;
    await turnManager.abilitySystem?.emitEvent(GameEvent.CARDS_MILLED, {
        event: GameEvent.CARDS_MILLED, timestamp: Date.now(), player: by, owner, milled: cards,
    });
}
