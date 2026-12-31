import { AbilityDefinition, Card, GameEvent } from './parser-utils';
import { getTriggerPatterns } from './triggered/index';
import { parseEventClause } from './triggered/event-clause';
import { splitTurnPrefix } from './triggered/turn-prefix';

export function parseTriggered(text: string, card: Card, abilities: AbilityDefinition[]): boolean {
    // Normalize text to handle newlines
    let cleanText = text.replace(/\\n/g, ' ').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();


    // "Once during your turn, …", "During an opponent's turn, whenever …"
    const prefix = splitTurnPrefix(cleanText);
    cleanText = prefix.rest;

    // Handle Shift condition
    let shiftCondition = false;
    // We strip it so the remaining text matches standard patterns
    const shiftPattern1 = /, if you used shift to play (?:her|him|it|them|this character)(, )?/i;
    const shiftPattern2 = /^If you used Shift to play this character, /i;
    
    if (cleanText.match(shiftPattern1)) {
        cleanText = cleanText.replace(shiftPattern1, (match, comma) => comma ? ', ' : '');
        shiftCondition = true;
    } else if (cleanText.match(shiftPattern2)) {
        cleanText = cleanText.replace(shiftPattern2, '');
        shiftCondition = true;
    }


    const add = (result: AbilityDefinition | AbilityDefinition[]): true => {
        const conditions: any[] = [];
        if (prefix.condition) conditions.push({ type: prefix.condition });
        if (shiftCondition) conditions.push({ type: 'played_via_shift' });
        for (const ability of [result].flat()) {
            if (conditions.length > 0) ability.eventConditions = [...(ability.eventConditions ?? []), ...conditions];
            if (prefix.oncePerTurn) ability.oncePerTurn = true;
            if (prefix.timesPerTurn) ability.timesPerTurn = prefix.timesPerTurn;
            abilities.push(ability);
        }
        return true;
    };

    const wellKnown = parseEventClause(cleanText, card, text, true);
    if (wellKnown) return add(wellKnown);

    for (const [i, { pattern, handler }] of getTriggerPatterns().entries()) {
        const match = cleanText.match(pattern);
        if (!match) continue;
        try {
            const result = handler(match, card, text); // Pass original text for rawText
            if (result && !isMisreadAsPlay(cleanText, result)) return add(result);
        } catch (e) {
            console.error(`[TRIGGER-ERROR] Handler ${i} failed for text "${text}":`, e);
        }
    }

    const result = parseEventClause(cleanText, card, text);
    return result ? add(result) : false;
}

/**
 * Many patterns match only the effect ("exert chosen … character") and assume it happens when the
 * card is played. That is wrong for "Whenever this character quests, …": leave it to a later pattern.
 */
function isMisreadAsPlay(text: string, result: AbilityDefinition | AbilityDefinition[]): boolean {
    const clause = text.match(/^when(?:ever)? ([^,]+),/i)?.[1];
    return !!clause && !/\b(?:play(?:s|ed)?|shift)\b/i.test(clause)
        && [result].flat().some(ability => ability.event === GameEvent.CARD_PLAYED);
}
