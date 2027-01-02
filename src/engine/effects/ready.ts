import { GameEvent } from '../abilities/events';

/** An effect readies these cards: those that were exerted and may be readied. "Whenever you ready this character" sees it. */
export async function readyCards(turnManager: any, player: any, cards: any[]): Promise<void> {
    const abilitySystem = turnManager?.abilitySystem;
    const readied = cards.filter(card => card.ready === false && !abilitySystem?.isRestricted?.('be_readied', card));
    for (const card of readied) card.ready = true;
    for (const card of readied) {
        turnManager?.logger?.info(`⤴️ ${card.name} readied`);
        await abilitySystem?.emitEvent?.(GameEvent.CARD_READIED, { card, player, timestamp: Date.now(), source: 'effect' });
    }
}
