import { AbilityDefinition, generateAbilityId } from './parser-utils';
import { Card } from '../models';
import { knownEffects, parseTrigger } from './triggered/event-clause';
import { parseStaticEffects } from './static-effect-parser';

type Parse = (text: string, card: Card, abilities: AbilityDefinition[]) => boolean;

/**
 * "[<effect>.] Whenever <something happens> this turn, <effect>." on an action or an activated ability:
 * resolving it sets up a trigger that lasts for the turn (Who's With Me?, 99 Puppies). The trigger
 * belongs to the character chosen before it ("whenever THEY challenge") or, `anywhere`, to the card
 * itself, which is in the discard by then.
 */
export function parseThisTurnTrigger(text: string, card: Card, abilities: AbilityDefinition[], parse: Parse): boolean {
    // Wisdom of the Willow says it the other way round
    const worded = text.replace(/^For the rest of this turn, whenever ([^,.]+),/, 'Whenever $1 this turn,');
    const m = worded.match(/^(?:([^.]+\.) )?(Whenever ([^,.]+) this turn, ([^.]+)\.?)$/);
    if (!m || (!m[1] && card.type !== 'Action')) return false;
    const [, before, rawText, clause, reward] = m;

    const chosen = /^they /.test(clause);
    const trigger = parseTrigger(clause.replace(/^they (\w+)/, 'this character $1s'));
    const effects = parseStaticEffects(reward);
    if (!trigger || effects.length === 0) return false;

    const shell: AbilityDefinition[] = [];
    const first = before ? knownEffects(before) : [];
    if (!first && (!parse(before, card, shell) || shell.length !== 1 || shell[0].type !== 'activated')) return false;
    const ability: any = shell[0]
        ?? { id: generateAbilityId(), cardId: card.id.toString(), type: 'activated', costs: [], effects: first };
    ability.effects = [...ability.effects, {
        type: 'grant_triggered_ability',
        target: { type: chosen ? 'same_target' : 'self' },
        ability: { ...trigger, effects, rawText, ...(!chosen && { anywhere: true }) },
        duration: 'turn',
    }];
    ability.rawText = text;
    abilities.push(ability);
    return true;
}
