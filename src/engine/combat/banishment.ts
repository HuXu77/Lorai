/**
 * Banishment Handler
 * 
 * Handles card banishment logic including:
 * - Checking if cards should be banished (damage >= willpower)
 * - Moving cards to discard and resetting state
 * - Triggering on_banished and on_banish_other effects
 */

import { PlayerState, moveCardToZone } from '../state';
import { CardInstance, CardType, ZoneType } from '../models';
import { GameEvent } from '../abilities/events';
import type { TurnManager } from '../actions';

/**
 * Check if a card should be banished (damage >= willpower)
 * 
 * @param turnManager - The TurnManager instance
 * @param player - The player who owns the card
 * @param card - The card to check
 * @param banisher - Optional: The card that dealt damage (for triggers)
 * @param inChallenge - The damage was challenge damage. `banisher` alone does not say so: damage
 *   from an effect passes its source card too.
 */
export async function checkBanishment(
    turnManager: TurnManager,
    player: PlayerState,
    card: CardInstance,
    banisher?: CardInstance,
    inChallenge = false
): Promise<void> {
    if (card.damage >= (card.willpower ?? 0)) {
        if (inChallenge && banisher) {
            // Two DIFFERENT events, from the two sides of the same banish:
            //
            //   CHALLENGE_BANISH                 — "when this character banishes another"
            //                                      (subject = the banisher)
            //   CHARACTER_BANISHED_IN_CHALLENGE  — "when this character is banished in a
            //                                      challenge" (subject = the banished card)
            //
            // Only the first was ever emitted. The second is listened for by 19 cards
            // (Marshmallow - Persistent Guardian, Cheshire Cat - Not All There, Helga
            // Sinclair - Vengeful Partner, ...) whose abilities therefore never fired at
            // all. Emitted before banishCard so return-to-hand effects can still act on a
            // card that is in play.
            // Every card that listens for the first says "another character", and a location can be challenged too.
            if (card.type === CardType.Character) {
                await turnManager.abilitySystem.emitEvent(GameEvent.CHALLENGE_BANISH, {
                    card: banisher,
                    player: turnManager.game.getPlayer(banisher.ownerId),
                    banishedCard: card
                });
            }

            // Two enum members describe this same moment, and the parser emits BOTH
            // depending on the card's wording ("banished in a challenge" vs "challenged and
            // banished"). Neither was emitted. Rather than rewrite 26 cards' parsed output,
            // fire both names — they are synonyms.
            const banishedInChallengeContext = {
                card,
                player,
                inChallenge,
                challenger: banisher,
                challengingPlayer: turnManager.game.getPlayer(banisher.ownerId)
            };
            await turnManager.abilitySystem.emitEvent(
                GameEvent.CHARACTER_BANISHED_IN_CHALLENGE, banishedInChallengeContext
            );
            await turnManager.abilitySystem.emitEvent(
                GameEvent.CHARACTER_CHALLENGED_AND_BANISHED, banishedInChallengeContext
            );
        }

        await banishCard(turnManager, player, card, banisher);
    }
}

/** Checks waiting for an ability to finish, by the context its effects share. */
const heldChecks = new WeakMap<object, Array<() => Promise<void>>>();

/**
 * A character is banished for its damage once the ability has finished resolving, not halfway:
 * Luisa Madrigal - Confident Climber takes damage and may pass all of it on in the same ability.
 * Call this before running an ability's effects, and `releaseBanishmentChecks` after them if it
 * returned true. It returns false inside an ability that is already holding them.
 */
export function holdBanishmentChecks(context: object): boolean {
    if (heldChecks.has(context)) return false;
    heldChecks.set(context, []);
    return true;
}

export async function releaseBanishmentChecks(context: object): Promise<void> {
    const checks = heldChecks.get(context) ?? [];
    heldChecks.delete(context);
    for (const check of checks) await check();
}

/** Damage was moved onto `card`: banish it if that is lethal, now or when the ability has resolved. */
export async function checkMovedDamage(turnManager: TurnManager, card: CardInstance, context: { card?: CardInstance }): Promise<void> {
    const check = async () => turnManager.checkBanishment(turnManager.game.getPlayer(card.ownerId), card, context.card);
    const held = heldChecks.get(context);
    if (held) held.push(check);
    else await check();
}

/**
 * Banish a card - move from play to discard and reset state
 * 
 * @param turnManager - The TurnManager instance
 * @param player - The player who owns the card
 * @param card - The card to banish
 * @param banisher - Optional: The card that caused banishment (for triggers)
 */
export async function banishCard(
    turnManager: TurnManager,
    player: PlayerState,
    card: CardInstance,
    banisher?: CardInstance
): Promise<void> {
    putBanishedCard(turnManager, player, card);
    await announceBanish(turnManager, player, card, banisher);
}

const goesToInkwell = (card: CardInstance): boolean =>
    !!card.parsedEffects?.some((ability: any) => ability.effects?.some((effect: any) => effect.type === 'inkwell_instead_of_banish'));

/** The ¤ a banished card had in play: "the ¤ he had in play" (Wreck-It Ralph - Raging Wrecker). */
const strengthInPlay = new WeakMap<CardInstance, number>();

/** The first half of a banish: the card leaves play. Nothing has triggered yet. */
export function putBanishedCard(turnManager: TurnManager, player: PlayerState, card: CardInstance): void {
    const logger = turnManager.logger;

    // Board membership is the authority, not the `zone` field.
    //
    // These two can disagree — a card can sit in `player.play` while `card.zone` still says
    // Hand (the test harness's createCard defaults to Hand, and callers push into play
    // without updating it). Gating solely on `card.zone` therefore silently refuses to
    // banish a card that IS on the board, which is how Benja's "banish chosen item" broke.
    //
    // Gating solely on the array would hide the opposite problem, so do both: act on array
    // membership, and report the disagreement loudly rather than quietly papering over it.
    const isOnBoard = player.play.some(c => c.instanceId === card.instanceId);

    // "If this character would be banished, put them into your inkwell facedown and exerted instead."
    if (isOnBoard && goesToInkwell(card)) {
        card.ready = false;
        card.damage = 0;
        moveCardToZone(player, card, ZoneType.Inkwell);
        turnManager.trackZoneChange(card, ZoneType.Play, ZoneType.Inkwell);
        return;
    }

    if (isOnBoard) {
        if (card.zone !== ZoneType.Play) {
            logger.error(
                `[banishCard] STATE INCONSISTENCY: ${card.name} is in ${player.name}'s play ` +
                `array but card.zone === '${card.zone}'. Banishing it (the board is the ` +
                `authority) — but something moved this card without updating its zone.`
            );
        }

        // Reset card state on banish (moveCard owns the location: array + card.zone).
        card.ready = true;
        card.damage = 0;
        card.turnPlayed = 0;

        // Reset stats
        strengthInPlay.set(card, card.strength ?? 0);
        if (card.baseStrength !== undefined) card.strength = card.baseStrength;
        if (card.baseWillpower !== undefined) card.willpower = card.baseWillpower;
        if (card.baseLore !== undefined) card.lore = card.baseLore;

        moveCardToZone(player, card, ZoneType.Discard);
    } else {
        // Genuinely not on the board — do NOT move it to discard. Banishing a card from
        // hand/deck/discard as a side effect of a play-targeting effect is a real bug, and
        // the previous code did exactly that whenever the zone check failed.
        logger.warn(
            `[banishCard] ${card.name} is not in ${player.name}'s play area ` +
            `(zone: ${card.zone}) — nothing banished.`
        );
    }
}

/** The second half: log it and resolve what it triggers. */
export async function announceBanish(
    turnManager: TurnManager,
    player: PlayerState,
    card: CardInstance,
    banisher?: CardInstance
): Promise<void> {
    if (goesToInkwell(card) && card.zone === ZoneType.Inkwell) return; // not banished after all
    turnManager.logger.effect(player.name, 'Banish', card.name, {
        card,
        type: 'banish',
        banisher: banisher
    });

    await triggerBanishEffects(turnManager, card, banisher);
}

/**
 * Trigger banishment-related effects
 * 
 * @param turnManager - The TurnManager instance
 * @param card - The card that was banished
 * @param banisher - Optional: The card that caused banishment
 */
export async function triggerBanishEffects(
    turnManager: TurnManager,
    card: CardInstance,
    banisher?: CardInstance
): Promise<void> {
    const logger = turnManager.logger;
    const game = turnManager.game;

    // CRITICAL FIX: Emit CARD_BANISHED event for EventBus-registered abilities
    // Abilities parsed with event: 'card_banished' (new format) won't see the legacy trigger check below
    await turnManager.abilitySystem.emitEvent(GameEvent.CARD_BANISHED, {
        event: GameEvent.CARD_BANISHED,
        card: card,
        sourceCard: card, // The banished card is both the card and source for "when THIS is banished"
        player: turnManager.game.getPlayer(card.ownerId),
        banisher: banisher,
        strengthInPlay: strengthInPlay.get(card),
        timestamp: Date.now()
    });

    // LEGACY: Trigger on_banished effects (for older parsed format)
    // This can be removed once all parsers use the event-based format
    if (card.parsedEffects) {
        for (const effect of card.parsedEffects) {
            if (effect.trigger === 'on_banished') {
                logger.debug(`[Trigger] Triggering on_banished effect for ${card.name} (legacy format)`);
                // Handle chained effects (delegation)
                if (effect.params?.chainedEffect) {
                    await turnManager.resolveEffect(game.getPlayer(card.ownerId), effect.params.chainedEffect, card);
                } else {
                    await turnManager.resolveEffect(game.getPlayer(card.ownerId), effect, card);
                }
            }
        }
    }

    // Trigger on_banish_other effects (Global)
    const allPlayers = Object.values(game.state.players);
    for (const p of allPlayers) {
        for (const c of p.play) {
            if (c.parsedEffects) {
                for (const effect of c.parsedEffects) {
                    // Check for "Whenever this character banishes another character" (Active)
                    if (effect.trigger === 'on_banish_other_active') {
                        // Enforce "During your turn"
                        if (game.state.turnPlayerId !== p.id) {
                            continue;
                        }
                        if (banisher && c.instanceId === banisher.instanceId) {
                            logger.debug(`[${p.name}] Triggering on_banish_other_active for ${c.name}`);
                            await turnManager.resolveEffect(game.getPlayer(p.id), effect, c, card); // card is the banished card (target)
                        }
                    }
                }
            }
        }
    }
}
