import { beforeEach, describe, expect, it } from 'vitest';
import { ZoneType } from '../../engine/models';
import { Game } from './conditions/turn-history-game';

/** Vanish: "When an opponent chooses this character for an action, banish them." */

const ABU = 'Abu - Illusory Pachyderm'; // 3/7
const PLAIN = 'Kashekim - Ancient Ruler'; // 4/3

let g: Game;
beforeEach(async () => { g = await Game.start(); });

describe('Vanish', () => {
    it.each([
        ['an action that deals damage', 'Fire the Cannons!', ZoneType.Discard],
        ['a song', 'Let the Storm Rage On', ZoneType.Discard],
        ['an action that changes strength', 'Distract', ZoneType.Discard],
        // The action resolves first, so there is nobody left to banish
        ['an action that returns the character', 'Befuddle', ZoneType.Hand],
    ])('%s', async (_, name, zone) => {
        for (const given of [true, false]) { // the target comes with the play, or is asked for
            const abu = g.board('Palace Guard - Spectral Sentry', g.opp);
            g.prefer.add(abu.instanceId);
            await g.play(name, given ? abu : undefined);
            expect([given, abu.zone]).toEqual([given, zone]);
        }
    });

    it('not for an opponent\'s character or item ability', async () => {
        const abu = g.board(ABU, g.opp);
        g.prefer.add(abu.instanceId);
        await g.play('Tinker Bell - Most Helpful', abu);
        await g.use(g.board('Elsa - Snow Queen'), abu);
        expect([abu.zone, abu.ready]).toEqual([ZoneType.Play, false]);
    });

    it('the action resolves first: a returned character was never banished', async () => {
        const guard = g.board('Palace Guard - Spectral Sentry', g.opp);
        const events: string[] = [];
        const bus = g.h.turnManager.abilitySystem, emit = bus.emitEvent.bind(bus);
        bus.emitEvent = (event: any, context: any) => { if (context.card === guard) events.push(event); return emit(event, context); };
        g.prefer.add(guard.instanceId);
        await g.play('Befuddle');
        expect([events.includes('card_chosen'), events.includes('card_banished')]).toEqual([true, false]);
    });

    it('not for an action of its own player, nor one that chooses nobody', async () => {
        const mine = g.board(ABU), theirs = g.board(ABU, g.opp);
        await g.play('Distract', mine);
        await g.play('Tangle');
        expect([mine.zone, theirs.zone]).toEqual([ZoneType.Play, ZoneType.Play]);
    });

    it('not in a challenge: it stays in play with its damage', async () => {
        const abu = g.board(ABU), other = g.board(PLAIN, g.opp, { exerted: true });
        await g.challenge(abu, other);
        expect([abu.zone, abu.damage, abu.ready]).toEqual([ZoneType.Play, 4, false]);
    });
});
