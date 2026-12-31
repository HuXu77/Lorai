#!/usr/bin/env ts-node
// @ts-nocheck

const fs = require('fs');
const path = require('path');

const url = 'https://lorcanajson.org/files/current/en/allCards.json';
const destPath = path.resolve(__dirname, '../../allCards.json');
const tempPath = `${destPath}.download`;

const countCards = (text) => {
    const { cards } = JSON.parse(text);
    if (!Array.isArray(cards)) throw new Error('no list of cards in the file');
    return cards.length;
};

/** The old file stays in place until the new one is known to be complete. */
async function main() {
    console.log(`Downloading allCards.json from ${url}...`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`the server answered ${response.status}`);
    const text = await response.text();

    const newCount = countCards(text);
    const oldCount = fs.existsSync(destPath) ? countCards(fs.readFileSync(destPath, 'utf-8')) : 0;
    if (newCount < oldCount) throw new Error(`the download has ${newCount} cards, fewer than the ${oldCount} we have`);

    fs.writeFileSync(tempPath, text);
    fs.renameSync(tempPath, destPath);
    console.log(`Saved ${newCount} cards (before: ${oldCount}) to ${destPath}`);
}

main().catch((error) => {
    console.error(`allCards.json was not changed: ${error.message}`);
    process.exitCode = 1;
});
