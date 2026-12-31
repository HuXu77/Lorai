import { parseActivated } from './activated-parser';
import { knownEffects, parseTrigger } from './triggered/event-clause';

/** A quoted ability with a cost: "⟳, 1 ⬡ — Draw a card and gain 1 lore". */
const ACTIVATED = /^(?:⟳|\d+ ⬡)[^—]* — /;

/** Does this text give characters an ability of their own, which would otherwise be read as this card's? */
export const grantsAbility = (text: string): boolean => / gains? (?:[^“”.,]+ and )?“/.test(text);

/** “⟳ — Draw a card” or “Whenever this character …, …”, without the quotes, as an effect that grants it. */
export function parseGrantedAbility(quoted: string): any | null {
    if (ACTIVATED.test(quoted)) {
        const found: any[] = [];
        // The ability belongs to a character, whatever card grants it
        parseActivated(quoted, { id: 0, name: '', type: 'Character' } as any, found);
        if (found.length !== 1 || !found[0].effects?.length) return null;
        const { costs, effects } = found[0];
        return { type: 'grant_activated_ability', ability: { type: 'activated', costs, effects, rawText: quoted } };
    }
    const [, clause, reward] = quoted.match(/^When(?:ever)? ([^,]+), (.+)$/) ?? [];
    const trigger = clause && parseTrigger(clause);
    const effects = trigger && (/^draw a card$/i.test(reward) ? [{ type: 'draw', amount: 1 }] : knownEffects(reward));
    return trigger && effects ? { type: 'grant_triggered_ability', ability: { ...trigger, effects, rawText: quoted } } : null;
}
