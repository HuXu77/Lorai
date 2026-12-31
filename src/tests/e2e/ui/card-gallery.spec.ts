import { expect, test } from '@playwright/test';

test('the card gallery shows every card, and one set at a time', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/debug/gallery');
    await expect(page.getByRole('heading', { name: /Card Gallery/ })).toHaveText(/\([1-9]\d{3} cards\)/, { timeout: 30_000 });

    await page.getByLabel('Set').selectOption({ label: '14 · Hyperia City' });
    await expect(page.getByRole('heading', { name: /Card Gallery/ })).toHaveText('Card Gallery (257 cards)');
    await expect(page.getByRole('heading', { name: 'Fru Fru - VIP Guest' })).toBeVisible(); // no picture yet, so its text
    expect(errors).toEqual([]);
});
