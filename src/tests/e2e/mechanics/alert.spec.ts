import { test, expect } from '../fixtures/game-fixture';

test.describe('Mechanic: Alert @keyword', () => {
    test.beforeEach(async ({ gamePage }) => {
        await gamePage.loadTestGame();
    });

    test('Alert character can select an exerted Evasive target for challenge', async ({ gamePage }) => {
        // Cri-Kee has Alert, which allows him to challenge Evasive characters.
        const criKeeName = 'Cri-Kee - Good Luck Charm';
        const jetsamName = 'Jetsam - Ursula\'s "Baby"';

        await gamePage.injectState({
            player1: {
                play: [{ name: criKeeName, ready: true, turnPlayed: 0 }],
                lore: 0
            },
            player2: {
                play: [{ name: jetsamName, ready: false, exerted: true }],
                lore: 0
            },
            turnPlayer: 'player1'
        });

        // Click on Cri-Kee to open action menu
        await gamePage.clickCardInPlay(criKeeName);

        // Verify "Challenge" button exists and is enabled
        const challengeBtn = gamePage.page.getByRole('button', { name: /challenge/i });
        await expect(challengeBtn).toBeVisible();
        await expect(challengeBtn).toBeEnabled();

        // Click Challenge button to see available targets
        await challengeBtn.click();
        
        // Use challenge-target overlay to challenge Jetsam
        const targetBtn = gamePage.page.getByTestId(`challenge-target-${jetsamName}`);
        await expect(targetBtn).toBeVisible();
        await targetBtn.click();

        // Verify engine state after challenge
        // Wait for the challenge animation to finish
        await gamePage.page.waitForTimeout(2000);

        const state = await gamePage.getEngineState();
        const p1 = state.players.player1;
        const p2 = state.players.player2;

        const criKee = p1.play.find((c: any) => (c.fullName || c.name) === criKeeName);
        expect(criKee, 'Cri-Kee should be banished because Jetsam has 3 strength and Cri-Kee has 2 willpower').toBeUndefined();

        const jetsam = p2.play.find((c: any) => (c.fullName || c.name) === jetsamName);
        expect(jetsam, 'Jetsam should be banished because Cri-Kee has 3 strength and Jetsam has 3 willpower').toBeUndefined();
    });

    test('Non-Alert character cannot select an exerted Evasive target for challenge', async ({ gamePage }) => {
        // Setup: P1 has non-Alert (Stitch), P2 has Evasive (Jetsam, exerted)
        const stitchName = 'Stitch - Rock Star';
        const jetsamName = "Jetsam - Ursula's Spy";

        await gamePage.injectState({
            player1: {
                play: [{ name: stitchName, ready: true, turnPlayed: 0 }],
                lore: 0
            },
            player2: {
                play: [{ name: jetsamName, ready: false, exerted: true }],
                lore: 0
            },
            turnPlayer: 'player1'
        });

        // Click on Stitch to open action menu
        await gamePage.clickCardInPlay(stitchName);

        // Verify "Challenge" button
        const challengeBtn = gamePage.page.getByRole('button', { name: /challenge/i });
        
        const isChallengeVisible = await challengeBtn.isVisible().catch(() => false);
        
        // Action menu Challenge button should either not exist, be disabled, or click but show no target
        if (isChallengeVisible) {
            const isDisabled = await challengeBtn.isDisabled().catch(() => false);
            if (!isDisabled) {
                await challengeBtn.click();
                const targetBtn = gamePage.page.getByTestId(`challenge-target-${jetsamName}`);
                await expect(targetBtn).not.toBeVisible();
            }
        }
    });
});
