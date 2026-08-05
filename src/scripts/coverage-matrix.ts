#!/usr/bin/env ts-node
/**
 * Coverage Matrix — "prove every ability is tested"
 *
 * Cross-references every card in allCards.json against the test corpus and
 * reports which are exercised at which layer:
 *
 *   engine  — vitest unit tests   (src/tests/ ** /*.test.ts, excluding e2e)
 *   ui      — Playwright e2e specs (src/tests/e2e/ ** /*.spec.ts)
 *
 * A card counts as covered by a layer when its exact `fullName` appears as a
 * string literal in that layer's tests — that is how specs reference cards
 * (injectState, addCardToPlay, playCardFromHand, …). Exact-match only: matching
 * short names like "Elsa" would inflate results badly.
 *
 * Output: docs/coverage-matrix.md
 * Run:    npm run coverage:matrix
 *
 * (The npm script passes CommonJS compiler overrides because the project
 * tsconfig targets Next.js bundler resolution, which ts-node can't use.)
 */

import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'docs/coverage-matrix.md');

export interface Card {
    fullName: string;
    name?: string;
    type?: string;
    setCode?: string;
    abilities?: { type?: string; keyword?: string }[];
    keywordAbilities?: string[];
    fullTextSections?: string[];
}

/** Recursively collect files under `dir` matching `test`. */
function walk(dir: string, test: (f: string) => boolean, out: string[] = []): string[] {
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name === 'node_modules') continue;
            walk(full, test, out);
        } else if (test(full)) {
            out.push(full);
        }
    }
    return out;
}

/** Extract every single/double/backtick-quoted literal, lowercased. */
function extractLiterals(source: string): Set<string> {
    const found = new Set<string>();
    const re = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(source)) !== null) {
        const val = m[2].replace(/\\([\"'`])/g, '$1').trim();
        if (val.length > 2) found.add(val.toLowerCase());
    }
    return found;
}

/**
 * INTEGRITY RULE 3 — do not weaken.
 *
 * Coverage here means "a test file names this card". That is only meaningful while test
 * files earn their references by exercising the card. A file that is merely a *list* of
 * card names satisfies the metric without testing anything, which drives it to a fake 100%.
 *
 * This actually happened twice. The second time it was a pair of generated "baseline"
 * suites — one asserting `parseToAbilityDefinition` did not throw (return value discarded),
 * one asserting each card rendered in hand — which together claimed 548 cards. Neither
 * proves a single ability works.
 *
 * Ratio heuristics do NOT catch this: the UI baseline had one assertion per card name.
 * The only reliable signal is human judgement, so the guard is an explicit denylist plus
 * the concentration warning in `reportCoverageConcentration`.
 */
const NAME_MANIFEST_PATTERN = /(baseline|manifest|card-list|coverage-suite)/i;

function isNameManifest(file: string): boolean {
    return NAME_MANIFEST_PATTERN.test(path.basename(file));
}

function literalsFor(files: string[]): Set<string> {
    const all = new Set<string>();
    for (const f of files) {
        if (isNameManifest(f)) {
            console.warn(`  ! excluded from coverage (name-manifest pattern): ${path.relative(ROOT, f)}`);
            continue;
        }
        for (const lit of extractLiterals(fs.readFileSync(f, 'utf8'))) all.add(lit);
    }
    return all;
}

function pct(n: number, d: number): string {
    return d === 0 ? '—' : `${((n / d) * 100).toFixed(1)}%`;
}

import { parseToAbilityDefinition } from '../engine/ability-parser';

export function getUncoveredCards(cards: Card[]): Card[] {
    const e2eDir = path.join(ROOT, 'src/tests/e2e');
    const uiFiles = walk(e2eDir, f => f.endsWith('.spec.ts'));
    const engineFiles = walk(path.join(ROOT, 'src/tests'), f => f.endsWith('.test.ts') && !f.startsWith(e2eDir));

    const uiLits = literalsFor(uiFiles);
    const engineLits = literalsFor(engineFiles);

    const byName = new Map<string, Card>();
    for (const c of cards) if (c.fullName && !byName.has(c.fullName.toLowerCase())) byName.set(c.fullName.toLowerCase(), c);
    const unique = [...byName.values()];

    // A card is uncovered when it has abilities and no test file references it by name.
    //
    // DO NOT add "covered by a dynamic suite" shortcuts here. A previous revision
    // returned false on every branch (including when parsing threw or produced no
    // abilities), so this returned an empty list, the dynamic suites that iterate it
    // generated zero tests, and the matrix still reported those cards as covered —
    // a circular 100%. Keep this honest: it is the input to real test generation.
    return unique.filter(card => {
        const key = card.fullName.toLowerCase();
        const hasAbility = !!(card.abilities?.length || card.fullTextSections?.length);
        if (!hasAbility) return false;
        return !engineLits.has(key) && !uiLits.has(key);
    });
}

/**
 * Tripwire for the failure mode the denylist cannot anticipate: a single file that
 * suddenly accounts for a large share of all coverage. Legitimate specs cover a handful
 * of cards each; a file claiming hundreds is a name manifest under a name we did not
 * predict. Warn loudly rather than silently trusting the number.
 */
function reportCoverageConcentration(files: string[], coveredKeys: Set<string>): void {
    const contributions = files
        .filter(f => !isNameManifest(f))
        .map(f => {
            const lits = extractLiterals(fs.readFileSync(f, 'utf8'));
            const n = [...coveredKeys].filter(k => lits.has(k)).length;
            return { file: path.relative(ROOT, f), n };
        })
        .filter(c => c.n > 0)
        .sort((a, b) => b.n - a.n);

    const threshold = Math.max(50, coveredKeys.size * 0.05);
    for (const c of contributions.slice(0, 3)) {
        if (c.n >= threshold) {
            console.warn(
                `\n  ⚠ ${c.file} alone accounts for ${c.n} covered cards ` +
                `(${((c.n / coveredKeys.size) * 100).toFixed(1)}% of coverage).\n` +
                `    Verify it actually exercises those cards before trusting this number.`
            );
        }
    }
}

function main() {
    const db = JSON.parse(fs.readFileSync(path.join(ROOT, 'allCards.json'), 'utf8'));
    const cards: Card[] = db.cards;

    const e2eDir = path.join(ROOT, 'src/tests/e2e');
    const uiFiles = walk(e2eDir, f => f.endsWith('.spec.ts'));
    const engineFiles = walk(path.join(ROOT, 'src/tests'), f => f.endsWith('.test.ts') && !f.startsWith(e2eDir));

    const uiLits = literalsFor(uiFiles);
    const engineLits = literalsFor(engineFiles);

    // De-duplicate cards by fullName (reprints share a name).
    const byName = new Map<string, Card>();
    for (const c of cards) if (c.fullName && !byName.has(c.fullName.toLowerCase())) byName.set(c.fullName.toLowerCase(), c);
    const unique = [...byName.values()];

    // Coverage = "a test file references this card by exact fullName".
    //
    // INTEGRITY RULES — do not weaken these:
    //  1. Never count "this card has a keyword we test elsewhere" as covered. Sampling
    //     one Evasive card does not test the other 138.
    //  2. Never drop a card from the denominator because it fails to parse. Unparseable
    //     cards are the MOST likely to be broken; excluding them inflates the score and
    //     hides exactly what needs attention. Track them separately instead.
    // A previous revision did both and reported a fake 100%.
    type Row = { card: Card; engine: boolean; ui: boolean; hasAbility: boolean; parseable: boolean };
    const rows: Row[] = unique.map(card => {
        const key = card.fullName.toLowerCase();
        const hasAbility = !!(card.abilities?.length || card.fullTextSections?.length);

        let parseable = true;
        if (hasAbility) {
            try {
                const defs = parseToAbilityDefinition(card as any);
                parseable = !!(defs && defs.length > 0);
            } catch {
                parseable = false;
            }
        }

        return { card, engine: engineLits.has(key), ui: uiLits.has(key), hasAbility, parseable };
    });

    const coveredKeys = new Set(
        rows.filter(r => r.hasAbility && (r.engine || r.ui)).map(r => r.card.fullName.toLowerCase())
    );
    reportCoverageConcentration([...uiFiles, ...engineFiles], coveredKeys);

    const withAbility = rows.filter(r => r.hasAbility);
    const covEngine = withAbility.filter(r => r.engine).length;
    const covUi = withAbility.filter(r => r.ui).length;
    const covEither = withAbility.filter(r => r.engine || r.ui).length;
    const covBoth = withAbility.filter(r => r.engine && r.ui).length;
    // Tracked and reported, never excluded from the denominator.
    const unparseable = withAbility.filter(r => !r.parseable);

    // ---- keyword aggregation -------------------------------------------------
    const kwMap = new Map<string, Row[]>();
    for (const r of rows) {
        const kws = new Set<string>([
            ...(r.card.keywordAbilities || []),
            ...((r.card.abilities || []).filter(a => a.type === 'keyword' && a.keyword).map(a => a.keyword!)),
        ]);
        for (const k of kws) {
            if (!kwMap.has(k)) kwMap.set(k, []);
            kwMap.get(k)!.push(r);
        }
    }
    const kwRows = [...kwMap.entries()]
        .map(([kw, rs]) => ({
            kw,
            total: rs.length,
            engine: rs.filter(r => r.engine).length,
            ui: rs.filter(r => r.ui).length,
            either: rs.filter(r => r.engine || r.ui).length,
        }))
        .sort((a, b) => b.total - a.total);

    // ---- uncovered, ranked by set (proxy for relevance) ----------------------
    const uncovered = withAbility.filter(r => !r.engine && !r.ui);
    const uncoveredBySet = new Map<string, number>();
    for (const r of uncovered) {
        const s = r.card.setCode || '?';
        uncoveredBySet.set(s, (uncoveredBySet.get(s) || 0) + 1);
    }

    const lines: string[] = [];
    lines.push('# Coverage Matrix', '');
    lines.push('_Generated by `npx tsx src/scripts/coverage-matrix.ts` — do not edit by hand._', '');
    lines.push(`Generated: ${new Date().toISOString().split('T')[0]}`, '');
    lines.push('Cross-references every card against the test corpus. A card is "covered" by a layer');
    lines.push('when its exact `fullName` appears as a string literal in that layer\'s tests.', '');
    lines.push(`- **engine** — ${engineFiles.length} vitest files (\`*.test.ts\`)`);
    lines.push(`- **ui** — ${uiFiles.length} Playwright specs (\`src/tests/e2e/**/*.spec.ts\`)`, '');

    lines.push('## Summary', '');
    lines.push('| Metric | Count | % of cards with abilities |');
    lines.push('|---|---:|---:|');
    lines.push(`| Unique cards | ${unique.length} | — |`);
    lines.push(`| …with abilities (testable) | ${withAbility.length} | 100% |`);
    lines.push(`| …vanilla (no abilities) | ${unique.length - withAbility.length} | — |`);
    lines.push(`| Covered by engine tests | ${covEngine} | ${pct(covEngine, withAbility.length)} |`);
    lines.push(`| Covered by UI tests | ${covUi} | ${pct(covUi, withAbility.length)} |`);
    lines.push(`| Covered by **both** layers | ${covBoth} | ${pct(covBoth, withAbility.length)} |`);
    lines.push(`| Covered by **either** layer | ${covEither} | ${pct(covEither, withAbility.length)} |`);
    lines.push(`| **Not covered anywhere** | **${uncovered.length}** | **${pct(uncovered.length, withAbility.length)}** |`);
    lines.push(`| …of which the parser cannot parse | ${unparseable.length} | ${pct(unparseable.length, withAbility.length)} |`);
    lines.push('');
    lines.push('> **Integrity note:** coverage means *a test references the card by exact name*.');
    lines.push('> Having a keyword that is tested on some other card does NOT count, and cards the');
    lines.push('> parser cannot handle are **kept in the denominator** (they are the most likely to');
    lines.push('> be broken). A previous revision violated both rules and reported a fake 100%.');
    lines.push('');

    lines.push('## Keyword coverage (ranked by card count)', '');
    lines.push('Highest-impact gaps first — a keyword with many cards and low coverage is the best');
    lines.push('place to add tests.', '');
    lines.push('| Keyword | Cards | engine | ui | either | covered |');
    lines.push('|---|---:|---:|---:|---:|---:|');
    for (const k of kwRows) {
        lines.push(`| ${k.kw} | ${k.total} | ${k.engine} | ${k.ui} | ${k.either} | ${pct(k.either, k.total)} |`);
    }
    lines.push('');

    lines.push('## Uncovered cards by set', '');
    lines.push('| Set | Uncovered cards with abilities |');
    lines.push('|---|---:|');
    for (const [s, n] of [...uncoveredBySet.entries()].sort((a, b) => b[1] - a[1])) {
        lines.push(`| ${s} | ${n} |`);
    }
    lines.push('');

    lines.push('## How to read this', '');
    lines.push('- This measures **reference coverage** (is the card exercised by a test at all), not');
    lines.push('  assertion quality. A referenced card can still be weakly tested.');
    lines.push('- Exact `fullName` matching means a card referenced only by a short name reads as');
    lines.push('  uncovered. That is deliberate — loose matching inflates the number badly.');
    lines.push('- Use the keyword table to pick the next batch: highest card count with lowest');
    lines.push('  coverage wins.');
    lines.push('');

    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, lines.join('\n'));

    console.log(`Wrote ${path.relative(ROOT, OUT)}`);
    console.log(`  cards with abilities: ${withAbility.length}`);
    console.log(`  covered (either):     ${covEither} (${pct(covEither, withAbility.length)})`);
    console.log(`  uncovered:            ${uncovered.length} (${pct(uncovered.length, withAbility.length)})`);
}

if (require.main === module) {
    main();
}
