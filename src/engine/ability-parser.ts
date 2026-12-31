/**
 * NEW Parser: Convert card text into structured ability definitions
 * Replaces old EffectParser with modern event-driven architecture
 */

import { Card } from './models';
import { AbilityDefinition, TriggeredAbility, StaticAbility, ActivatedAbility } from './abilities/types';
import { parseTriggered } from './parsers/triggered-parser';
import { startsWithTrigger } from './parsers/triggered/turn-prefix';
import { parseActivated } from './parsers/activated-parser';
import { parseStatic } from './parsers/static-parser';
import { parseOutcomeAction } from './parsers/outcome-parser';
import { parseWithInkDrops } from './parsers/ink-drops';
import { parseKeywords } from './parsers/keyword-parser';
import { printedCost } from './parsers/ability-cost';
import { generateAbilityId } from './parsers/parser-utils';
import { GameEvent } from './abilities/events';
import { stripAbilityName } from './parsers/ability-cleaner';
import { ManualOverrides } from './parsers/manual-overrides';
import { extractGate, hasLegacyCondition, parseClause } from './conditions';
import { extractPartialGate, PartialGate } from './conditions/partial';

/**
 * Detect ability duration based on text patterns
 */
function detectAbilityDuration(text: string): 'permanent' | 'until_end_of_turn' | 'next_turn_start' | 'while_condition' | undefined {
    const lowerText = text.toLowerCase();

    // Specific duration: Until next turn start
    if (lowerText.includes('until the start of your next turn')) {
        return 'next_turn_start';
    }

    // Check for temporary duration markers (End of Turn)
    if (lowerText.includes('this turn') || lowerText.includes('until the end of turn') || lowerText.includes('for the rest of this turn')) {
        return 'until_end_of_turn';
    }

    // Check for conditional/while effects
    if (lowerText.startsWith('while ') || lowerText.includes(' while ')) {
        return 'while_condition';
    }

    // Default to permanent
    return 'permanent';
}

const LASTING = ['modify_stats', 'grant_keyword', 'remove_keyword', 'restriction', 'grant_ability'];

/** An effect whose own parser missed the "until the start of your next turn" would end with this turn. */
function lastUntilNextTurn(effect: any): void {
    if (LASTING.includes(effect.type) && [undefined, 'permanent'].includes(effect.duration)) effect.duration = 'until_next_turn_start';
    effect.effects?.forEach(lastUntilNextTurn);
}

// Debug logging: Enable with PARSER_LOG=true
export const PARSER_LOG = process.env.PARSER_LOG === 'true';
export function log(...args: any[]) {
    if (PARSER_LOG) {
        console.log('[PARSER]', ...args);
    }
}

// Debug mode: Throw errors on parse failures for easier debugging
// Enable with: PARSER_DEBUG=true npm test
export const PARSER_DEBUG_MODE = process.env.PARSER_DEBUG === 'true';
// Re-export for test utilities
export type { AbilityDefinition, TriggeredAbility, StaticAbility, ActivatedAbility } from './abilities/types';

/**
 * Parse card text to AbilityDefinitions (NEW FORMAT)
 * 
 * This is the new parser that outputs event-driven ability definitions.
 */

export function parseToAbilityDefinition(card: Card): AbilityDefinition[] {
    if (ManualOverrides[card.fullName]) {
        console.log(`[DEBUG-FLOW] Manual Override found for ${card.fullName}`);
        return ManualOverrides[card.fullName].map((def, index) => ({
            id: `${card.id}_override_${index}`,
            cardId: card.id,
            rawText: def.rawText || card.fullText || (card as any).text?.join('\n') || `Manual Override for ${card.fullName}`,
            type: def.type || 'static',
            effects: def.effects || [],
            ...def
        } as AbilityDefinition));
    }

    const abilities: AbilityDefinition[] = [];
    console.log(`[DEBUG-FLOW] parseToAbilityDefinition called for ${card.name}`);
    if (PARSER_LOG) {
        log(`\n=== PARSING CARD: ${card.name}  ===`);
    }

    // Extract text from abilities array OR fullTextSections (for songs)
    // For triggered abilities, prefer 'effect' field (cleaner text without ability name)
    // Otherwise use 'fullText' for backward compatibility
    let abilityTexts: (string | { text: string; usingFullText: boolean })[] = [];

    if (card.abilities && card.abilities.length > 0) {
        // Regular cards with abilities array
        abilityTexts = card.abilities.map((a: any) => {
            // Handle simple string abilities (test data format)
            if (typeof a === 'string') {
                return a; // Return as-is, will need stripping
            }

            const ability = a;

            // NEW: Handle structured keywords (from test generator)
            // Keywords have type: "keyword", keyword: "Shift", fullText with reminder text
            if (ability.type === 'keyword' && ability.keyword) {
                // Use fullText but strip reminder text in parentheses
                // This preserves symbols like ⬡ that are part of the keyword's fullText
                // Fallback to keyword name if fullText is missing (fixes tests with incomplete data)
                let text = ability.fullText || ability.keyword || '';
                // Strip reminder text in parentheses for keywords
                text = text.replace(/\([^)]+\)/g, '').trim();
                console.log(`[KEYWORD EXTRACTION] ${ability.keyword}: "${text}"`);
                // If ability has a 'name' field (caps names like FRESH INK), strip it from fullText
                if (ability.name && text.includes(ability.name)) {
                    // Remove the name from the beginning of the text
                    text = text.replace(new RegExp(`^${ability.name}\\s*`, 'i'), '').trim();
                }
                return { text, usingFullText: true, name: ability.name }; // Treat as using fullText for stripping
            }

            // IMPROVED: Prefer 'effect' field (clean text without ability name)
            // Falls back to 'fullText' for keywords (Singer, Bodyguard, etc.)
            let text = ability.effect || ability.fullText || '';

            // PHASE 7D: If ability has a 'name' field (caps names like FRESH INK), strip it from fullText
            if (ability.name && text.includes(ability.name)) {
                log(`    Stripping ability name: "${ability.name}"`);
                // Remove the name from the beginning of the text
                text = text.replace(new RegExp(`^${ability.name}\\s*`, 'i'), '').trim();
                log(`    After name strip: "${text.substring(0, 100)}..."`);
            }

            // Track if we're using fullText (will need stripping)
            const usingFullText = !ability.effect && ability.fullText;

            // Reconstruct cost for activated abilities if separated (common in test data)
            // allCards.json uses 'costsText' field, not 'cost' object
            const costField = (ability as any).costsText || ability.cost;
            if (costField && !text.includes('—')) {
                let costStr = '';

                // If it's a string (costsText), use it directly
                if (typeof costField === 'string') {
                    costStr = costField;
                    log(`    Reconstructing cost from costsText: "${costStr}"`);
                } else if (typeof costField === 'object') {
                    // Legacy cost object format
                    if (costField.ink) costStr += `${costField.ink} \u2B21`;
                    if (costField.exert) costStr += (costStr ? ', ' : '') + '\u27F3';
                    log(`    Reconstructing cost from cost object: "${costStr}"`);
                }

                if (costStr) {
                    text = `${costStr} — ${text}`;
                    log(`    After cost reconstruction: "${text.substring(0, 100)}..."`);
                }
            }

            return { text, usingFullText, name: ability.name };
        }).filter(item => {
            if (typeof item === 'string') return item.length > 0;
            return item.text.length > 0;
        });

        // IMPORTANT: For Songs, also append fullTextSections if present
        // Songs have Singer ability in abilities array, but main effect in fullTextSections
        // Only merge for actual Songs (Action cards with Singer ability)
        if ((card as any).fullTextSections && (card as any).fullTextSections.length > 0) {
            const sections = (card as any).fullTextSections.filter((t: string) => t && t.length > 0);

            // Detect if this is a Song: an Action whose text offers the sing discount.
            //
            // The reminder text can live in EITHER place:
            //  - classic Singer songs put it on the ability ("A character with cost N or
            //    more can ⟳ to sing this song for free.")
            //  - "Sing Together" songs carry a `keyword` ability with an EMPTY `effect`
            //    and keep the reminder in fullTextSections instead.
            // Checking only the abilities array missed the whole Sing Together family, so
            // their sections were never merged and the song's real effect was silently
            // dropped — the card could be sung but did nothing (APP-701).
            const singRe = /sing this song/i;
            const isSong = card.type === 'Action' && (
                card.abilities.some((a: any) =>
                    singRe.test(a.effect || a.fullText || '') ||
                    /^sing together$/i.test(a.keyword || '')
                ) ||
                sections.some((s: string) => singRe.test(s))
            );

            // Only merge additional sections for Songs
            if (isSong && sections.length > card.abilities.length) {
                log(`Found ${sections.length} fullTextSections vs ${card.abilities.length} abilities - merging additional sections (Song)`);
                abilityTexts = [...abilityTexts, ...sections];
            } else if (card.type === 'Action' && !isSong) {
                // "You pay 1 ⬡ less to play this action." is its ability; what it does is only a section.
                const plain = (text: string) => text.replace(/\s+/g, ' ').trim();
                const known = card.abilities.map((a: any) => plain(a.fullText ?? ''));
                abilityTexts = [...abilityTexts, ...sections.filter((s: string) => !known.includes(plain(s)))];
            }
        }
    } else if ((card as any).fullTextSections && (card as any).fullTextSections.length > 0) {
        // Songs and other cards that use fullTextSections instead of abilities array
        // These are already clean text, return as strings
        log(`Found ${(card as any).fullTextSections.length} fullTextSections (no abilities array)`);
        log(`DEBUG: fullTextSections content: ${JSON.stringify((card as any).fullTextSections)}`);
        abilityTexts = (card as any).fullTextSections.filter((t: string) => t && t.length > 0);
        log(`DEBUG: abilityTexts length: ${abilityTexts.length}`);
    }

    // Fallback: If no structured abilities found but fullText is present (legacy/test manual mocks)
    if (abilityTexts.length === 0 && (card as any).fullText) {
        log(`No structured abilities found, using fullText fallback: "${(card as any).fullText.substring(0, 50)}..."`);
        abilityTexts = [(card as any).fullText];
    }

    // Skip if no abilities
    if (abilityTexts.length === 0) {
        return abilities;
    }

    // Process each ability text
    for (let i = 0; i < abilityTexts.length; i++) {
        const item = abilityTexts[i];
        let text: string;
        let usingFullText = false;
        let abilityName: string | undefined;

        if (typeof item === 'string') {
            text = item;
        } else {
            text = item.text;
            usingFullText = item.usingFullText;
            abilityName = (item as any).name;
        }

        log(`\nProcessing ability ${i + 1}:`);
        log(`  Original: "${text.substring(0, 100)}${text.length > 100 ? '...' : ''}"`);

        // PREPROCESSING: Strip reminder text in parentheses
        // This helps patterns match without interference from explanatory text
        const beforeReminder = text;

        // Exception: Sing ability text often appears as reminder text but IS the ability (e.g. Part of Your World)
        // We match extremely broadly to catch variations "can . to sing"
        // LOGGING to debug specific failure
        const isSingAbility = text.match(/sing this song/i);
        // console.log(`DEBUG: Checking Sing Ability for ["${text.substring(0, 50)}..."]: ${!!isSingAbility}`);

        if (!isSingAbility) {
            text = text.replace(/\([^)]+\)/g, '').trim();
        }

        if (beforeReminder !== text) {
            log(`  After reminder strip: "${text.substring(0, 100)}..."`);
        }

        // PREPROCESSING: Strip ability name ONLY if using fullText OR if it's a raw string (legacy/test data)
        // If we have the clean 'effect' field, no stripping needed!
        if (usingFullText || typeof item === 'string') {
            const beforeStrip = text;
            text = stripAbilityName(text);
            // An action has no ability names, but its first words can be mistaken for one ("Shuffle your deck").
            const whole = beforeStrip.replace(/\s+/g, ' ').trim();
            if (card.type === 'Action' && (/^For the rest of this turn, /.test(whole) || parseOutcomeAction(whole, card, []))) text = whole;
            if (beforeStrip !== text) {
                log(`  After name strip: "${text.substring(0, 100)}..."`);
            }
        }

        // Normalize whitespace: replace newlines and multiple spaces with single space
        text = text.replace(/\s+/g, ' ').trim();

        // NOTE: Removed skip logic for sing cost abilities - Song cards need these parsed!
        // Previously we skipped text matching "a character with cost X or more can ⟳ to sing this song"
        // but this was the ONLY ability for many Song cards, so we were skipping valid abilities.

        // Handle compound effects: split on "then" and parse each part
        // Special case: "Name a card, then reveal" should be treated as one unit to preserve context
        if (text.match(/Name a card, then reveal/i)) {
            text = text.replace(/Name a card, then reveal/i, "Name a card and reveal");
        }

        // BATCH 41: Do NOT split by "then" globally.
        // This breaks Activated Abilities where the cost applies to the whole sequence.
        // Instead, let individual parsers (parseActivated, parseTriggered, parseStatic) handle "then" splitting if appropriate.
        // const parts = text.split(/,?\s+then\s+/i);

        // for (const part of parts) {
        //    parseAbilityPart(part.trim(), card, abilities);
        // }

        const beforeCount = abilities.length;
        parseGatedAbility(text.trim(), card, abilities);
        // Whichever parser read the effect, the cost is what is printed before the "—".
        const costs = card.type !== 'Action' && printedCost(text);
        if (costs) {
            for (const ability of abilities.slice(beforeCount) as any[]) {
                ability.type = 'activated';
                ability.costs = costs;
                delete ability.cost;
            }
        }
        // Tag the abilities produced from this text with their source ability name
        // (e.g. "GET A CLUE"), so the UI can show it as a reference in prompts.
        if (abilityName) {
            for (let j = beforeCount; j < abilities.length; j++) {
                if (!abilities[j].abilityName) {
                    abilities[j].abilityName = abilityName;
                }
            }
        }
    }

    for (const ability of abilities) gateModes(ability.effects);

    // POST-PROCESSING: Add duration to all abilities based on text patterns
    // Apply to ALL ability types (triggered, activated, static) since effects can be temporary
    for (const ability of abilities as any[]) {
        // What a card costs is not something it does, on an action either (Seeking the Half Crown).
        if (ability.effects?.length && ability.effects.every((e: any) => e.type === 'cost_reduction_per_character')) {
            ability.type = 'static';
        }
        if (!ability.duration) {
            ability.duration = detectAbilityDuration(ability.rawText);
        }
        if (ability.type !== 'static' && ability.duration === 'next_turn_start') ability.effects?.forEach(lastUntilNextTurn);
    }

    console.log(`[PARSE COMPLETE] ${card.name}: returning ${abilities.length} abilities`, abilities.map((a: any) => ({ type: a.type, keyword: a.keyword, trigger: a.trigger })));
    return abilities;
}

/** The clause goes in front, where the gate is read, and a trigger is written as one. */
const CLAUSE_LAST: [RegExp, string][] = [
    // Basil - Great Mouse Detective
    [/^(If you used Shift to play this character), (.+) when s?he enters play\.?$/i, 'When you play this character, $1, $2.'],
    // Omnidroid - Ultimate Iteration
    [/^When you shift this character, (.+)$/i, 'When you play this character, if you used Shift to play this character, $1'],
    // LeFou - Opportunistic Flunky
    [/^.*?During your turn, (you may play this character for free) (if .+?)\.?$/i, '$2, $1.'],
];

/**
 * Parse an ability, lifting a leading "if …" clause into `gate` (see engine/conditions).
 *
 * The clause is removed before pattern matching so "When you play this character, if X, draw a
 * card" needs only the pattern for "When you play this character, draw a card". Abilities whose
 * own parser already represents the condition are left exactly as they were.
 */
function parseGatedAbility(text: string, card: Card, abilities: AbilityDefinition[]): void {
    for (const [pattern, reworded] of CLAUSE_LAST) {
        if (!pattern.test(text)) continue;
        const parsed: AbilityDefinition[] = [];
        parseGatedAbility(text.replace(pattern, reworded), card, parsed);
        // The text as printed no longer says that the trigger is this card's own.
        abilities.push(...parsed.map(ability => ({
            ...ability, rawText: text,
            ...(ability.type === 'triggered' && { triggerFilter: { ...(ability as any).triggerFilter, target: 'self' } }),
        } as AbilityDefinition)));
        return;
    }

    // "During your turn, the first time you move a character here, …"; "The first time … each turn, …"
    const firstTime = text.replace(/^During your turn, the first time /i, 'Once during your turn, whenever ')
        .replace(/^The first time ([^,.]+) each turn,/i, 'Once per turn, whenever $1,');
    // Flotsam: the same as that ability on each Jetsam, for as long as Flotsam is in play
    // "During an opponent's turn, while this character is exerted, …": the clause first
    const clauseFirst = firstTime.replace(/^(During (?:an opponent's turn|opponents' turns)), (while [^,.]+), /i,
        (_all, turn, clause) => `${clause[0].toUpperCase()}${clause.slice(1)}, ${turn[0].toLowerCase()}${turn.slice(1)}, `);
    const eachOf = clauseFirst.replace(/^Your characters named (\w+) gain “When this character ([^,“”]+), return this card to your hand\.”$/,
        'Whenever one of your characters named $1 $2, return that card to your hand.');
    // "While you have 3 or more characters here, you may banish this location to …" (Pride Lands): the
    // clause is about using it, and no longer holds once the location is banished to pay for it.
    const usable = text.match(/^While ([^,.]+ here), you may (banish this location) to (.+)$/i);
    const usableWhile = usable && parseClause(usable[1]);
    if (eachOf !== text || usableWhile) {
        const parsed: AbilityDefinition[] = [];
        const reworded = usableWhile ? `Banish this location — ${usable![3].charAt(0).toUpperCase()}${usable![3].slice(1)}` : eachOf;
        parseGatedAbility(reworded, card, parsed);
        // "When this character …" in the printed text would make the event bus take it for Flotsam's own
        const rawText = eachOf === clauseFirst ? text : eachOf;
        abilities.push(...parsed.map(ability => ({ ...ability, rawText, ...(usableWhile && { usableWhile }) } as AbilityDefinition)));
        return;
    }

    // Look What You've Done, Mother Gothel - Evil as Ever: about the card itself, on its way from the hand
    const onDiscard = text.match(/^(?:(.+?\.) )?During your turn, when you discard this card, you may play (?:it|this character) from your discard\.?$/i);
    if (onDiscard) {
        if (onDiscard[1]) parseGatedAbility(onDiscard[1], card, abilities);
        abilities.push({
            id: generateAbilityId(), cardId: card.id?.toString(), type: 'triggered', event: GameEvent.CARD_DISCARDED,
            eventConditions: [{ type: 'during_your_turn' }, { type: 'is_self' }],
            effects: [{ type: 'play_from_discard', target: { type: 'self' }, free: false, optional: true }], rawText: text,
        } as any);
        return;
    }

    // Before the other parsers, which match the first or last sentence and drop the rest.
    if (parseWithInkDrops(text, card, abilities, parseGatedAbility)) return;
    if (card.type === 'Action' && parseOutcomeAction(text, card, abilities)) return;

    // "While C, she gets +1 ◊ and gains “Whenever …”": two abilities under one clause.
    const quoted = text.match(/^(While [^,.]+), (?:this character|she|he|it) (gets [^“]+?) and gains “((?:When|Whenever) [^”]+)”\.?$/);
    if (quoted) {
        const [, clause, buff, granted] = quoted;
        parseGatedAbility(`${clause}, this character ${buff}.`, card, abilities);
        parseGatedAbility(`${clause}, ${granted.charAt(0).toLowerCase()}${granted.slice(1)}`, card, abilities);
        return;
    }

    const extracted = extractGate(text);
    if (!extracted) {
        const asWritten: AbilityDefinition[] = [];
        parseAbilityPart(text, card, asWritten);
        const partial = hasLegacyCondition(asWritten, ['while_here']) ? null : extractPartialGate(text);
        const joined = partial && joinPartial(partial, text, card);
        abilities.push(...(joined ? [joined] : asWritten));
        return;
    }

    const asWritten: AbilityDefinition[] = [];
    parseAbilityPart(text, card, asWritten);
    if (asWritten.length > 0 && hasLegacyCondition(asWritten, ['while_here'])) {
        abilities.push(...asWritten);
        return;
    }

    // "While this character is exerted, your other Hero characters … unless they're being challenged"
    const second = extractGate(extracted.strippedText);
    const stripped: AbilityDefinition[] = [];
    parseAbilityPart((second ?? extracted).strippedText, card, stripped);
    for (const ability of stripped.length > 0 ? stripped : asWritten) {
        ability.gate = [...extracted.conditions, ...(second?.conditions ?? [])];
        // "If you discarded a card this turn, this character gains … this turn": the clause ends it.
        // An effect with a duration is taken for a one-shot, which a static ability never carries out.
        if (ability.type === 'static' && / this turn, /.test(text)) {
            for (const effect of ability.effects ?? []) if ((effect as any).duration === 'turn') delete (effect as any).duration;
        }
        // "Once during your turn, if C, you may …": without C there is nothing to use
        if (ability.type === 'activated' && /^Once /.test(text)) (ability as any).usableWhile = ability.gate;
        ability.rawText = text;
        abilities.push(ability);
    }
}

/** "Choose one: • X. • If C, Y.": a mode with its own clause does nothing when the clause fails. */
function gateModes(node: any): void {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'choose_one' && Array.isArray(node.options)) {
        for (const option of node.options) {
            const extracted = extractGate(option.text ?? '');
            if (!extracted || !option.effects?.length || hasLegacyCondition(option.effects)) continue;
            option.effects = [{
                type: 'conditional',
                condition: { type: 'gate', gate: extracted.conditions },
                effect: option.effects.length === 1 ? option.effects[0] : { type: 'sequence', effects: option.effects },
            }];
        }
    }
    Object.values(node).forEach(gateModes);
}

/**
 * Build the ability for a clause that governs only part of the text (see conditions/partial.ts).
 * Null unless both halves parse to one ability each, started by the same thing.
 */
function joinPartial(partial: PartialGate, text: string, card: Card): AbilityDefinition | null {
    const parseHalf = (half: string): AbilityDefinition | null => {
        const parsed: AbilityDefinition[] = [];
        parseGatedAbility(half, card, parsed);
        return parsed.length === 1 && parsed[0].effects?.length > 0 ? parsed[0] : null;
    };
    const base = parseHalf(partial.otherwise);
    const met = parseHalf(partial.whenMet);
    // The executor resolves `conditional`; a continuous effect is never executed.
    if (!base || !met || base.type === 'static' || base.type !== met.type || base.event !== met.event) return null;

    let whenMet: any[] = met.effects;
    let otherwise: any[] = base.effects;
    if (partial.redirect) {
        if (otherwise.some(e => e.type !== 'return_from_discard')) return null;
        otherwise = otherwise.map(e => ({ ...e, destination: partial.redirect }));
    }
    if (partial.modal) {
        const [modes] = whenMet;
        if (whenMet.length !== 1 || modes.type !== 'choose_one' || modes.options.length !== 2) return null;
        whenMet = modes.options.flatMap((option: any) => option.effects);
    }
    const asOne = (effects: any[]) => effects.length === 1 ? effects[0] : { type: 'sequence', effects };
    const conditional: any = {
        type: 'conditional',
        condition: { type: 'gate', gate: partial.conditions },
        effect: asOne(whenMet),
        ...(!partial.also && { else: asOne(otherwise) }),
    };
    return { ...base, effects: partial.also ? [...otherwise, conditional] : [conditional], rawText: text };
}

/**
 * Parse a single ability part (after splitting compounds)
 */
export function parseAbilityPart(text: string, card: Card, abilities: AbilityDefinition[]): void {
    // Early exit for empty text
    if (!text || text.length === 0) return;

    // Pattern: "When X and whenever Y, [effect]"
    // Example: "When you play this character and whenever she quests, you may play a character with cost 2 or less from your discard for free."
    // This should be ONE ability that triggers on BOTH events, not two separate abilities
    const compoundMatch = text.match(/^(When .+?) and (whenever .+?), (.+)$/i);
    if (compoundMatch) {
        const trigger1Text = compoundMatch[1]; // "When you play this character"
        const trigger2Text = compoundMatch[2]; // "whenever she quests"
        const effectText = compoundMatch[3]; // "you may play a character..."

        log(`  ** Detected compound ability: "${trigger1Text}" AND "${trigger2Text}"`);
        log(`     Effect: "${effectText}"`);

        // Instead of splitting, parse as a SINGLE ability with MULTIPLE events
        // We'll construct the full text and let the triggered parser handle it
        // The triggered parser should recognize this pattern and create an ability with events array

        // Try parsing the compound form directly first
        // This allows specific parsers (like on-play.ts) to handle it as one ability
        if (parseAbilityStructured(text, card, abilities)) {
            log(`  ✅ Compound ability parsed as single ability with multiple events`);
            return;
        }

        // Fallback: If no parser handles the compound form, split it
        // (This maintains backward compatibility if no parser pattern matches)
        log(`  ⚠️  No parser handled compound form, falling back to split`);
        const ability1 = `${trigger1Text}, ${effectText}`;
        const ability2 = `${trigger2Text.charAt(0).toUpperCase() + trigger2Text.slice(1)}, ${effectText}`;

        parseAbilityPart(ability1, card, abilities);
        parseAbilityPart(ability2, card, abilities);
        return;
    }


    // Dash Parr & Violet Parr - Super Siblings
    const either = text.match(/^Whenever this character quests or challenges, (.+)$/i);
    if (either) {
        for (const verb of ['quests', 'challenges another character']) parseAbilityPart(`Whenever this character ${verb}, ${either[1]}`, card, abilities);
        return;
    }

    // USE NEW STRUCTURED PARSER ONLY
    parseAbilityStructured(text, card, abilities);
}

export function parseAbilityStructured(text: string, card: Card, abilities: AbilityDefinition[]): boolean {
    log(`  >> Trying parseAbilityStructured on: "${text.substring(0, 80)}${text.length > 80 ? '...' : ''}"`);

    // 1. Activated Abilities (Check first to catch "Banish this item — Effect")
    log(`    Trying parseActivated...`);
    if (parseActivated(text, card, abilities)) {
        log(`    ✅ parseActivated succeeded`);
        if (text.includes("choose one") || text.includes("banished")) {
            console.log("[DEBUG PARSER] Hijacked by Activated Parser!");
        }
        return true;
    }

    // 2. Triggered Abilities
    log(`    Trying parseTriggered...`);
    // ==========================================================================
    // Phase 1: Check Triggered Abilities (on_play, on_quest, when challenged, etc.)
    // ==========================================================================

    // SPECIAL CASE: "During your turn, this character gains [keyword]" is a STATIC ability with a condition
    // NOT a triggered ability. Skip parseTriggered and let parseStatic handle it.
    if (!text.match(/^during your turn, this character gains/i)) {
        if (parseTriggered(text, card, abilities)) {
            log(`    ✅ parseTriggered succeeded`);
            return true;
        }
    } else {
        log(`    ⚠️ Text matches "During your turn, this character gains" - skipping parseTriggered, will try parseStatic`);
    }

    // 3. Keywords (often single words or simple phrases)
    log(`    Trying parseKeywords...`);
    if (parseKeywords(text, card, abilities)) {
        log(`    ✅ parseKeywords succeeded`);
        return true;
    }

    // 4. Static Abilities
    log(`    Trying parseStatic...`);

    // TRIGGER GUARD: If text looks like a trigger but parseTriggered failed, do NOT attempt parseStatic
    // This forces the fallback mechanism in parseAbilityPart to split the compound trigger.
    // The same goes for one behind "During your turn, …" or "While this character is exerted, …".
    if (startsWithTrigger(text)) {
        log(`    ⚠️ Text looks like a trigger but parseTriggered failed. Skipping parseStatic to force splitting.`);
        return false;
    }

    if (parseStatic(text, card, abilities)) {
        log(`    ✅ parseStatic succeeded`);
        return true;
    }

    // 4. Fallback for Action Cards: Treat as "Resolution" ability (implicit on_play)
    // If it didn't match Activated, Triggered, or Static, and it's an Action card,
    // assume it's the spell effect itself.
    if (card.type === 'Action') {
        log(`    Info: Action card ability didn't match standard patterns. Treating as Resolution ability.`);

        // Prepend "When you play this action, " and call parseTriggered
        const syntheticText = `When you play this action, ${text.charAt(0).toLowerCase() + text.slice(1)}`;
        log(`    Trying synthetic trigger: "${syntheticText}"`);
        if (parseTriggered(syntheticText, card, abilities)) {
            log(`    ✅ Parsed as synthetic on_play trigger`);
            return true;
        }
    }

    log(`    ❌ All parsers failed for this text`);
    return false;
}


