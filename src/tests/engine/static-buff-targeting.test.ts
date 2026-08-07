import { TestHarness } from '../engine-test-utils';

/**
 * Regression guard for continuous ("static") stat buffs and who they apply to.
 *
 * `AbilitySystem.getModifiedStat` used to decide targeting with two inline checks: `self`
 * matched the source card, `all_characters` matched EVERYTHING, and every other target type
 * matched nothing. The effect's filter was never consulted. Both halves were wrong:
 *
 *  - "Your other Prince, Princess, King, and Queen characters get +1 ¤" (Grand Duke) parses
 *    to `all_characters` + `{mine: true, other: true, subtypes: [...]}`. Ignoring the filter
 *    buffed the Grand Duke himself, unrelated non-royal characters, and the OPPONENT'S
 *    characters — silently wrong, and in the caster's favour.
 *  - `your_characters` / `other_characters` matched nothing at all, so those buffs applied
 *    to nobody.
 *
 * Both directions matter, so each test asserts the cards that SHOULD gain the buff and the
 * cards that should NOT. A version of this that only checked the buffed card would have
 * passed against the old over-applying code.
 */
describe('Static buff targeting', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    const strength = (card: any) => h.turnManager.abilitySystem.getModifiedStat(card, 'strength');

    it('"your other <subtype> characters" buffs matching allies only', async () => {
        // Grumpy - Bad-Tempered: "THERE'S TROUBLE A-BREWIN' Your other Seven Dwarfs
        // characters get +1 ¤."
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [
            'Grumpy - Bad-Tempered',        // source, a Seven Dwarfs — excluded by "other"
            'Dopey - Always Playful',       // Seven Dwarfs — should gain +1
            'Mickey Mouse - True Friend',   // not a Seven Dwarfs — unchanged
        ]);

        const [grumpy, dopey, mickey] = p1.play;

        expect(strength(dopey), 'other Seven Dwarfs ally should gain +1').toBe(dopey.strength + 1);
        expect(strength(grumpy), '"other" must exclude the source card').toBe(grumpy.strength);
        expect(strength(mickey), 'non-matching subtype must not gain the buff').toBe(mickey.strength);
    });

    it('a subtype-filtered buff does not leak to the opponent', async () => {
        // Grand Duke - Advisor to the King: "Your other Prince, Princess, King, and Queen
        // characters get +1 ¤." He is an Ally, so he never buffs himself.
        const p1 = h.getPlayer(h.p1Id);
        const p2 = h.getPlayer(h.p2Id);

        const royal: any = (h as any).loader.getAllCards().find(
            (c: any) => c.type === 'Character' && (c.subtypes || []).includes('Princess')
        );
        expect(royal, 'expected at least one Princess card in the database').toBeDefined();

        h.setPlay(h.p1Id, ['Grand Duke - Advisor to the King', royal.fullName, 'Mickey Mouse - True Friend']);
        h.setPlay(h.p2Id, [royal.fullName]);

        const [duke, myRoyal, myCommoner] = p1.play;
        const [theirRoyal] = p2.play;

        expect(strength(myRoyal), 'your Princess should gain +1').toBe(myRoyal.strength + 1);
        expect(strength(duke), 'the Ally source is not royalty and is excluded by "other"').toBe(duke.strength);
        expect(strength(myCommoner), 'a non-royal ally must not gain the buff').toBe(myCommoner.strength);
        expect(
            strength(theirRoyal),
            'THE OPPONENT\'S Princess must never gain your buff — this was the original bug'
        ).toBe(theirRoyal.strength);
    });

    it('multi-word subtypes survive parsing ("Seven Dwarfs" is one subtype)', () => {
        // The subtype list used to be split on any whitespace, turning "Seven Dwarfs" into
        // ["Seven", "Dwarfs"]. Filter matching is exact, so those cards matched nothing.
        const dopey: any = h.getCard('Dopey - Always Playful');
        expect(dopey.subtypes).toContain('Seven Dwarfs');
        expect(dopey.subtypes).not.toContain('Seven');
        expect(dopey.subtypes).not.toContain('Dwarfs');
    });
});

/**
 * Keyword and Resist grants used their own two-case target matcher (self /
 * your_characters / all_characters), separate from the stat path, and carried an
 * "add other target types as needed" comment. So a grant aimed at `other_characters`
 * applied to NOBODY — the same failure as APP-613, one layer over. (APP-617)
 */
describe('Static keyword grants use the shared target matcher', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initialize();
    });

    it('"your other characters gain Ward" reaches allies but not the source or opponent', async () => {
        // Aurora - Dreaming Guardian: "PROTECTIVE EMBRACE Your other characters gain Ward."
        const p1 = h.getPlayer(h.p1Id);
        const p2 = h.getPlayer(h.p2Id);

        h.setPlay(h.p1Id, ['Aurora - Dreaming Guardian', 'Mickey Mouse - True Friend']);
        h.setPlay(h.p2Id, ['Mickey Mouse - True Friend']);

        const [aurora, ally] = p1.play;
        const [theirs] = p2.play;

        // getModifiedKeywords is the accessor the grant path feeds. (An earlier draft of
        // this test used `abilitySystem.getActiveKeywords?.(c) ?? []`, which does not exist
        // there — the `?? []` silently produced an empty list and made the test look like a
        // product failure. Exactly the swallow this codebase keeps getting bitten by.)
        const keywordsOf = (c: any) =>
            h.turnManager.abilitySystem.getModifiedKeywords(c, p1)
                .map((k: string) => String(k).toLowerCase());

        expect(keywordsOf(ally), 'your other character should gain Ward').toContain('ward');
        expect(keywordsOf(aurora), '"other" must exclude the source').not.toContain('ward');
        expect(keywordsOf(theirs), "the opponent's character must not gain it").not.toContain('ward');
    });
});
