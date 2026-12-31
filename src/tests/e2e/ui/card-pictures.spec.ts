import { test, expect } from '@playwright/test';

const cards: any[] = require('../../../../allCards.json').cards;

/** Sets whose pictures are all in public/images/cards. */
for (const set of ['11', '12', '13', '14']) {
    test(`every card of set ${set} has a picture`, async ({ request }) => {
        const numbers = [...new Set(cards.filter(card => card.setCode === set).map(card => card.number))];
        const missing: number[] = [];
        for (const number of numbers) {
            const answer = await request.head(`/images/cards/${set}/${number}_full.jpg`);
            if (!answer.ok() || !answer.headers()['content-type']?.includes('image')) missing.push(number);
        }
        expect(missing).toEqual([]);
    });
}
