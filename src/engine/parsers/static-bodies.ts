import { parseCharacterChanges } from './character-changes';
import { describeExactly } from './pattern-matchers';

/** What holds while a card is in play, where the wording is one card's or the ordinary parsers read it in part. */
const STATIC_BODIES: [RegExp, (m: RegExpMatchArray) => any[] | null][] = [
    [/^this character enters play exerted and can't ready at the start of your turn$/i, () => [ // Gustav the Giant
        { type: 'enters_play_exerted', target: { type: 'self' } },
        { type: 'restriction', restriction: 'cant_ready', target: { type: 'self' } },
    ]],
    [/^opposing items can't ready at the start of their players' turns$/i, () => [ // Vincenzo Santorini - On the Run
        { type: 'restriction', restriction: 'cant_ready', target: { type: 'all_opposing_items' } },
    ]],
    [/^damage counters can't be removed$/i, () => [{ type: 'damage_stays' }]], // Vision Slab
    [/^skip your turn's draw step$/i, () => [{ type: 'skip_draw_step' }]], // Arthur - Determined Squire
    [/^each player pays (\d+) ⬡ more to play actions or items(?:\. \(.+\))?$/i, m => [ // Gantu - Experienced Enforcer
        { type: 'cost_increase', amount: Number(m[1]), cardTypes: ['Action', 'Item'] },
    ]],
    [/^you can ink cards from your discard$/i, () => [{ type: 'ink_from_discard' }]], // Moana - Curious Explorer
    [/^your characters' ¤ can't be reduced below their printed value$/i, () => [ // Elisa Maza - Transformed Gargoyle
        { type: 'strength_floor', target: { type: 'all_characters', filter: { mine: true } } },
    ]],
    [/^opponents must choose this character for actions and abilities if able$/i, () => [{ type: 'must_be_chosen' }]], // John Smith
    [/^this location gets [+-]\d+ [¤⛉◊]$/i, m => parseCharacterChanges(m[0])], // Marigold Bridge
    [/^this character can't sing songs without Sing Together$/i, () => [ // Meilin Lee - Lead Vocalist
        { type: 'restriction', restriction: 'cant_sing_alone', target: { type: 'self' } },
    ]],
    [/^each (player|opponent) plays with the top card of their deck face ?up$/i, m => [ // Merlin's Cottage, Roz - Always Watching
        { type: 'reveal_top_deck_always', target: { type: m[1] === 'player' ? 'all_players' : 'all_opponents' } },
    ]],
    [/^you can have other ([A-Z]\w+) characters in your deck regardless of ink type$/i, m => [ // Christopher Robin - Hunny Sage; see inkTypesOf
        { type: 'deck_building_ignore_ink_restriction', filter: { subtype: m[1], cardType: 'character' } },
    ]],
    [/^this character can't gain ([A-Z]\w+)$/i, m => [ // Buzz Lightyear - Grounded
        { type: 'ability_loss', ability: m[1].toLowerCase(), target: { type: 'self' }, prevention: true },
    ]],
    [/^if this character would be banished, put them into your inkwell facedown and exerted instead$/i, () => [ // Mickey & Minnie
        { type: 'inkwell_instead_of_banish' },
    ]],
    [/^opposing characters can't exert to sing songs and (your .+)$/i, m => { // Pete - Space Pirate
        const changes = parseCharacterChanges(m[1]);
        return changes && [{ type: 'restriction', restriction: 'cant_exert_to_sing', target: { type: 'all_opposing_characters' } }, ...changes];
    }],
    [/^[Tt]his character can challenge ready ([A-Z]\w+ character)s$/, m => { // Darkwing Duck - Cool Under Pressure
        const defenderFilter = describeExactly(m[1]);
        return defenderFilter && [{ type: 'grant_ability', ability: 'can_challenge_ready', defenderFilter, target: { type: 'self' } }];
    }],
    [/^(your other|all opposing) characters gain the ([A-Z]\w+) classification$/i, m => [{ // Chief Bogo, The Thunderquack
        type: 'grant_classification', classification: m[2],
        target: /opposing/i.test(m[1]) ? { type: 'all_opposing_characters' } : { type: 'all_characters', filter: { mine: true, other: true } },
    }]],
    [/^this character can quest the turn (?:he|she|they|it)(?:'s|'re) played$/i, () => [ // Dash Parr - Lava Runner
        { type: 'grant_ability', ability: 'can_quest_drying', target: { type: 'self' } },
    ]],
    // "During opponents' turns, your characters gain Resist +1."
    [/^during (?:opponents' turns|(?:an|each) opponent's turn), (?!when|if )(.+)$/i, m => {
        const changes = parseCharacterChanges(m[1]);
        return changes && changes.map(change => ({ ...change, condition: { type: 'during_opponents_turns' } }));
    }],
];

export function parseStaticBody(text: string): any[] | null {
    const plain = text.trim().replace(/’/g, "'").replace(/\.$/, '');
    for (const [pattern, build] of STATIC_BODIES) {
        const m = plain.match(pattern);
        if (m) return build(m);
    }
    return null;
}
