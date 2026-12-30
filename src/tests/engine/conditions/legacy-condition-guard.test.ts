import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';
import { parseToAbilityDefinition } from '../../../engine/ability-parser';
import { knowsLegacyCondition } from '../../../engine/conditions/legacy';

/**
 * Guard against conditions stored in the pre-gate formats (`ability.condition`,
 * `ability.conditions`, `ability.eventConditions`, `triggerFilter.condition`, `effect.condition`)
 * that the code handling that spot doesn't understand, or never looks at.
 *
 * It fails silently in play: depending on the spot, the ability either always happens or never
 * does. This walks every real card and asks the evaluator that owns each spot.
 */

const ROOT = path.resolve(__dirname, '../../../..');

/** ⚠️ RATCHET: why it is broken → `ability type | where | condition type`. May only shrink. */
const KNOWN_BROKEN: Record<string, string[]> = {
    'Location buffs ("characters get +1 ¤ while here"): the condition is about the character receiving the buff, but the static evaluators are only given the location': [
        'static | grant_keyword | while_at_this_location',
        'static | modify_stats | at_location',
        'static | modify_stats | while_at_this_location',
    ],
    'Activated abilities: useAbility and the executor resolve the effects without reading any condition': [
        'activated | condition | hand_size_less_than',
        'activated | condition | played_song_this_turn',
        'activated | draw | card_count_in_play',
        'activated | draw | presence',
        'activated | modify_stats | while_challenging_location',
        'activated | move_damage | presence',
        'activated | return_to_hand | presence',
    ],
    'The executor has no handler for this effect type, so its condition is moot until it does': [
        'activated | conditional_draw | opponent_has_more_cards',
        'activated | conditional_put_in_hand | card_type_match',
        'static | conditional_else | hand_size_exact',
        'triggered | conditional_play | revealed_is_character',
        'triggered | on_reveal | card_type',
        'triggered | on_reveal | character',
    ],
    'Actions with a delayed trigger ("whenever one of your characters quests this turn") resolve on the spot when played and never listen': [
        'triggered | condition | <none>',
    ],
    'Really a replacement effect ("takes no damage instead"); a trigger on card_damaged is too late': [
        'triggered | eventConditions | during_opponent_turn_first_time',
    ],
    'Once-per-turn discounts: nothing records that the discount was used, so it always applies': [
        'static | cost_reduction | first_per_turn',
        'static | cost_reduction | once_per_turn',
    ],
    'Combat-time conditions: the damage step would have to ask, and doesn\'t': [
        'static | conditional_stat_modification | self_being_challenged',
        'static | deal_damage_with_willpower_instead_of_strength | in_challenge',
        'static | grant_keyword | while_being_challenged',
        'static | invulnerable | card_put_under_this_turn',
        'static | prevent_damage | <none>',
    ],
    'Static restrictions: whoever enforces the restriction (challenge, quest, play) never asks': [
        'static | restriction | and',
        'static | restriction | characters_at_location',
        'static | restriction | control_card',
        'static | restriction | during_your_turn',
        'static | restriction | has_card_in_play',
        'static | restriction | has_exerted_character_at_this_location',
        'static | restriction | has_other_exerted_character',
        'static | restriction | opposing_character_damaged_this_turn',
        'static | restriction | presence',
        'static | restriction | unless_have_card',
        'static | restriction | while_self_exerted',
    ],
    'Static permissions and alternative costs that the play/activate/sing paths don\'t consult': [
        'static | ability_cost_reduction | presence',
        'static | activated | opponents_turn',
        'static | conditional_activated_ability | characters_at_location',
        'static | conditional_play_for_free | is_self',
        'static | cost_modification | singing_song',
        'static | play_for_free | presence',
    ],
    'Condition on a static ability whose effects are neither modify_stats nor grant_keyword, the only two whose consumers read it': [
        'static | condition | at_any_location',
        'static | condition | during_illumineers_turn',
        'static | condition | during_your_turn',
        'static | condition | event_occurred',
        'static | condition | hand_empty',
        'static | condition | self_exerted',
        'static | condition | unless_location',
        'static | condition | unless_presence',
        'static | condition | while_here',
    ],
    'Static effect types whose consumers ignore the condition, if they have a consumer at all': [
        'static | cant_lose_lore | during_opponents_turns',
        'static | draw | self_exerted',
        'static | enter_play_exerted | self_exerted',
        'static | inkwell_restriction | self_exerted',
        'static | prevention | during_opponents_turn',
    ],
};
const KNOWN_SPOTS = new Set(Object.values(KNOWN_BROKEN).flat());
const MAX_BROKEN_CARDS = 93;

/** Condition types ConditionEvaluator handles itself, read from its switch. */
const EXECUTOR_TYPES = new Set(
    [...fs.readFileSync(path.join(ROOT, 'src/engine/abilities/condition-evaluator.ts'), 'utf8')
        .split('evaluateCondition(condition')[1].matchAll(/case '([a-z_]+)':/g)].map(m => m[1])
);

type Evaluator = (condition: any) => boolean;
const withEvent: Evaluator = c => knowsLegacyCondition(c, true);
const withoutEvent: Evaluator = c => knowsLegacyCondition(c, false);
const executor: Evaluator = c => EXECUTOR_TYPES.has(c?.type) || knowsLegacyCondition(c, true);
const readyPhase: Evaluator = c => c?.type === 'hand_size';
const nobody: Evaluator = () => false;

/** Which code reads a condition written on the ability itself? */
function abilityEvaluator(ability: any, card: any): Evaluator {
    // executeActionCard: a triggered ability on an action resolves at once, without its condition.
    if (card.type === 'Action') return ability.type === 'triggered' ? nobody : withoutEvent;
    if (ability.type === 'triggered') return withEvent;
    const continuous = ability.type === 'static'
        && (ability.keyword || ability.effects?.some((e: any) => ['modify_stats', 'grant_keyword'].includes(e.type)));
    return continuous ? withoutEvent : nobody;
}

/** Which code reads a condition written on an effect? */
function effectEvaluator(ability: any, card: any, effect: any, topLevel: boolean): Evaluator {
    const isStatic = ability.type === 'static' && card.type !== 'Action';
    if (['cost_reduction', 'shift_cost_reduction'].includes(effect.type)) return c => withoutEvent(c);
    if (isStatic) {
        if (effect.type === 'conditional') return withoutEvent; // getModifiedMoveCost
        if (topLevel && ['modify_stats', 'grant_keyword'].includes(effect.type)) {
            // The rule for while_challenging leans on performChallenge, which reads only the keyword.
            return c => withoutEvent(c) && (c.type !== 'while_challenging' || ability.keyword === 'challenger');
        }
        return topLevel && effect.restriction === 'cant_ready' ? readyPhase : nobody;
    }
    if (['conditional', 'conditional_action'].includes(effect.type)) return executor;
    // executeAbility / executeActionCard check these. The executor does not, so nested effects and
    // activated abilities on permanents resolve regardless.
    const checked = topLevel && !/^conditional/.test(effect.type)
        && (ability.type === 'triggered' || card.type === 'Action');
    return checked ? withoutEvent : nobody;
}

/** Spot → cards whose condition there is not evaluated. */
function findBroken(cards: any[], parse: (card: any) => any[]): Map<string, Set<string>> {
    const broken = new Map<string, Set<string>>();
    const seen = new Set<string>();
    for (const card of cards) {
        if (seen.has(card.fullName)) continue;
        seen.add(card.fullName);
        let abilities: any[] = [];
        try { abilities = parse(card) || []; } catch { /* parser-coverage-guard owns parse failures */ }

        for (const ability of abilities) {
            const check = (where: string, raw: any, evaluator: Evaluator) => {
                for (const condition of [raw].flat().filter(Boolean)) {
                    // Not game-time conditions: a sequence already stops when its optional part is
                    // declined, and deck building happens before the game.
                    if (condition === 'if_you_do' || condition.type === 'deck_building') continue;
                    if (evaluator(condition)) continue;
                    const type = typeof condition === 'string' ? condition : condition.type ?? '<none>';
                    const spot = `${ability.type} | ${where} | ${type}`;
                    broken.set(spot, (broken.get(spot) ?? new Set()).add(card.fullName));
                }
            };
            const own = abilityEvaluator(ability, card);
            check('condition', ability.condition, own);
            // Only triggered abilities have these three.
            check('conditions', ability.conditions, ability.type === 'triggered' ? own : nobody);
            check('eventConditions', ability.eventConditions, ability.type === 'triggered' ? own : nobody);
            check('triggerFilter', ability.triggerFilter?.condition, own);

            const walk = (node: any, key: string, topLevel: boolean) => {
                if (!node || typeof node !== 'object') return;
                if (Array.isArray(node)) return node.forEach(n => walk(n, key, topLevel));
                check(node.type ?? key, node.condition, effectEvaluator(ability, card, node, topLevel));
                for (const [k, value] of Object.entries(node)) {
                    if (k !== 'condition') walk(value, k, false);
                }
            };
            walk(ability.effects, 'effects', true);
        }
    }
    return broken;
}

const describeSpots = (spots: Iterable<[string, Set<string>]>) =>
    [...spots].map(([spot, cards]) => `  ${spot} (${cards.size}): ${[...cards].slice(0, 3).join('; ')}`).join('\n');

describe('Every legacy condition is evaluated by the code that handles it', () => {
    const allCards = JSON.parse(fs.readFileSync(path.join(ROOT, 'allCards.json'), 'utf8')).cards;
    const broken = findBroken(allCards, parseToAbilityDefinition as any);
    const affected = new Set([...broken.values()].flatMap(cards => [...cards]));
    if (process.env.PRINT_BROKEN) {
        process.stdout.write(`\nBROKEN ${broken.size} spots, ${affected.size} cards\n${describeSpots(broken)}\n`);
    }

    it('finds no broken condition outside the known list', () => {
        const fresh = [...broken].filter(([spot]) => !KNOWN_SPOTS.has(spot));
        expect(fresh.length, `Nothing evaluates these conditions:\n${describeSpots(fresh)}`).toBe(0);
    });

    it('holds or improves the ratchet', () => {
        expect(affected.size, 'cards with an unevaluated condition').toBeLessThanOrEqual(MAX_BROKEN_CARDS);
    });

    it('has no stale entries in the known list', () => {
        expect([...KNOWN_SPOTS].filter(spot => !broken.has(spot)), 'fixed: remove them').toEqual([]);
    });

    it('can fail: reports a condition nothing evaluates, in every place it can be written', () => {
        const condition = { type: 'moon_is_full' };
        const effect = { type: 'draw', condition };
        const spotsFor = (type: string, ability: any) =>
            [...findBroken([{ fullName: 'Fake', type }], () => [ability]).keys()];

        expect(spotsFor('Character', { type: 'triggered', condition })).toEqual(['triggered | condition | moon_is_full']);
        expect(spotsFor('Character', { type: 'triggered', conditions: [condition] })).toHaveLength(1);
        expect(spotsFor('Character', { type: 'triggered', eventConditions: [condition] })).toHaveLength(1);
        expect(spotsFor('Character', { type: 'triggered', triggerFilter: { condition } })).toHaveLength(1);
        expect(spotsFor('Character', { type: 'triggered', effects: [effect] })).toHaveLength(1);
        expect(spotsFor('Character', { type: 'triggered', effects: [{ type: 'conditional', condition, effect }] })).toHaveLength(2);
        expect(spotsFor('Character', { type: 'static', condition, effects: [{ type: 'modify_stats' }] })).toHaveLength(1);
        expect(spotsFor('Character', { type: 'activated', condition: { type: 'self_exerted' } })).toHaveLength(1);
        // …and stays quiet about one that is evaluated.
        expect(spotsFor('Character', { type: 'triggered', condition: { type: 'self_exerted' } })).toEqual([]);
        expect(EXECUTOR_TYPES.size).toBeGreaterThan(20);
    });
});
