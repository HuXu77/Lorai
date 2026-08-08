import { describe, it, expect } from 'vitest';
import { targets, effects } from '../../engine/abilities/ast';

/**
 * Locks the output of the typed AST constructors (APP-620, architecture-review §8).
 *
 * The constructors' real value is COMPILE-time: a misspelled target type or a misplaced
 * `amount` is a red build, not a silent no-op. That guarantee is tsc's, not this file's.
 * These runtime assertions lock the *shape* each constructor emits, so a regression inside a
 * constructor (e.g. writing the wrong `type` string) is caught here too. Proven able to fail:
 * change any emitted `type`/field and the matching case goes red.
 */
describe('AST target constructors', () => {
    it('emit minimal, correct fragments', () => {
        expect(targets.self()).toEqual({ type: 'self' });
        expect(targets.selfPlayer()).toEqual({ type: 'self_player' });
        expect(targets.allOpponents()).toEqual({ type: 'all_opponents' });
        expect(targets.allPlayers()).toEqual({ type: 'all_players' });
        expect(targets.allOpposingCharacters()).toEqual({ type: 'all_opposing_characters' });
        expect(targets.triggerCard()).toEqual({ type: 'trigger_card' });
    });

    it('omit filter when none is given, include it when supplied', () => {
        expect(targets.chosen()).toEqual({ type: 'chosen' });
        expect(targets.chosenItem()).toEqual({ type: 'chosen_item' });
        expect(targets.allCharacters({ subtype: 'Princess' }))
            .toEqual({ type: 'all_characters', filter: { subtype: 'Princess' } });
    });

    it('carry count/upTo on chosen characters', () => {
        expect(targets.chosenCharacter()).toEqual({ type: 'chosen_character' });
        expect(targets.chosenCharacter({ count: 2, upTo: true, filter: { mine: true } }))
            .toEqual({ type: 'chosen_character', count: 2, upTo: true, filter: { mine: true } });
        expect(targets.chosenOpposingCharacter({ count: 1 }))
            .toEqual({ type: 'chosen_opposing_character', count: 1 });
    });
});

describe('AST effect constructors', () => {
    it('put target and amount in the right places', () => {
        expect(effects.banish(targets.chosenCharacter()))
            .toEqual({ type: 'banish', target: { type: 'chosen_character' } });
        expect(effects.returnToHand(targets.chosen()))
            .toEqual({ type: 'return_to_hand', target: { type: 'chosen' } });
        // The "All Is Found" bug was `amount` on the effect vs the target; mill's amount is
        // a top-level field and the target is separate.
        expect(effects.mill(2, targets.allOpponents()))
            .toEqual({ type: 'mill', amount: 2, target: { type: 'all_opponents' } });
        expect(effects.damage(targets.chosenCharacter(), 3))
            .toEqual({ type: 'damage', target: { type: 'chosen_character' }, amount: 3 });
    });

    it('handle optional option bags', () => {
        expect(effects.draw(1)).toEqual({ type: 'draw', amount: 1 });
        expect(effects.draw(2, { optional: true })).toEqual({ type: 'draw', amount: 2, optional: true });
        expect(effects.grantKeyword('Rush')).toEqual({ type: 'grant_keyword', keyword: 'Rush' });
        expect(effects.grantKeyword('Resist', { amount: 1, target: targets.yourCharacters() }))
            .toEqual({ type: 'grant_keyword', keyword: 'Resist', amount: 1, target: { type: 'your_characters' } });
        expect(effects.putIntoInkwell()).toEqual({ type: 'put_into_inkwell' });
    });
});
