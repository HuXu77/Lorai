import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';
import { parseToAbilityDefinition } from '../../engine/ability-parser';
import { EFFECT_FAMILY } from '../../engine/abilities/executor';

/**
 * Guard against effects a parser emits and nothing carries out: the card looks parsed, and playing
 * it silently does nothing, or only half of what it says.
 *
 * family-routing-guard.test.ts checks that the routing table is consistent. This walks every real
 * card and asks, for each effect that would reach `EffectExecutor.execute()`, whether the code it is
 * routed to has a branch for its type. Effects of static abilities are never executed, so for those
 * it only asks whether any engine code mentions the type.
 *
 * Both lists are RATCHETS: they may only shrink. Fix a type, delete its line. Do not add one: have
 * the parser emit a type that already works, or write the handler.
 * PRINT_UNHANDLED=1 lists the cards behind each type.
 */

const ROOT = path.resolve(__dirname, '../../..');
const ENGINE = path.join(ROOT, 'src/engine');
const read = (file: string) => fs.readFileSync(path.join(ENGINE, file), 'utf8');

/** ⚠️ Reach the executor, which logs a warning and does nothing. */
const UNHANDLED: string[] = [
    'add_damage_counter', 'add_keyword', 'add_subtype', 'all_players_discard_random', 'all_players_draw',
    'apply_effect', 'banish_same_name_as_chosen', 'cant_be_challenged', 'choose_and_lock',
    'choose_destination', 'choose_then_grant', 'cost_reduction_per_character', 'cost_to_effect',
    'damage_to_mill', 'deal_damage', 'deal_damage_multi', 'discard_hand', 'discard_random', 'draw_card',
    'draw_for_each', 'each_opponent_chooses_character_to_damage', 'each_player_exert_inkwell_with_return',
    'each_player_puts_into_inkwell', 'each_player_reveal_and_play', 'exert_character_to_draw_lore',
    'gain_lore_for_each', 'gain_stat_equal_to_chosen', 'grant_ability_to_location', 'invulnerable',
    'look_and_play', 'look_at_top_and_arrange', 'look_at_top_of_deck', 'look_reveal_hand_bottom',
    'look_reveal_put_hand_or_play', 'lore_gain', 'mass_banish_choice', 'mass_discard', 'modify_sing_cost',
    'move_card_to_inkwell', 'move_card_to_zone', 'move_cards_under', 'move_to_inkwell',
    'next_character_modifier', 'opponent_chooses_and_exerts', 'opponent_deck_to_inkwell',
    'opponent_discard_random', 'opponent_distribute_characters', 'play_action_from_discard_then_bottom_deck',
    'play_from_under_card', 'prevent_quest', 'put_cards_under_to_inkwell', 'put_damage_counter',
    'put_under_card', 'ramp', 'ready_character', 'remove_keyword', 'return_from_inkwell',
    'return_to_hand_to_reduce_cost', 'reveal_and_put_filtered', 'reveal_until', 'rule_modification',
    'shuffle_from_discard_to_deck', 'stat_modification_unless_pay', 'steal_card', 'tutor_card',
    'tutor_reveal_shuffle_on_top',
];

/** ⚠️ Have a branch, but it only logs "(stub)". */
const STUBS: string[] = [
    'choice', 'reveal_and_conditional',
];

/** ⚠️ On static abilities, and no engine code outside the parsers knows the type. */
const UNREAD_STATIC: string[] = [
    'ability_loss', 'allow_ink_from_discard', 'allow_shift_on_self', 'alternative_name', 'cant_lose_lore',
    'cant_use_battleground_abilities', 'combo_shift', 'conditional_activated_ability',
    'conditional_stat_modification', 'cost_increase', 'cost_modification',
    'deal_damage_with_willpower_instead_of_strength', 'deck_building_ignore_ink_restriction',
    'deck_building_rule', 'deck_limit', 'deck_rule', 'dual_name', 'duo_shift', 'enter_play_exerted',
    'grant_classification', 'grant_inkwell', 'granted_ability_to_opponent', 'invulnerable', 'lose_ability',
    'madrigal_shift', 'move_to_inkwell', 'play_from_discard_permission', 'potato_shift', 'protection',
    'rule_modification', 'wildcard_shift_target',
];

/** Not things to do: who can sing the song. valid-actions.ts and actions.ts read them. */
const METADATA = new Set(['sing_cost', 'alternate_sing_cost', 'sing_together']);

/** The body of `execute()`, up to the closing brace of the method. */
function executeBody(source: string): string {
    const start = source.search(/^    async execute\(/m);
    const end = source.indexOf('\n    }\n', start);
    if (start < 0 || end < 0) throw new Error('execute() not found');
    return source.slice(start, end);
}

const branchesIn = (body: string) => new Set(
    [...body.matchAll(/^\s*case '(\w+)':|effect\.type === '(\w+)'/gm)].map(m => m[1] ?? m[2]));

/** Types whose branch does nothing but log "(stub)". */
function stubsIn(body: string): string[] {
    return body.split(/\bbreak;|\breturn;/)
        .filter(branch => branch.includes('(stub)'))
        .flatMap(branch => [...branch.matchAll(/^\s*case '(\w+)':/gm)].map(m => m[1]));
}

const familySource = (family: string) =>
    read(`abilities/families/${family === 'specialized' ? 'specialized-effects' : family.replace(/_/g, '-')}-family.ts`);
const FAMILIES = [...new Set(Object.values(EFFECT_FAMILY))];
const FAMILY_BRANCHES = new Map(FAMILIES.map(f => [f, branchesIn(executeBody(familySource(f)))]));
const STUBBED = new Set(FAMILIES.flatMap(f => stubsIn(executeBody(familySource(f)))));

const EXECUTE = executeBody(read('abilities/executor.ts'));
const SWITCH_BRANCHES = branchesIn(EXECUTE.slice(0, EXECUTE.indexOf('// For placeholder effect types')));

/** Which family gets it: the table's, or the one the switch's default guesses from the name. */
function familyOf(type: string): string | undefined {
    if (EFFECT_FAMILY[type]) return EFFECT_FAMILY[type];
    if (/draw|lore/.test(type)) return 'draw_lore';
    if (/opponent/.test(type)) return 'opponent_interaction';
    return /discard|deck|look/.test(type) ? 'deck_manipulation' : undefined;
}

function isHandled(type: string): boolean {
    if (METADATA.has(type)) return true;
    if (!EFFECT_FAMILY[type] && SWITCH_BRANCHES.has(type)) return true;
    const family = familyOf(type);
    // The cost family treats every type it is given alike, so it has no branches to look for.
    return !!family && (family === 'cost' || FAMILY_BRANCHES.get(family)!.has(type));
}

/** Engine code that could read a static effect: everything but the parsers and the type declarations. */
const CONSUMERS = (function readAll(dir: string): string {
    return fs.readdirSync(dir, { withFileTypes: true }).map(entry => {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === 'parsers' ? '' : readAll(file);
        return /\.ts$/.test(entry.name) && !/\.test\.ts$|^(?:ability-parser|effect-ast)\.ts$/.test(entry.name)
            ? fs.readFileSync(file, 'utf8') : '';
    }).join('\n');
})(ENGINE);
const isMentioned = (type: string) => METADATA.has(type) || CONSUMERS.includes(`'${type}'`) || CONSUMERS.includes(`"${type}"`);

/** Where an effect holds other effects. Targets, filters, costs and conditions have types too. */
const NESTED = ['effects', 'effect', 'else', 'then', 'otherwise', 'options', 'choices', 'action', 'base_action',
    'replacement_action', 'ifTrue', 'ifFalse', 'trueEffects', 'falseEffects'];

function effectTypes(node: any): string[] {
    if (Array.isArray(node)) return node.flatMap(effectTypes);
    if (!node || typeof node !== 'object') return [];
    // "Discards either 2 cards or 1 action card" (Lucifer): what to discard, not effects.
    const nested = node.type === 'opponent_discard_choice' ? [] : NESTED;
    return [...(typeof node.type === 'string' ? [node.type] : []), ...nested.flatMap(key => effectTypes(node[key]))];
}

type Found = Map<string, Set<string>>;

function findProblems(cards: any[], parse: (card: any) => any[]): { unhandled: Found; stubs: Found; unread: Found } {
    const found = { unhandled: new Map(), stubs: new Map(), unread: new Map() } as Record<string, Found>;
    const add = (list: string, type: string, card: any) =>
        found[list].set(type, (found[list].get(type) ?? new Set()).add(card.fullName));
    for (const card of cards) {
        let abilities: any[] = [];
        try { abilities = parse(card) || []; } catch { /* parser-coverage-guard owns parse failures */ }
        for (const ability of abilities) {
            const executed = card.type === 'Action' || ability.type !== 'static';
            for (const type of effectTypes([ability.effects, ability.type === 'modal' ? ability.options : null])) {
                if (!executed) {
                    if (!isMentioned(type)) add('unread', type, card);
                } else if (!isHandled(type)) add('unhandled', type, card);
                else if (STUBBED.has(type)) add('stubs', type, card);
            }
        }
    }
    return found as any;
}

const list = (found: Iterable<[string, Set<string>]>) =>
    [...found].map(([type, cards]) => `  ${type} (${cards.size}): ${[...cards].join('; ')}`).join('\n');

describe('Every effect a card parses to is carried out by something', () => {
    // Every printing: some are worded, and so parsed, differently.
    const cards = JSON.parse(fs.readFileSync(path.join(ROOT, 'allCards.json'), 'utf8')).cards;
    const { unhandled, stubs, unread } = findProblems(cards, parseToAbilityDefinition as any);
    if (process.env.PRINT_UNHANDLED) {
        for (const [name, found] of Object.entries({ unhandled, stubs, unread })) {
            const affected = new Set([...found.values()].flatMap(names => [...names]));
            process.stdout.write(`\n${name}: ${found.size} types, ${affected.size} cards\n${list(found)}\n`);
        }
    }

    it.each([
        ['no executor branch', unhandled, UNHANDLED],
        ['only a stub', stubs, STUBS],
        ['a static effect no engine code reads', unread, UNREAD_STATIC],
    ])('finds nothing new with %s', (_name, found, known) => {
        const fresh = [...found].filter(([type]) => !known.includes(type));
        expect(fresh.length, `These effects do nothing:\n${list(fresh)}`).toBe(0);
        expect(known.filter(type => !found.has(type)), 'fixed: remove them from the list').toEqual([]);
        expect(new Set(known).size, 'duplicates in the list').toBe(known.length);
    });

    it('can fail: reports an unknown type wherever an effect can be written', () => {
        const bad = { type: 'summon_moon' };
        const fails = (ability: any, type = 'Character') => {
            const found = findProblems([{ fullName: 'Fake', type }], () => [ability]);
            return [...found.unhandled.keys(), ...found.unread.keys()];
        };
        for (const effect of [
            bad,
            { type: 'sequence', effects: [bad] },
            { type: 'conditional', condition: { type: 'some_condition' }, effect: { type: 'draw' }, else: bad },
            { type: 'choose_one', options: [{ effects: [bad] }] },
        ]) {
            expect(fails({ type: 'triggered', effects: [effect] })).toEqual(['summon_moon']);
        }
        expect(fails({ type: 'static', effects: [bad] })).toEqual(['summon_moon']);
        expect(fails({ type: 'static', effects: [bad] }, 'Action')).toEqual(['summon_moon']);
        // The default's guess from the name leads to a family without a branch for it.
        expect(fails({ type: 'triggered', effects: [{ type: 'draw_the_moon' }] })).toEqual(['draw_the_moon']);
        // …and it stays quiet about types that work, and about the types of targets.
        expect(fails({ type: 'triggered', effects: [{ type: 'draw', target: { type: 'nobody' } }] })).toEqual([]);
        expect(fails({ type: 'triggered', effects: [{ type: 'play_that_card' }] })).toEqual([]);
        expect(SWITCH_BRANCHES.size).toBeGreaterThan(15);
        expect(STUBBED.size).toBeGreaterThan(0);
    });
});
