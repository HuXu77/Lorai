import * as fs from 'fs';
import * as path from 'path';
import { describe, it, expect } from 'vitest';
import {
    PlayerState,
    drawCard,
    peekDeckBottom,
    peekDeckTop,
    putCardsOnBottom,
    putCardsOnTop,
    takeCardFromBottom,
    takeCardFromTop,
} from '../../engine/state';
import { ZoneType, CardInstance } from '../../engine/models';

/**
 * Guards for the single-mover cure (architecture-review §6).
 *
 * A card's location lives twice — which zone array it's in, and `card.zone`. When those
 * disagree, code that reads `card.zone` is silently wrong (`banishCard` gated on a stale zone
 * and refused to banish). `PlayerState.moveCard` is the one sanctioned relocation: it removes
 * the instance from EVERY zone and re-adds it once to the target, so the two representations
 * cannot drift.
 *
 *   1. CONTRACT — moveCard keeps array membership and `card.zone` in lockstep, and a raw
 *      `.push` (the old idiom) provably does NOT (so the cure is load-bearing, not decorative).
 *   2. RATCHET — direct zone-array mutations in engine source may only shrink as call sites
 *      migrate onto moveCard. A new direct `.push`/`.splice`/filter-reassign that pushes the
 *      count above the baseline is a hard failure (use moveCard, or lower the baseline).
 */

function card(id: string, zone: ZoneType): CardInstance {
    return { instanceId: id, name: id, zone, ownerId: 'p1' } as any;
}

/** True iff every card sits in the array its `card.zone` names, and nowhere else. */
function zonesConsistent(p: PlayerState): boolean {
    const arrays: [ZoneType, CardInstance[]][] = [
        [ZoneType.Deck, p.deck], [ZoneType.Hand, p.hand], [ZoneType.Play, p.play],
        [ZoneType.Discard, p.discard], [ZoneType.Inkwell, p.inkwell],
    ];
    const seen = new Set<string>();
    for (const [zone, arr] of arrays) {
        for (const c of arr) {
            if (c.zone !== zone) return false;      // array says one thing, card.zone another
            if (seen.has(c.instanceId)) return false; // same instance in two zones
            seen.add(c.instanceId);
        }
    }
    return true;
}

describe('moveCard keeps location consistent', () => {
    it('moves a card between zones, updating both the array and card.zone', () => {
        const p = new PlayerState('p1', 'P1');
        const c = card('c1', ZoneType.Play);
        p.play.push(c);

        p.moveCard(c, ZoneType.Hand);

        expect(p.play).toHaveLength(0);
        expect(p.hand).toEqual([c]);
        expect(c.zone).toBe(ZoneType.Hand);
        expect(zonesConsistent(p)).toBe(true);
    });

    it('scrubs a stale duplicate so a card is never in two zones', () => {
        const p = new PlayerState('p1', 'P1');
        const c = card('c1', ZoneType.Play);
        p.play.push(c);
        p.discard.push(c); // stale duplicate (the exact §6 mess)

        p.moveCard(c, ZoneType.Hand);

        expect(p.play).toHaveLength(0);
        expect(p.discard).toHaveLength(0);
        expect(p.hand).toEqual([c]);
        expect(zonesConsistent(p)).toBe(true);
    });

    it('uses object identity for lightweight cards without an instanceId', () => {
        const p = new PlayerState('p1', 'P1');
        const existingInk = { ready: true } as CardInstance;
        const deckCard = { name: 'Deck Card' } as CardInstance;
        p.inkwell.push(existingInk);
        p.deck.push(deckCard);

        p.moveCard(deckCard, ZoneType.Inkwell);

        expect(p.inkwell).toEqual([existingInk, deckCard]);
        expect(p.deck).toHaveLength(0);
    });

    it('a raw .push (the old idiom) leaves array and card.zone divergent — proving moveCard is needed', () => {
        const p = new PlayerState('p1', 'P1');
        const c = card('c1', ZoneType.Play);
        p.play.push(c);

        // Old idiom: push to the new zone but forget to update card.zone.
        p.hand.push(c);

        expect(zonesConsistent(p)).toBe(false); // divergent — the bug this cure removes
    });
});

describe('deck ordering and draw identity', () => {
    it('treats index 0 as bottom and the final entry as top', () => {
        const p = new PlayerState('p1', 'P1');
        const bottom = card('bottom', ZoneType.Deck);
        const middle = card('middle', ZoneType.Deck);
        const top = card('top', ZoneType.Deck);
        p.deck.push(bottom, middle, top);

        expect(peekDeckBottom(p)).toBe(bottom);
        expect(peekDeckTop(p)).toBe(top);
        expect(takeCardFromTop(p)).toBe(top);
        expect(takeCardFromBottom(p)).toBe(bottom);
        expect(p.deck).toEqual([middle]);
    });

    it('places existing instances on the named deck end without duplicating them', () => {
        const p = new PlayerState('p1', 'P1');
        const existingTop = card('existing-top', ZoneType.Deck);
        const fromHand = card('from-hand', ZoneType.Hand);
        const fromDiscard = card('from-discard', ZoneType.Discard);
        p.deck.push(existingTop);
        p.hand.push(fromHand);
        p.discard.push(fromDiscard);

        putCardsOnBottom(p, fromHand);
        putCardsOnTop(p, fromDiscard);

        expect(p.deck).toEqual([fromHand, existingTop, fromDiscard]);
        expect(p.hand).toHaveLength(0);
        expect(p.discard).toHaveLength(0);
        expect(zonesConsistent(p)).toBe(true);
    });

    it('draws the same object with the same instance state and ID', () => {
        const p = new PlayerState('p1', 'P1');
        const original = { ...card('stable-id', ZoneType.Deck), ready: false, damage: 3 };
        p.deck.push(original);

        const drawn = drawCard(p);

        expect(drawn).toBe(original);
        expect(drawn?.instanceId).toBe('stable-id');
        expect(drawn?.ready).toBe(false);
        expect(drawn?.damage).toBe(3);
        expect(p.deck).toHaveLength(0);
        expect(p.hand).toEqual([original]);
        expect(zonesConsistent(p)).toBe(true);
    });
});

describe('direct zone-array mutation ratchet', () => {
    // Engine source (excluding state.ts, the sanctioned home of moveCard/addCardToZone).
    const ENGINE = path.resolve(__dirname, '../../engine');
    // The §6 migration is complete. 2026-08-17: 19 → 4. Most residuals were redundant manual
    // removals right before a helper that already detaches (putCardsOnTop/Bottom, moveCardToZone) —
    // deleted — plus token/copy creation, which moveCardToZone handles for fresh cards (detach is a
    // no-op). The 4 that remain are genuine: two "remove from discard to play the card during its
    // own resolution" sites (no transient zone for a resolving card), a banish-ally whose
    // out-of-game-vs-discard destination is a separate rules question, and the gain_control
    // cross-owner detach (moveCard is single-player and cannot reach another player's zones).
    const BASELINE = 4;

    function walk(dir: string): string[] {
        const out: string[] = [];
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, e.name);
            if (e.isDirectory()) out.push(...walk(full));
            else if (e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') && !e.name.endsWith('.spec.ts')
                && e.name !== 'state.ts') out.push(full);
        }
        return out;
    }

    it(`has at most ${BASELINE} direct zone-array mutations (may only shrink)`, () => {
        const re = /\.(play|hand|discard|deck|inkwell)\.(push|splice|unshift)\(|\.(play|hand|discard|deck|inkwell)\s*=\s*[^;]*\.filter\(/g;
        let count = 0;
        for (const f of walk(ENGINE)) {
            count += (fs.readFileSync(f, 'utf8').match(re) || []).length;
        }
        expect(
            count,
            `${count} direct zone-array mutations in engine source; ratchet is ${BASELINE}. ` +
            `Migrating a move onto PlayerState.moveCard should DROP this — lower the baseline. ` +
            `If it grew, a new site relocates a card by hand instead of via moveCard.`
        ).toBeLessThanOrEqual(BASELINE);
    });

    it('keeps deck-end choices and existing-instance relocation inside state helpers', () => {
        const rawDeckEnd = /\.deck\.(push|unshift|pop|shift|splice)\(/;
        const reinstantiateExisting = /\.addCardToZone\(/;
        const violations: string[] = [];

        for (const f of walk(ENGINE)) {
            const source = fs.readFileSync(f, 'utf8');
            if (rawDeckEnd.test(source) || reinstantiateExisting.test(source)) {
                violations.push(path.relative(ENGINE, f));
            }
        }

        expect(
            violations,
            'Use the named deck helpers for ordering and moveCardToZone/drawCard for existing instances.'
        ).toEqual([]);
    });
});
