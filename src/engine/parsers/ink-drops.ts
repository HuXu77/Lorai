import type { AbilityDefinition, Card } from './parser-utils';
import { generateAbilityId } from './parser-utils';
import { outcome, when } from './whole-bodies';

const effect = (amount: string) => ({ type: 'get_ink_drops', amount: Number(amount), target: { type: 'self' } });

/** "Get 2 ink drops.", and nothing else. */
export function parseInkDrops(text: string): any[] | null {
    const m = text.trim().match(/^get (\d+) ink drops?\.?$/i);
    return m && [effect(m[1])];
}

/**
 * "Get 3 ink drops." as all an action does, and "<something>. Get 1 ink drop." or "… and get 1 ink drop."
 * next to an effect that `parse` reads. Texts where something decides whether the player gets them are left alone.
 * @returns whether nothing more has to read the text. If the rest of it can't be read, neither is this: a card
 *   that only gives the ink drops would look like it works (Pushing Boundaries).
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
    const m = text.match(/^(.+?)(?:\. (If you do, )?| and )get (\d+) ink drops?\.?$/i);
    const [, before, ifYouDo, amount] = m ?? [];
    if (!m || /\b(?:if|unless)\b|[•“]/i.test(before) || (!ifYouDo && /\bmay\b/i.test(before))) return false;
    const rest: AbilityDefinition[] = [];
    parse(`${before}.`, card, rest);
    const effects: any[] = rest.length === 1 ? rest[0].effects ?? [] : [];
    // "You may return an item card from your discard to your hand. If you do, …" (Honey Lemon - Ingenious Researcher)
    const did = ifYouDo && effects.length === 1 && effects[0].type === 'return_from_discard' && outcome('returned');
    if (effects.length && (did || !ifYouDo)) {
        abilities.push({ ...rest[0], effects: [...effects, did ? when(did, effect(amount)) : effect(amount)], rawText: text } as any);
    }
    return true;
}
