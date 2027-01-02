import { expect, it } from 'vitest';
import type { CardInstance } from '../../../engine/models';
import type { Game } from '../conditions/turn-history-game';
import { decline, offered, pick, stat } from '../set-13/helpers';

export const FIRE = 'Fire the Cannons!'; // action, cost 1, 2 damage to chosen character
export const VILLAIN = 'Captain Hook - Forceful Duelist'; // cost 1, 1 ¤, 2 ⛉, Challenger +2

export const ids = (...cards: CardInstance[]) => cards.map(card => card.instanceId).sort();
export const damage = (...cards: CardInstance[]) => cards.map(card => card.damage);
export const strength = (g: Game, ...cards: CardInstance[]) => cards.map(card => stat(g, card, 'strength'));
export const canQuest = (g: Game, card: CardInstance) => g.quest(card).then(() => true, () => false);
export const readyInk = (g: Game): number => g.me.inkwell.filter((card: any) => card.ready).length;
/** The cards offered by the last question that had cards. */
export const choosable = (g: Game) => offered([...g.asked].reverse().find(c => offered(c).some(id => !['yes', 'no'].includes(id))))
    .filter(id => !['yes', 'no'].includes(id)).sort();

/** Choose the mode with these words, then the first of these cards on offer. */
export const mode = (g: Game, words: RegExp, ...cards: CardInstance[]) => {
    g.answer = choice => {
        const option = choice.options?.find((o: any) => words.test(`${o.display ?? ''} ${o.label ?? ''} ${o.text ?? ''}`) && !o.card);
        if (option) return [option.id];
        const card = cards.find(c => offered(choice).includes(c.instanceId));
        return card && [card.instanceId];
    };
};

/** A "may": what happens, which cards to choose (`only`: all that may be chosen), and what is measured. */
export type Scene = { act: () => Promise<unknown>; picks?: CardInstance[]; only?: CardInstance[]; value: () => unknown };
export type May = [name: string, scene: () => Scene, before: unknown, yes: unknown];
/** Each card twice: yes changes the measure, no leaves it as it was. */
export const testMays = (game: () => Game, rows: May[]) =>
    it.each(rows.flatMap(row => (['yes', 'no'] as const).map(say => [row[0], say, row] as const)))('%s: %s', async (_name, say, [, scene, before, yes]) => {
        const g = game();
        const { act, picks = [], only, value } = scene();
        if (say === 'no') decline(g); else pick(g, ...picks);
        expect(value()).toEqual(before);
        await act();
        expect(value()).toEqual(say === 'yes' ? yes : before);
        if (only && say === 'yes') expect(choosable(g)).toEqual(ids(...only));
    });
