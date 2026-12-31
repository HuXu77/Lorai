/** What happens to the revealed card if it is the one that was named. */
const MATCHES: [RegExp, any[]][] = [
    [/^put (?:it|that card) into your inkwell facedown and exerted$/i, [
        { type: 'put_into_inkwell', target: { type: 'top_card_of_deck' }, exerted: true },
    ]],
    [/^put (?:it|that card) into your hand$/i, [{ type: 'put_that_card', step: 'revealed', destination: 'hand' }]],
    [/^put (?:it|that card) into your hand and gain 3 lore$/i, [
        { type: 'put_that_card', step: 'revealed', destination: 'hand' },
        { type: 'gain_lore', amount: 3 },
    ]],
];

/**
 * "Name a card, then reveal the top card of your deck. If it's the named card, <do something>. Otherwise,
 * put it on the top of your deck." (The card was only revealed, so it is on the top already.)
 */
export function parseNameAndReveal(text: string): any[] | null {
    const m = text.match(/^name a card(?:, then| and) reveal the top card of your deck\. If it['’]s the named card, ([^.]+)\. Otherwise, put it on the top of your deck\.?$/i);
    const effects = m && MATCHES.find(([pattern]) => pattern.test(m[1]))?.[1];
    return effects ? [{ type: 'name_and_reveal', effect: { type: 'sequence', effects } }] : null;
}
