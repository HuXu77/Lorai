import { describe, expect, it } from 'vitest';
import { Game, VANILLA } from './conditions/turn-history-game';

describe('"When you play this character" fires only for that character', () => {
    it.each(['Pocahontas - Guiding the Tribe', 'Dolores Madrigal - Hears Everything', "Mor'du - Savage Cursed Prince"])(
        '%s', async name => {
            const g = await Game.start();
            const system: any = g.h.turnManager.abilitySystem;
            const fired: string[] = [];
            const original = system.executeAbility.bind(system);
            system.executeAbility = (ability: any, card: any, ...rest: any[]) => {
                fired.push(card.fullName);
                return original(ability, card, ...rest);
            };
            await g.play(name);
            expect(fired).toContain(name);
            fired.length = 0;
            await g.play(VANILLA);
            expect(fired).not.toContain(name);
        });

    it('a trigger misread as "a card is played" does not fire on every card', async () => {
        const g = await Game.start();
        g.board('Cruella De Vil - Miserable As Usual');
        const other = g.board('Stitch - New Dog', g.opp);
        await g.play(VANILLA);
        expect(g.opp.play).toContain(other);
    });
});
