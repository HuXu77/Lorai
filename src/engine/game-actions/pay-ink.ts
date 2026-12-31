import type { PlayerState } from '../state';

export const readyInk = (player: PlayerState): number => player.inkwell.filter(card => card.ready).length;

/** Exert this much of the player's ink. Whoever calls has checked that there is enough. */
export function payInk(player: PlayerState, amount: number): void {
    for (const card of player.inkwell.filter(ink => ink.ready).slice(0, amount)) card.ready = false;
}
