/**
 * Return-to-hand Handler
 *
 * The single sanctioned way to return an EXISTING card to its owner's hand as an effect
 * (a "bounce" from play, or a return from discard) — and the one place `CARD_RETURNED_TO_HAND`
 * is emitted (APP-614). Before this, return-to-hand was hand-rolled at ~10 sites across five
 * files, so the event had nowhere to fire from and three cards were silently dead:
 *   - Merlin - Shapeshifter   ("…your other characters is returned to your hand FROM PLAY")
 *   - Maleficent's Staff      ("…opponents' … returned to their hand from play")
 *   - Fix-It Felix Jr.        ("…return a Racer card FROM YOUR DISCARD to your hand")
 *
 * The two flavours are distinguished by `fromZone`, which the parser puts on the trigger
 * filter and the event bus now honours. So the emit MUST carry the zone the card came from.
 *
 * ⚠️ A draw or search (deck → hand) is NOT a "return to hand" and must not fire this trigger.
 * `returnCardToHand` captures the card's zone BEFORE the move and only emits when it came from
 * play or discard — never deck. That makes it safe even if a deck→hand site were routed here by
 * mistake (it simply won't emit).
 */

import { CardInstance, ZoneType } from '../models';
import { moveCardToZone } from '../state';
import { GameEvent } from '../abilities/events';
import type { TurnManager } from '../actions';

/**
 * Move an existing `card` to `owner`'s hand, emitting `CARD_RETURNED_TO_HAND` when it came
 * from play or discard. Location reset (ready/damage) stays the caller's job, matching the
 * existing handlers — this owns only the move and the event.
 *
 * @returns true if the move emitted the event (i.e. it was a genuine return, not a draw).
 */
export async function returnCardToHand(
    turnManager: TurnManager,
    owner: any,
    card: CardInstance
): Promise<boolean> {
    const fromZone = card.zone; // capture BEFORE the move
    moveCardToZone(owner, card, ZoneType.Hand);

    const from = fromZone === ZoneType.Play
        ? 'play'
        : fromZone === ZoneType.Discard
            ? 'discard'
            : undefined;

    // Only a bounce (from play) or a discard-return is a "return to hand". Deck → hand is a
    // draw/search and gets `undefined` here, so no trigger fires.
    if (!from) return false;

    if (turnManager?.abilitySystem?.emitEvent) {
        await turnManager.abilitySystem.emitEvent(GameEvent.CARD_RETURNED_TO_HAND, {
            event: GameEvent.CARD_RETURNED_TO_HAND,
            card,
            sourceCard: card,
            player: owner,
            fromZone: from,
            toZone: 'hand',
            timestamp: Date.now(),
        });
    }

    return true;
}
