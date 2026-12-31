import type { CardInstance } from '../engine/models';

const plain = (card: CardInstance) => (card.fullText ?? '').replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ');

/** "Characters named Ursula …", "a Prince or King character here", "Villain characters …": is this one of them? */
function isMeant(sentence: string, character: CardInstance): boolean {
    const name = sentence.match(/characters? named ((?:[A-Z]\w+ ?)+)/)?.[1].trim();
    if (name) return character.name === name;
    const classes = sentence.match(/((?:[A-Z]\w+ (?:or )?)+)characters?\b/)?.[1].split(/ or | /).filter(word => /^[A-Z][a-z]/.test(word));
    const known = classes?.filter(word => !['If', 'When', 'Whenever', 'While', 'Your', 'Opposing', 'Chosen', 'For', 'During', 'Once', 'The', 'At'].includes(word));
    return !known?.length || known.some(word => character.subtypes?.includes(word));
}

/**
 * What it is worth, in ink, to have `character` at `location`: more for lore and cards than for
 * anything else. A location gives its own lore with nobody there, so only its text counts.
 */
export function worthOfBeingAt(character: CardInstance, location: CardInstance, inPlay: CardInstance[]): number {
    const someoneIsThere = inPlay.some(c => c.locationId === location.instanceId && c.instanceId !== character.instanceId);
    let worth = 0;
    for (const sentence of plain(location).split(/(?<=[.!]) (?=[A-Z])/)) {
        if (!/\bhere\b/i.test(sentence) || /\bmove here for free|less to move|from here|opponent's turn/i.test(sentence)) continue;
        if (someoneIsThere && /you have (?:a|an)\b/i.test(sentence)) continue; // one is enough
        if (!isMeant(sentence, character)) continue;
        worth += /◊|\blore\b|\bdraw\b/i.test(sentence) ? 3 : 2;
    }
    if (/\bat a location\b|\bmoves? to a location\b/i.test(plain(character))) worth += 2;
    return worth;
}
