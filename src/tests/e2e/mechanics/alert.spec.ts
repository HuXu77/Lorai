import { test, expect } from '../fixtures/game-fixture';

/**
 * Alert: "This character can challenge as if they had Evasive."
 * (reminder text from allCards.json — Alert is NOT MTG Vigilance; it does not keep
 * the attacker ready. See APP-602.)
 *
 * The mechanic is specifically about being ALLOWED to challenge an Evasive defender,
 * which only Evasive (or Alert) attackers may do.
 *
 * NOTE: the previous version of this file paired Cri-Kee against
 * `Jetsam - Ursula's "Baby"`, which has **Challenger**, not Evasive — so the defender
 * was targetable by anyone and the test proved nothing about Alert. It also asserted a
 * banish using the wrong willpower (4, not 3). Both tests now use a genuinely Evasive
 * defender with verified stats.
 */
test.describe('Mechanic: Alert @keyword', () => {
    // Cri-Kee - Good Luck Charm: Alert, 3 strength.
    const alertAttacker = 'Cri-Kee - Good Luck Charm';
    // Peter Pan - Never Landing: Evasive, 2 willpower — dies to 3 strength.
    const evasiveDefender = 'Peter Pan - Never Landing';
    // Stitch - New Dog: neither Alert nor Evasive.
    const plainAttacker = 'Stitch - New Dog';

    test.beforeEach(async ({ gamePage }) => {
        await gamePage.loadTestGame();
    });

    test('Alert character CAN challenge an Evasive defender', async ({ gamePage }) => {
        await gamePage.injectState({
            player1: {
                play: [{ name: alertAttacker, ready: true, turnPlayed: 0 }],
                lore: 0
            },
            player2: {
                // Defenders must be exerted to be challengeable.
                play: [{ name: evasiveDefender, ready: false, exerted: true, turnPlayed: 0 }],
                lore: 0
            },
            turnPlayer: 'player1'
        });

        await gamePage.clickCardInPlay(alertAttacker);

        const challengeBtn = gamePage.page.getByRole('button', { name: /challenge/i });
        await expect(challengeBtn).toBeVisible();
        await expect(challengeBtn).toBeEnabled();
        await challengeBtn.click();

        // The Evasive defender must be offered — that IS the Alert mechanic.
        await gamePage.selectChallengeTarget(evasiveDefender);

        // Cri-Kee deals 3 damage; Peter Pan has 2 willpower, so he is banished.
        await gamePage.expectCardNotInPlay(evasiveDefender, 2);
    });

    test('a character WITHOUT Alert cannot challenge an Evasive defender', async ({ gamePage }) => {
        await gamePage.injectState({
            player1: {
                play: [{ name: plainAttacker, ready: true, turnPlayed: 0 }],
                lore: 0
            },
            player2: {
                play: [{ name: evasiveDefender, ready: false, exerted: true, turnPlayed: 0 }],
                lore: 0
            },
            turnPlayer: 'player1'
        });

        await gamePage.clickCardInPlay(plainAttacker);

        const challengeBtn = gamePage.page.getByRole('button', { name: /challenge/i });
        if (await challengeBtn.isVisible().catch(() => false)
            && !(await challengeBtn.isDisabled().catch(() => false))) {
            await challengeBtn.click();
            // Evasive must keep this attacker out: the defender is not a legal target.
            await gamePage.expectNotChallengeable(evasiveDefender);
        }
        // If Challenge is absent or disabled, the restriction is already enforced.
    });
});
