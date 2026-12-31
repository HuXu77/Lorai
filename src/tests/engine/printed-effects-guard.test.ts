import { describe, it, expect } from 'vitest';
import { parseToAbilityDefinition } from '../../engine/ability-parser';
import { fixedGaps, isGap } from './hyperia-city-gaps';
import { findLostEffects } from './printed-effects';

/**
 * Guard against a card that loses part of its text: "Banish chosen character. Draw a card." that only
 * banishes. Every effect a card prints must be somewhere in what that text parses to. Whether it hits
 * the right cards at the right time is for the other guards. (printed-limits, target-scope, limits.)
 *
 * KNOWN_LOST is a RATCHET: it may only shrink. PRINT_EFFECTS=1 prints what is found.
 */
const MOVES = 'moving a character to a location as an effect is not built';
const UNDER = 'needs the cards that are under a card';
const KNOWN_LOST: Record<string, string> = {
    'I Will Find My Way: free': MOVES,
    'Moana - Kakamora Leader: free': MOVES,
    "The Game's Afoot!: free": MOVES,
    'Touch the Sky: draw': MOVES,
    'Tuk Tuk - Lively Partner: free': MOVES,
    'Omnidroid - Ultimate Iteration: return': UNDER,
    'Sulley & Boo - Scare Buddies: free': UNDER,
    'Sulley & Boo - Scare Buddies: play': UNDER,
    'Alice - Well-Read Whisper: return': UNDER,
    'Donald Duck - Fred Honeywell: under': UNDER,
};

const cards: any[] = require('../../../allCards.json').cards;

describe('Every effect a card prints is in what it parses to', () => {
    const lost = findLostEffects(cards, parseToAbilityDefinition as any);
    const cardOf = (effect: string) => effect.slice(0, effect.lastIndexOf(': '));
    if (process.env.PRINT_EFFECTS) process.stdout.write(`\n${lost.length} lost effects\n${lost.join('\n')}\n`);

    it('loses none that is not known', () => {
        expect(lost.filter(effect => !(effect in KNOWN_LOST) && !isGap('effect', cardOf(effect))), 'these cards do less than they say').toEqual([]);
        expect(Object.keys(KNOWN_LOST).filter(effect => !lost.includes(effect)), 'fixed: remove them from the list').toEqual([]);
        expect(fixedGaps('effect', lost.map(cardOf)), 'fixed: remove them from hyperia-city-gaps.ts').toEqual([]);
    });

    const report = (text: string, effects: any[]) => findLostEffects(
        [{ fullName: 'Fake', type: 'Character', abilities: [{ type: 'triggered', effect: text }] }],
        () => [{ rawText: text, effects }],
    );
    const target = { type: 'chosen_character' };

    it.each([
        ['draw 2', 'Banish chosen character. Draw 2 cards.', { type: 'draw', amount: 2 }],
        ['gain lore 1', 'Banish chosen character and gain 1 lore.', { type: 'gain_lore', amount: 1 }],
        ['lose lore 2', 'Banish chosen character. Each opponent loses 2 lore.', { type: 'lore_loss', amount: 2 }],
        ['damage 3', 'Banish chosen character. Deal 3 damage to chosen character.', { type: 'damage', amount: 3, target }],
        ['heal 2', 'Banish chosen character. Remove up to 2 damage from chosen character.', { type: 'heal', amount: 2, target }],
        ['return', 'Banish chosen character, then return a card from your discard to your hand.', { type: 'return_from_discard' }],
        ['ready', 'Banish chosen character. Ready this character.', { type: 'ready', target }],
        ["can't quest", "Banish chosen character. They can't quest for the rest of this turn.", { type: 'restriction', restriction: 'cant_quest' }],
        ['strength 2', 'Banish chosen character. This character gets +2 ¤ this turn.', { type: 'modify_stats', stat: 'strength', amount: 2 }],
        ['keyword Rush', 'Banish chosen character. This character gains Rush this turn.', { type: 'grant_keyword', keyword: 'Rush' }],
        ['shuffle', 'Banish chosen character. Shuffle your deck.', { type: 'shuffle_own_deck' }],
        ['into deck', 'Banish chosen character. Put a card from your discard on the bottom of your deck.', { type: 'put_on_bottom' }],
        ['pay for it', 'You may pay 2 ⬡ to banish chosen character.', { type: 'pay_to_resolve' }],
        ['pay', 'Banish chosen character. You pay that amount of ⬡ less for the next character you play this turn.', { type: 'cost_reduction' }],
        ['more ink', 'Banish chosen character. This turn, you may ink an additional card.', { type: 'additional_ink' }],
        ['challenge ready', 'Banish chosen character. This character can challenge ready characters.', { type: 'grant_ability', ability: 'can_challenge_ready' }],
        ['no damage', 'Banish chosen character. This character takes no damage from the challenge.', { type: 'restriction', restriction: 'no_damage_from_challenges' }],
        ['see hand', 'Banish chosen character. Chosen opponent reveals their hand.', { type: 'reveal_hand' }],
        ['play', 'Banish chosen character. You may play this character from your discard.', { type: 'play_from_discard' }],
    ])('can fail: %s', (label, text, effect) => {
        const banish = { type: 'banish', target };
        expect(report(text, [banish, effect])).toEqual([]);
        expect(report(text, [banish])).toEqual([`Fake: ${label}`]);
    });

    it('sees another number, and is not taken in by a text that is only kept', () => {
        expect(report('Draw 2 cards.', [{ type: 'draw', amount: 1 }])).toEqual(['Fake: draw 2']);
        expect(report('Gain 1 lore.', [{ type: 'choose_one', options: [{ text: 'Gain 1 lore.', effects: [] }] }])).toEqual(['Fake: gain lore 1']);
        expect(report('If you do, gain 1 lore.', [])).toEqual(['Fake: gain lore 1']);
    });
});
