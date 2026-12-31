import type { AbilityDefinition, Card } from './parser-utils';
import { generateAbilityId } from './parser-utils';
import { parseGrantedAbility } from './granted-ability';
import { parseStaticEffects } from './static-effect-parser';
import { parseTrigger } from './triggered/event-clause';
import { outcome, when } from './whole-bodies';

const gets = (amount: string, who = 'self') => ({ type: 'get_ink_drops', amount: Number(amount), target: { type: who } });

type Text = [RegExp, (m: RegExpMatchArray) => any[] | null];

function read(texts: Text[], text: string): any[] | null {
    for (const [pattern, build] of texts) {
        const m = text.trim().match(pattern);
        if (m) return build(m);
    }
    return null;
}

const EFFECTS: Text[] = [
    [/^get (\d+) ink drops?\.?$/i, m => [gets(m[1])]],
    // There are two players, so the other one is the opponent
    [/^you and another chosen player each get (\d+) ink drops?\.?$/i, m => [gets(m[1]), gets(m[1], 'chosen_opponent')]],
    [/^each player gets (\d+) ink drops?(?: and gains (\d+) lore)?\.?$/i, m => [
        gets(m[1], 'all_players'),
        ...(m[2] ? [{ type: 'gain_lore', amount: Number(m[2]), target: { type: 'all_players' } }] : []),
    ]],
    // Baymax - Amped Up: asked by getInkDrops
    [/^if you would get an ink drop, you may put the top card of your deck into your inkwell facedown and exerted instead\.?$/i, () => [{
        type: 'instead_of_ink_drops',
        effect: { type: 'put_into_inkwell', target: { type: 'top_card_of_deck' }, exerted: true, optional: true },
    }]],
    // Baloo - Delivery Pilot, without his "unless"
    [/^this character can't quest or challenge\.?$/i, () => [
        { type: 'restriction', restriction: 'cant_challenge_or_quest', target: { type: 'self' } },
    ]],
    // Bobby Zimuruski - Soundboard Whiz
    [/^your items named ([^“]+) gain “(.+)”\.?$/i, m => {
        const granted = parseGrantedAbility(m[2]);
        return granted && [{ ...granted, target: { type: 'all_items', filter: { mine: true, name: m[1] } } }];
    }],
];

/** "Get 2 ink drops.", "Each player gets 1 ink drop." and the like, and nothing else. */
export const parseInkDrops = (text: string): any[] | null => read(EFFECTS, text);

/** Whole texts after a trigger or a cost. */
const ABILITY_BODIES: Text[] = [
    // Blinding Chem Ball, Prototype Chem Ball
    [/^you may get (\d+) ink drops?\. If you do, ([^.]+)\.?$/i, m => {
        const reward = parseStaticEffects(m[2]);
        return reward.length ? [{ ...gets(m[1]), optional: true }, when(outcome('got_ink_drops'), ...reward)] : null;
    }],
    [/^banish this item\.?$/i, () => [{ type: 'banish', target: { type: 'self' } }]],
    // Honey Lemon - Testing the Limits
    [/^you may banish chosen item of yours\. If you do, draw a card and get (\d+) ink drops?\.?$/i, m => [
        { type: 'banish', target: { type: 'chosen_item', filter: { mine: true }, upTo: true } },
        when(outcome('banished'), { type: 'draw', amount: 1 }, gets(m[1])),
    ]],
    // Yama - Notorious Criminal: goes on if she leaves play
    [/^(whenever ([^,.]+) this turn, (get \d+ ink drops?)\.?)$/i, m => {
        const trigger = parseTrigger(m[2]);
        return trigger && [{
            type: 'grant_triggered_ability', target: { type: 'self' }, duration: 'turn',
            ability: { ...trigger, effects: parseInkDrops(m[3]), rawText: m[1], anywhere: true },
        }];
    }],
    // Wasabi - Called into Battle
    [/^deal damage equal to this character's ¤ to another chosen character\.?$/i, () => [{
        type: 'damage_from_trigger', amount: { type: 'attribute_of_self', attribute: 'strength' },
        target: { type: 'chosen_character', filter: { other: true } },
    }]],
];

export const parseInkDropAbility = (body: string): any[] | null => read(ABILITY_BODIES, body);

/** Whole texts of actions. */
const ACTIONS: Text[] = [
    // The opponent chooses, so what the modes say is put the way they see it
    [/^chosen opponent chooses one: • They reveal their hand and discard a card of your choice\. They get (\d+) ink drops?\. • You draw a card and get (\d+) ink drops?\.?$/i, m => {
        // Inside itself, back to the player of the action
        const opponentDoes = (...effects: any[]) => ({ type: 'opponent_does', effect: { type: 'sequence', effects } });
        return [opponentDoes({
            type: 'choose_one',
            options: [
                {
                    text: `Reveal your hand and discard a card of your opponent's choice. You get ${m[1]} ink drops.`,
                    effects: [opponentDoes({ type: 'opponent_reveal_and_discard' }), gets(m[1])],
                },
                {
                    text: `Your opponent draws a card and gets ${m[2]} ink drops.`,
                    effects: [opponentDoes({ type: 'draw', amount: 1 }, gets(m[2]))],
                },
            ],
        })];
    }],
    [/^chosen character of yours takes no damage while challenging this turn\.?$/i, () => [{
        type: 'restriction', restriction: 'no_damage_while_challenging', duration: 'turn',
        target: { type: 'chosen_character', filter: { mine: true } },
    }]],
];

export const parseInkDropAction = (text: string): any[] | null => read(ACTIONS, text);

/**
 * "Get 3 ink drops." as all an action does, and "<something>. Get 1 ink drop." or "… and get 1 ink drop."
 * next to an effect that `parse` reads. Texts where something decides whether the player gets them are left alone.
 * @returns whether nothing more has to read the text. If the rest of it can't be read, neither is this: a card
 *   that only gives the ink drops would look like it works.
 */
export function parseWithInkDrops(
    text: string, card: Card, abilities: AbilityDefinition[],
    parse: (text: string, card: Card, abilities: AbilityDefinition[]) => void,
): boolean {
    const alone = card.type === 'Action' && parseInkDrops(text);
    if (alone) {
        abilities.push({
            id: generateAbilityId(), cardId: card.id?.toString(), type: 'activated', costs: [], effects: alone, rawText: text,
        } as any);
        return true;
    }
    const m = text.match(/^(.+?)(?:\. (If you do, )?| and )((?:you and another chosen player each )?get \d+ ink drops?)\.?$/i);
    const [, before, ifYouDo, drops] = m ?? [];
    if (!m || /\b(?:if|unless)\b|[•“]/i.test(before) || (!ifYouDo && /\bmay\b/i.test(before))) return false;
    const rest: AbilityDefinition[] = [];
    parse(`${before}.`, card, rest);
    const effects: any[] = rest.length === 1 ? rest[0].effects ?? [] : [];
    // "You may return an item card from your discard to your hand. If you do, …" (Honey Lemon - Ingenious Researcher)
    const did = ifYouDo && effects.length === 1 && effects[0].type === 'return_from_discard' && outcome('returned');
    if (effects.length && (did || !ifYouDo)) {
        const got = parseInkDrops(drops)!;
        abilities.push({ ...rest[0], effects: [...effects, ...(did ? [when(did, ...got)] : got)], rawText: text } as any);
    }
    return true;
}
