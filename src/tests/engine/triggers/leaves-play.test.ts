import { expect, it } from 'vitest';
import { ZoneType } from '../../../engine/models';
import { Game } from '../conditions/turn-history-game';

it.each(['Dragon Fire', 'Put That Thing Back'])('Merlin - Goat gains lore once when he leaves play: %s', async leave => {
    const g = await Game.start();
    const goat = g.board('Merlin - Goat');
    await g.play(leave, goat);
    await new Promise(r => setTimeout(r, 5));
    expect(goat.zone).not.toBe(ZoneType.Play);
    expect(g.me.lore).toBe(1);
});
