import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright Configuration for Lorai E2E Tests
 *
 * Run E2E tests: npm run test:e2e
 * Run with UI:   npx playwright test --ui
 * On another port, beside a running dev server: E2E_PORT=3458 npm run test:e2e
 * Against a deployed site: E2E_URL=https://... npx playwright test <files>
 */
const port = process.env.E2E_PORT ?? '3000';
const site = process.env.E2E_URL;
const baseURL = site ?? `http://localhost:${port}`;

export default defineConfig({
    // Scope Playwright strictly to the e2e tree. `.spec.ts` is the Playwright
    // convention here; `.test.ts` (vitest) lives elsewhere under src/tests and
    // must never be collected by Playwright.
    testDir: './src/tests/e2e',
    testMatch: '**/*.spec.ts',

    /* Run tests in files in parallel */
    fullyParallel: true,

    /* Fail the build on CI if you accidentally left test.only */
    forbidOnly: !!process.env.CI,

    /* Retry on CI only */
    retries: process.env.CI ? 2 : 0,

    /* Opt out of parallel tests on CI */
    workers: process.env.CI ? 1 : undefined,

    /* Reporter to use */
    reporter: [
        ['html', { open: 'never' }],
        ['list']
    ],

    /* Shared settings for all the projects below */
    use: {
        /* Base URL to use in tests */
        baseURL,

        /* Viewport size - large enough for debug panel */
        viewport: { width: 1920, height: 1080 },

        /* Collect trace when retrying the failed test */
        trace: 'on-first-retry',

        /* Screenshot on failure */
        screenshot: 'only-on-failure',

        /* Video recording for debugging */
        video: process.env.E2E_NO_VIDEO ? 'off' : 'retain-on-failure',
    },

    /* Configure projects for major browsers */
    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },
    ],

    /* Run your local dev server before starting the tests */
    webServer: site ? undefined : {
        command: `npm run dev -- -p ${port}`,
        url: baseURL,
        reuseExistingServer: true,  // Always reuse existing server
        timeout: 120 * 1000,
    },
});
