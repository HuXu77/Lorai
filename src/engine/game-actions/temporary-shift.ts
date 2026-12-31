import type { TurnManager } from '../actions';
import type { CardInstance } from '../models';
import { moveEffect, underArrays } from '../cards-under';
import { healCharacter, returnCardToHand } from '../combat';
import { PlayerState, resetUnder } from '../state';

/**
 * Temporary Shift: "At the end of your turn, remove all damage from this character and return only
 * this card to your hand." A character it is on top of stays in play, also if that was shifted itself.
 */
export async function returnTemporaryShifts(turnManager: TurnManager, player: PlayerState): Promise<void> {
    for (const card of player.play.filter(c => c.meta?.temporary)) {
        // What the ones before it triggered, or removing its damage does, can take it out of play
        if (player.play.includes(card)) await healCharacter(turnManager, card, card.damage, player.id);
        if (!player.play.includes(card)) continue;
        uncover(turnManager, player, card);
        card.ready = true;
        await returnCardToHand(turnManager, player, card);
        turnManager.abilitySystem.unregisterCard(card);
        turnManager.recalculateEffects();
        turnManager.logger.action(player.name, `${card.name} returns to the hand: it was shifted temporarily`, { card });
    }
}

/** The opposite of shifting `card` onto the character below it, which takes its place (see `takeOver`). */
function uncover(turnManager: TurnManager, player: PlayerState, card: CardInstance): void {
    const below: CardInstance | undefined = card.meta.shiftedUnder;
    if (!below) return;
    const { ready, locationId, damageShields } = card;
    const under = underArrays(card).flat();
    resetUnder(card);
    delete card.damageShields;
    Object.assign(below, { ready, locationId, damageShields, damage: 0 });
    if (under.length) below.meta = { ...below.meta, cardsUnder: under };
    player.play[player.play.indexOf(card)] = below;

    for (const effect of turnManager.game.state.activeEffects) {
        if (!['while_active', 'while_condition'].includes(effect.duration)) moveEffect(effect, [card], below);
    }
    turnManager.abilitySystem.registerCard(below);
    turnManager.abilitySystem.moveGrantedAbilities(card, below);
}
