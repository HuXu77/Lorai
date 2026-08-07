import { matchesFilter, describeUnknownKeys } from '../../engine/abilities/card-filter';

/**
 * Unit tests for the unified card filter (APP-616).
 *
 * These cover the union of what the three old implementations understood, plus every
 * semantic conflict resolved in `docs/filter-unification.md`. If a key here stops working,
 * a filter somewhere silently matches the wrong set of cards — which is how APP-613 shipped.
 */

const ME = { id: 'p1' };
const THEM = { id: 'p2' };

const mkCard = (over: any = {}) => ({
    instanceId: 'c1',
    name: 'Mickey Mouse',
    fullName: 'Mickey Mouse - True Friend',
    type: 'Character',
    subtypes: ['Storyborn', 'Hero'],
    ownerId: 'p1',
    cost: 3,
    strength: 2,
    willpower: 3,
    lore: 1,
    ready: true,
    keywords: [],
    ...over,
});

describe('matchesFilter', () => {
    it('an absent filter matches everything', () => {
        expect(matchesFilter(mkCard(), undefined)).toBe(true);
        expect(matchesFilter(mkCard(), null)).toBe(true);
    });

    describe('cardType', () => {
        it('is CASE-INSENSITIVE (ability-system\'s matcher was case-sensitive — a bug)', () => {
            expect(matchesFilter(mkCard(), { cardType: 'character' })).toBe(true);
            expect(matchesFilter(mkCard(), { cardType: 'Character' })).toBe(true);
            expect(matchesFilter(mkCard(), { cardType: 'CHARACTER' })).toBe(true);
        });

        it('rejects a different type', () => {
            expect(matchesFilter(mkCard(), { cardType: 'item' })).toBe(false);
        });

        it("'song' means an Action with the Song subtype", () => {
            const song = mkCard({ type: 'Action', subtypes: ['Song'] });
            const plainAction = mkCard({ type: 'Action', subtypes: [] });
            expect(matchesFilter(song, { cardType: 'song' })).toBe(true);
            expect(matchesFilter(plainAction, { cardType: 'song' })).toBe(false);
        });
    });

    describe('subtype / subtypes', () => {
        it('matches case-insensitively (filters.ts was case-sensitive)', () => {
            expect(matchesFilter(mkCard(), { subtype: 'hero' })).toBe(true);
            expect(matchesFilter(mkCard(), { subtype: 'Hero' })).toBe(true);
        });

        it('reads BOTH card.subtypes and card.classifications', () => {
            // ability-system's matcher read classifications; the others read subtypes.
            const viaClassifications = mkCard({ subtypes: [], classifications: ['Villain'] });
            expect(matchesFilter(viaClassifications, { subtype: 'Villain' })).toBe(true);
            expect(matchesFilter(mkCard(), { subtype: 'Hero' })).toBe(true);
        });

        it('array form matches if the card has ANY of them', () => {
            expect(matchesFilter(mkCard(), { subtypes: ['Villain', 'Hero'] })).toBe(true);
            expect(matchesFilter(mkCard(), { subtypes: ['Villain', 'Ally'] })).toBe(false);
        });

        it('keeps multi-word subtypes intact', () => {
            const dwarf = mkCard({ subtypes: ['Storyborn', 'Seven Dwarfs'] });
            expect(matchesFilter(dwarf, { subtypes: ['Seven Dwarfs'] })).toBe(true);
            // The parser bug that split this into ["Seven","Dwarfs"] must not match.
            expect(matchesFilter(dwarf, { subtypes: ['Seven'] })).toBe(false);
        });

        it('honours "exerted X" / "ready X" prefixes', () => {
            const exerted = mkCard({ ready: false });
            expect(matchesFilter(exerted, { subtype: 'exerted Hero' })).toBe(true);
            expect(matchesFilter(mkCard(), { subtype: 'exerted Hero' })).toBe(false);
            expect(matchesFilter(mkCard(), { subtype: 'ready Hero' })).toBe(true);
        });
    });

    describe('ownership and exclusion', () => {
        it('mine matches only the evaluating player\'s cards', () => {
            expect(matchesFilter(mkCard(), { mine: true }, { player: ME })).toBe(true);
            expect(matchesFilter(mkCard({ ownerId: 'p2' }), { mine: true }, { player: ME })).toBe(false);
        });

        it('opposing matches only the other player\'s cards', () => {
            expect(matchesFilter(mkCard({ ownerId: 'p2' }), { opposing: true }, { player: ME })).toBe(true);
            expect(matchesFilter(mkCard(), { opposing: true }, { player: ME })).toBe(false);
        });

        it('other/excludeSelf excludes the resolving card', () => {
            const ctx = { player: ME, card: { instanceId: 'c1' } };
            expect(matchesFilter(mkCard({ instanceId: 'c1' }), { other: true }, ctx)).toBe(false);
            expect(matchesFilter(mkCard({ instanceId: 'c2' }), { other: true }, ctx)).toBe(true);
        });

        it("controller is a synonym of owner ('opponent'/'self')", () => {
            // base-family-handler understood this key and nothing else did, so on every other
            // path "chosen opposing item" silently widened to "chosen any item". (APP-618)
            expect(matchesFilter(mkCard({ ownerId: 'p2' }), { controller: 'opponent' }, { player: ME })).toBe(true);
            expect(matchesFilter(mkCard({ ownerId: 'p1' }), { controller: 'opponent' }, { player: ME })).toBe(false);
            expect(matchesFilter(mkCard({ ownerId: 'p1' }), { controller: 'self' }, { player: ME })).toBe(true);
            expect(matchesFilter(mkCard({ ownerId: 'p2' }), { controller: 'self' }, { player: ME })).toBe(false);
            expect(matchesFilter(mkCard({ ownerId: 'p1' }), { controller: 'you' }, { player: ME })).toBe(true);
        });

        it('excludeIds drops explicit instances', () => {
            expect(matchesFilter(mkCard(), { excludeIds: ['c1'] })).toBe(false);
            expect(matchesFilter(mkCard(), { excludeIds: ['zz'] })).toBe(true);
        });

        it('FAILS LOUDLY when an ownership key has no context, instead of passing', () => {
            // The old static path silently ignored these keys. That is APP-613.
            const errors: string[] = [];
            const logger = { error: (m: string) => errors.push(m) };
            expect(matchesFilter(mkCard(), { mine: true }, undefined, logger)).toBe(false);
            expect(errors.length, 'the missing context must be reported').toBe(1);
            expect(errors[0]).toContain('no context');
        });
    });

    describe('numeric bounds', () => {
        it('min/max cost, strength, willpower, lore', () => {
            const c = mkCard(); // cost 3, str 2, wp 3, lore 1
            expect(matchesFilter(c, { maxCost: 3 })).toBe(true);
            expect(matchesFilter(c, { maxCost: 2 })).toBe(false);
            expect(matchesFilter(c, { minCost: 3 })).toBe(true);
            expect(matchesFilter(c, { minCost: 4 })).toBe(false);
            expect(matchesFilter(c, { minStrength: 2 })).toBe(true);
            expect(matchesFilter(c, { maxStrength: 1 })).toBe(false);
            expect(matchesFilter(c, { maxWillpower: 3 })).toBe(true);
            expect(matchesFilter(c, { minLore: 2 })).toBe(false);
        });

        it('cost + costComparison (the parser form used by Revive)', () => {
            const c = mkCard({ cost: 5 });
            expect(matchesFilter(c, { cost: 5, costComparison: 'less_or_equal' })).toBe(true);
            expect(matchesFilter(c, { cost: 4, costComparison: 'less_or_equal' })).toBe(false);
            expect(matchesFilter(c, { cost: 5, costComparison: 'equal' })).toBe(true);
        });

        it('stats operator form, and stat_min form', () => {
            const c = mkCard({ strength: 4 });
            expect(matchesFilter(c, { stats: { stat: 'strength', operator: '>=', value: 4 } })).toBe(true);
            expect(matchesFilter(c, { stats: { stat: 'strength', operator: '<', value: 4 } })).toBe(false);
            expect(matchesFilter(c, { stat_min: { stat: 'strength', value: 4 } })).toBe(true);
            expect(matchesFilter(c, { stat_min: { stat: 'strength', value: 5 } })).toBe(false);
        });
    });

    describe('name and keyword', () => {
        it('"named X" matches X and "X - Subtitle"', () => {
            expect(matchesFilter(mkCard(), { name: 'Mickey Mouse' })).toBe(true);
            expect(matchesFilter(mkCard({ name: 'Mickey Mouse - True Friend' }), { name: 'Mickey Mouse' })).toBe(true);
            expect(matchesFilter(mkCard(), { name: 'Donald Duck' })).toBe(false);
        });

        it('keyword reads keywords, baseKeywords and keywordAbilities', () => {
            expect(matchesFilter(mkCard({ keywords: ['Evasive'] }), { keyword: 'evasive' })).toBe(true);
            expect(matchesFilter(mkCard({ baseKeywords: ['Ward'] }), { hasKeyword: 'Ward' })).toBe(true);
            expect(matchesFilter(mkCard({ keywordAbilities: ['Singer'] }), { keyword: 'Singer' })).toBe(true);
            expect(matchesFilter(mkCard(), { keyword: 'Evasive' })).toBe(false);
        });
    });

    describe('combinators', () => {
        it('not / and / or', () => {
            const c = mkCard();
            expect(matchesFilter(c, { type: 'not', filter: { cardType: 'item' } })).toBe(true);
            expect(matchesFilter(c, { type: 'not', filter: { cardType: 'character' } })).toBe(false);
            expect(matchesFilter(c, { type: 'and', filters: [{ cardType: 'character' }, { subtype: 'Hero' }] })).toBe(true);
            expect(matchesFilter(c, { type: 'and', filters: [{ cardType: 'character' }, { subtype: 'Villain' }] })).toBe(false);
            expect(matchesFilter(c, { type: 'or', filters: [{ subtype: 'Villain' }, { subtype: 'Hero' }] })).toBe(true);
            expect(matchesFilter(c, { type: 'or', filters: [{ subtype: 'Villain' }, { subtype: 'Ally' }] })).toBe(false);
        });
    });

    describe('the combination that was broken on BOTH old paths', () => {
        it('ownership + subtype + cost together (APP-613 shape)', () => {
            // "your other Musketeer characters with cost 3 or less"
            const filter = { mine: true, other: true, subtypes: ['Musketeer'], maxCost: 3 };
            const ctx = { player: ME, card: { instanceId: 'source' } };

            const ally = mkCard({ instanceId: 'a', subtypes: ['Musketeer'], cost: 3, ownerId: 'p1' });
            const tooExpensive = mkCard({ instanceId: 'b', subtypes: ['Musketeer'], cost: 5, ownerId: 'p1' });
            const wrongSubtype = mkCard({ instanceId: 'c', subtypes: ['Hero'], cost: 1, ownerId: 'p1' });
            const opponentsMusketeer = mkCard({ instanceId: 'd', subtypes: ['Musketeer'], cost: 1, ownerId: 'p2' });
            const theSource = mkCard({ instanceId: 'source', subtypes: ['Musketeer'], cost: 1, ownerId: 'p1' });

            expect(matchesFilter(ally, filter, ctx), 'matching ally').toBe(true);
            expect(matchesFilter(tooExpensive, filter, ctx), 'cost bound must apply').toBe(false);
            expect(matchesFilter(wrongSubtype, filter, ctx), 'subtype must apply').toBe(false);
            expect(matchesFilter(opponentsMusketeer, filter, ctx), "opponent's board must be excluded").toBe(false);
            expect(matchesFilter(theSource, filter, ctx), '"other" must exclude the source').toBe(false);
        });
    });
});

describe('describeUnknownKeys', () => {
    it('reports keys the predicate does not implement', () => {
        expect(describeUnknownKeys({ cardType: 'character' })).toEqual([]);
        expect(describeUnknownKeys({ cardType: 'character', wibble: 1 })).toEqual(['wibble']);
    });

    it('treats zone as known (it is consumed by target resolution)', () => {
        expect(describeUnknownKeys({ zone: 'discard' })).toEqual([]);
    });
});
