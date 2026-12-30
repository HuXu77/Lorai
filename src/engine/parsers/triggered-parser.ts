import { AbilityDefinition, Card } from './parser-utils';
import { getTriggerPatterns } from './triggered/index';

export function parseTriggered(text: string, card: Card, abilities: AbilityDefinition[]): boolean {
    console.log(`[DEBUG-PARSER] Entering parseTriggered: "${text.substring(0, 30)}..."`);
    // Normalize text to handle newlines
    let cleanText = text.replace(/\\n/g, ' ').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();


    let turnCondition: any = undefined;

    // Text cleaners (for simplification)
    // Handle "During your turn" prefix
    if (text.match(/^(?:once )?during your turn, (.+)/i)) {
        const remaining = text.match(/^(?:once )?during your turn, (.+)/i)![1];
        // Re-normalize the remaining text
        cleanText = remaining.replace(/\\n/g, ' ').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
        turnCondition = 'during_your_turn';
    }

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


    // 0. Check Pattern Table (Refactoring Phase 4)
    const patterns = getTriggerPatterns();
    console.log(`[DEBUG-PARSER] Processing Text: "${cleanText.substring(0, 50)}..."`);

    for (let i = 0; i < patterns.length; i++) {
        const { pattern, handler } = patterns[i];

        const match = cleanText.match(pattern);
        if (match) {
            try {
                const result = handler(match, card, text); // Pass original text for rawText
                if (result) {
                    console.log(`[DEBUG-PARSER] Match Pattern ${i}: `, Array.isArray(result) ? result.length : 1, 'abilities');
                    if (turnCondition || shiftCondition) {
                        const conditionsObj: any[] = [];
                        if (turnCondition) conditionsObj.push({ type: turnCondition });
                        if (shiftCondition) conditionsObj.push({ type: 'played_via_shift' });

                        if (Array.isArray(result)) {
                            result.forEach(ability => {
                                if (!ability.eventConditions) ability.eventConditions = [];
                                ability.eventConditions.push(...conditionsObj);
                            });
                        } else {
                            if (!result.eventConditions) result.eventConditions = [];
                            result.eventConditions.push(...conditionsObj);
                        }
                    }

                    // Handle both single ability and array of abilities (compound patterns)
                    if (Array.isArray(result)) {
                        abilities.push(...result);
                    } else {
                        abilities.push(result);
                    }
                    return true;
                } else {
                    console.log(`[DEBUG-PARSER] Handler returned NULL for pattern ${i}`);
                }
            } catch (e) {
                console.log(`[DEBUG-PARSER] CAUGHT ERROR pattern ${i}:`, e);
                console.error(`[TRIGGER-ERROR] Handler ${i} failed for text "${text}":`, e);
            }
        }
    }

    console.log(`[DEBUG-PARSER] No match found for: "${cleanText}"`);
    return false;
}
