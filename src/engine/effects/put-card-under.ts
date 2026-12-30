/**
 * Put-card-under Handler
 *
 * The single sanctioned way to place a card underneath a host card (Boost, "put a card under
 * …"), and the one place `CARD_PUT_UNDER` is emitted (APP-614). Before this, the push was
 * hand-rolled at five sites, none emitting — so the "whenever you put a card under …" cards
 * (Webby's Diary, Cheshire Cat, Little John, Simba, Mulan, …) were silently dead.
 *
 * It also cures a §6-class dual source of truth: cards-under lived in BOTH `host.cardsUnder`
 * and `host.meta.cardsUnder`, written at different sites, and readers were split (some checked
 * only one). This helper adopts whichever already exists and then points BOTH at the SAME array
 * reference, so the two representations can never diverge again.
 *
 * The event's subject is the HOST — "this character" in the triggers refers to the card the
 * card is placed under — so `card`/`sourceCard`/`destinationCard` are all the host, and the
 * placed card rides along as `underCard`.
 */

import { CardInstance } from '../models';
import { takeCardToPutUnder } from '../state';
import { GameEvent } from '../abilities/events';
import type { TurnManager } from '../actions';

/**
 * Place `card` under `host`, keeping `host.cardsUnder` and `host.meta.cardsUnder` in lockstep
 * (same array), and emit `CARD_PUT_UNDER`.
 *
 * @param opts.facedown default true (Boost places facedown); pass false for a face-up placement.
 */
export async function putCardUnder(
    turnManager: TurnManager,
    host: any,
    card: CardInstance,
    opts?: { facedown?: boolean }
): Promise<void> {
    if (!host.meta) host.meta = {};
    // Adopt an existing array from either representation so nothing already placed is lost,
    // then make both names the SAME reference (the dual-source-of-truth cure).
    if (!host.meta.cardsUnder) host.meta.cardsUnder = host.cardsUnder || [];
    host.cardsUnder = host.meta.cardsUnder;

    // The host may have left play since the effect began. Nothing goes under it then, and the
    // card stays where it is.
    const players: any[] = Object.values(turnManager?.game?.state?.players ?? {});
    if (players.length > 0 && !players.some(p => p.play?.some((c: any) => c.instanceId === host.instanceId))) return;

    takeCardToPutUnder(turnManager?.game?.getPlayer?.(card.ownerId), card);
    host.meta.cardsUnder.push(card);
    (card as any).facedown = opts?.facedown !== false;

    if (turnManager?.abilitySystem?.emitEvent) {
        await turnManager.abilitySystem.emitEvent(GameEvent.CARD_PUT_UNDER, {
            event: GameEvent.CARD_PUT_UNDER,
            card: host,            // "this character" = the host
            sourceCard: host,
            destinationCard: host,
            underCard: card,
            player: turnManager.game.getPlayer(host.ownerId),
            timestamp: Date.now(),
        });
    }
}
