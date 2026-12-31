import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseToAbilityDefinition } from '../../../engine/ability-parser';

/**
 * "When/whenever …" and "At the start of your turn, …" are triggered abilities. Read as anything else it silently never triggers, or its
 * effect applies all the time. These lists may only shrink.
 */
const KNOWN_STATIC: string[] = [];

const KNOWN_ACTIVATED: string[] = [];

const plain = (text = '') => text.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ');
/** Further on, "At the end of your turn, banish them" is a delayed part of the effect. */
const firstSentence = (ability: any) => plain(ability.rawText).split(/[.] /)[0];
/** "Whenever … this turn, …" is part of the effect of an action or an item: it sets up the trigger.
 *  Likewise a quoted ability: its "when" is for the card that gets it. */
const setsUpTrigger = (ability: any) => ability.effects?.some((e: any) => e.type === 'grant_triggered_ability');
/** "Whenever he challenges …, he takes no damage from the challenge" holds as long as that challenge does. */
const lastsForChallenge = (ability: any) => ability.gate?.some((c: any) => c.type === 'gate_challenging')
    && ability.effects.every((e: any) => e.restriction === 'no_damage_from_challenges');
const isTrigger = (ability: any) => (/\bwhen(?:ever)?\b/i.test(plain(ability.rawText)) || /\bAt the (?:start|end) of [^,.]+,/.test(firstSentence(ability)))
    && !setsUpTrigger(ability) && !lastsForChallenge(ability);

/** Cards with a trigger read as `type`. An override may repeat a whole card's text on each of its abilities. */
function misread(cards: any[], type: string, parse: (card: any) => any[]): Set<string> {
    return new Set(cards.filter(card => {
        const abilities = parse(card) ?? [];
        return abilities.some(a => a.type === type && isTrigger(a)
            && !abilities.some(b => b.type === 'triggered' && b.rawText === a.rawText));
    }).map(card => card.fullName));
}

const TURN = /\bduring (?:(your)|(?:an|each) opponent['’]s|opponents['’]) turns?, when/i;

/** Triggers that lost "During your turn," or "During an opponent's turn," and so fire on every turn. */
function lostTurn(cards: any[], parse: (card: any) => any[]): string[] {
    return cards.flatMap(card => (parse(card) ?? []).filter(a => {
        const turn = a.type === 'triggered' && plain(a.rawText).match(TURN);
        return turn && ![a.condition, ...(a.eventConditions ?? [])].some(c => c?.type === (turn[1] ? 'during_your_turn' : 'opponents_turn'));
    }).map(a => `${card.fullName}: ${plain(a.rawText)}`));
}

describe('Every "when/whenever/at the start of" ability is triggered', () => {
    const cards = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../allCards.json'), 'utf8')).cards;
    const parsed = new Map<any, any[]>(cards.map((card: any) => [card, parseToAbilityDefinition(card) as any[]]));
    const parse = (card: any) => parsed.get(card)!;

    it.each([['static', KNOWN_STATIC], ['activated', KNOWN_ACTIVATED]])('finds none read as %s', (type, known) => {
        const found = misread(cards, type, parse);
        expect([...found].filter(name => !known.includes(name)), 'a trigger that never triggers').toEqual([]);
        expect(known.filter(name => !found.has(name)), 'fixed: remove them from the list').toEqual([]);
    });

    it('finds none that forgot whose turn it is', () => {
        expect(lostTurn(cards, parse)).toEqual([]);
    });

    it('can fail', () => {
        const text = 'During your turn, whenever a card is put into your inkwell, gain 1 lore.';
        const card = { fullName: 'Test' };
        expect(misread([card], 'static', () => [{ type: 'static', rawText: text }])).toEqual(new Set(['Test']));
        const atStart = 'At the start of your turn, gain 1 lore.';
        expect(misread([card], 'activated', () => [{ type: 'activated', rawText: atStart }])).toEqual(new Set(['Test']));
        const thisTurn = { type: 'activated', rawText: 'Whenever a character quests this turn, gain 1 lore.' };
        expect(misread([card], 'activated', () => [{ ...thisTurn, effects: [{ type: 'gain_lore' }] }])).toEqual(new Set(['Test']));
        expect(misread([card], 'activated', () => [{ ...thisTurn, effects: [{ type: 'grant_triggered_ability' }] }])).toEqual(new Set());
        expect(lostTurn([card], () => [{ type: 'triggered', rawText: text }])).toHaveLength(1);
        expect(lostTurn([card], () => [{ type: 'triggered', rawText: text, eventConditions: [{ type: 'opponents_turn' }] }])).toHaveLength(1);
    });
});
