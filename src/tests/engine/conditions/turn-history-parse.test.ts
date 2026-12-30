import { describe, it, expect } from 'vitest';
import { parseClause } from '../../../engine/conditions';

const one = (clause: string) => {
    const parsed = parseClause(clause);
    expect(parsed, clause).toHaveLength(1);
    return parsed![0];
};
const you = (type?: string) => ({ noun: type ? { type } : {}, owner: 'you' });

describe('turn-history clauses', () => {
    it.each([
        ["you've played 2 or more actions this turn", { type: 'gate_played', noun: { type: 'Action' }, min: 2 }],
        ["you've played 2 or more cards this turn", { type: 'gate_played', noun: {}, min: 2 }],
        ['you’ve played a song this turn', { type: 'gate_played', noun: { subtype: 'Song' }, min: 1 }],
        ['you played another character this turn', { type: 'gate_played', noun: { type: 'Character' }, min: 1, other: true }],
        ['you played a Seven Dwarfs character this turn', { type: 'gate_played', noun: { type: 'Character', subtype: 'Seven Dwarfs' }, min: 1 }],
        ["you've played a character with cost 5 or more this turn", { type: 'gate_played', noun: { type: 'Character', minCost: 5 }, min: 1 }],
        ['2 or more cards were put into your discard this turn', { type: 'gate_put_into_discard', min: 2 }],
        ['you discarded a card this turn', { type: 'gate_discarded', noun: {}, min: 1 }],
        ["1 or more cards have left a player's discard this turn", { type: 'gate_left_discard', min: 1, yours: false }],
        ['a character was banished this turn', { type: 'gate_banished', subject: { noun: { type: 'Character' }, min: 1 }, inChallenge: false }],
        ['an opposing character was banished in a challenge this turn', { type: 'gate_banished', subject: { noun: { type: 'Character' }, owner: 'opponent', min: 1 }, inChallenge: true }],
        ['one of your Toy characters was banished this turn', { type: 'gate_banished', subject: { noun: { type: 'Character', subtype: 'Toy' }, owner: 'you', min: 1 }, inChallenge: false }],
        ['a character named Buzz Lightyear was banished this turn', { type: 'gate_banished', subject: { noun: { type: 'Character', name: 'Buzz Lightyear' }, min: 1 }, inChallenge: false }],
        ['one of your characters took damage this turn', { type: 'gate_took_damage', subject: { ...you('Character'), min: 1 } }],
        ['you removed damage from a character this turn', { type: 'gate_removed_damage', amount: 1, subject: { noun: { type: 'Character' }, min: 1 } }],
        ['you removed 2 or more damage from one of your characters this turn', { type: 'gate_removed_damage', amount: 2, subject: { ...you('Character'), min: 1 } }],
        ['a character of yours quested this turn', { type: 'gate_quested', subject: { ...you('Character'), min: 1 } }],
        ['no other character has quested this turn', { type: 'gate_quested', subject: { noun: { type: 'Character' }, min: 0, other: true } }],
        ['none of your characters challenged this turn', { type: 'gate_challenged', subject: { ...you('Character'), min: 0 } }],
        ["it's the second challenge this turn", { type: 'gate_nth_challenge', n: 2 }],
        ["this is your first turn and you're not the first player", { type: 'gate_first_turn_not_first_player' }],
        ['you used Shift to play this character', { type: 'gate_used_shift' }],
    ])('understands "%s"', (clause, expected) => {
        expect(one(clause)).toEqual(expected);
    });

    it('combines two clauses joined by "and"', () => {
        expect(parseClause('you used Shift to play her and none of your characters challenged this turn')?.map(c => c.type))
            .toEqual(['gate_used_shift', 'gate_challenged']);
    });

    it.each([
        'you used Shift to play them', // about another card
        'you played a song', // no "this turn"
        'you played a song during your last turn',
        'you played a big character this turn',
        'you played a character with 5 ¤ or more this turn',
        'you played a character named Elsa or a song this turn',
        'an opponent played a song this turn',
        '2 or more cards were put into an opponent\'s discard this turn',
        'you discarded another card this turn',
        'a character was banished by an action this turn',
        'a character was challenged this turn',
        'a character was damaged in a challenge this turn',
        'you removed damage from 2 or more characters this turn',
        "it's the last challenge this turn",
        'this is your first turn',
    ])('refuses "%s"', clause => {
        expect(parseClause(clause)).toBeNull();
    });
});
