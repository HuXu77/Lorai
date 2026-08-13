import * as fs from 'fs';
import * as path from 'path';
import { parseToAbilityDefinition } from '../../engine/ability-parser';

/**
 * Guard against triggered abilities that listen for an event the engine never emits.
 *
 * A triggered ability registers a listener for `ability.event`. If nothing ever emits that
 * event, the listener simply never fires — no error, no warning, and the card looks perfectly
 * healthy to the parser, the coverage matrix and every test.
 *
 * This is how `character_banished_in_challenge` (19 cards) and
 * `character_challenged_and_banished` (7 cards) were both dead: the enum defined them, the
 * parser produced them, and `banishment.ts` emitted only their mirror image
 * `CHALLENGE_BANISH` ("when this character banishes ANOTHER"). Cheshire Cat, Helga Sinclair,
 * Kuzco and Marshmallow simply did nothing when banished. (APP-614)
 *
 * `on_quest` was one of these and is now fixed — the enum documented it as an alias of
 * `card_quested`, so quest-action emits both. ⚠️ But check before assuming any remaining
 * entry is "just an alias": `card_enters_play` reads like one and is NOT (see its note
 * below). And fixing an alias is only safe once the trigger FILTERS work — firing an event
 * whose `name`/`subtype`/`condition` filters are ignored makes the ability do the wrong
 * thing, which is worse than doing nothing.
 */

const ROOT = path.resolve(__dirname, '../../..');

/**
 * ⚠️ RATCHET — events that real cards listen for but nothing emits, so those abilities are
 * DEAD. This list must only ever get shorter. Tracked as APP-614.
 */
const KNOWN_DEAD_EVENTS: ReadonlySet<string> = new Set([
    // card_put_under — REVIVED (APP-614). Placement funnels through
    // effects/put-card-under.ts's putCardUnder, which emits CARD_PUT_UNDER and unifies the
    // cardsUnder/meta.cardsUnder representations. See put-card-under-trigger.test.ts + guard.
    // card_healed — REVIVED (APP-614). Healing now funnels through combat/healing.ts's
    // healCharacter, which emits CARD_HEALED. See heal-trigger.test.ts + heal-centralization-guard.
    // card_moved_to_location — REVIVED (APP-614). Moves funnel through
    // game-actions/move-to-location.ts's moveCharacterToLocation, which emits
    // CARD_MOVED_TO_LOCATION. See move-to-location-trigger.test.ts + guard.
    // card_enters_play — REVIVED (APP-614). Permanents entering play emit a self-gated
    // CARD_ENTERS_PLAY from play-card-action.ts; the exert choice moved onto exert_self so it
    // prompts. See enters-play-trigger.test.ts + enters-play-guard.test.ts.
    // card_returned_to_hand — REVIVED (APP-614). All returns funnel through
    // combat/return-to-hand.ts's returnCardToHand, which emits CARD_RETURNED_TO_HAND with
    // fromZone. See return-to-hand-trigger.test.ts + return-to-hand-guard.test.ts.
    // character_chosen_for_support — REVIVED (APP-614). applySupport (quest-action.ts) emits it
    // with the chosen character as the event target. See support-chosen-trigger.test.ts.
    //
    // ALL APP-614 dead events are now revived — this set is intentionally EMPTY. The real
    // handling `card_enters_play` needed (the exert choice is a play-time prompt, not an
    // unconditional effect) landed via exert_self optional; see enters-play-trigger.test.ts.
]);

// All of APP-614's dead events are revived. The ratchet is now ZERO — a NEW dead event (a card
// listening for an event nothing emits) is a hard failure with nowhere to hide.
const MAX_DEAD_EVENTS = 0;
const MAX_AFFECTED_CARDS = 0;

/** Event string values the engine actually emits, read from the source. */
function emittedEvents(): Set<string> {
    const eventsSrc = fs.readFileSync(path.join(ROOT, 'src/engine/abilities/events.ts'), 'utf8');

    // GameEvent member -> string value
    const memberToValue = new Map<string, string>();
    for (const m of eventsSrc.matchAll(/([A-Z0-9_]+)\s*=\s*'([a-z0-9_]+)'/g)) {
        memberToValue.set(m[1], m[2]);
    }

    const emitted = new Set<string>();
    const walk = (dir: string) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const f = path.join(dir, e.name);
            if (e.isDirectory()) walk(f);
            else if (f.endsWith('.ts')) {
                const src = fs.readFileSync(f, 'utf8');
                for (const m of src.matchAll(/emitEvent\(\s*GameEvent\.([A-Z0-9_]+)/g)) {
                    const val = memberToValue.get(m[1]);
                    if (val) emitted.add(val);
                }
                for (const m of src.matchAll(/emitEvent\(\s*'([a-z0-9_]+)'/g)) {
                    emitted.add(m[1]);
                }
            }
        }
    };
    walk(path.join(ROOT, 'src/engine'));
    return emitted;
}

/** Events that triggered abilities on real cards listen for. */
function listenedEvents(): Map<string, Set<string>> {
    const db = JSON.parse(fs.readFileSync(path.join(ROOT, 'allCards.json'), 'utf8'));
    const listened = new Map<string, Set<string>>();

    const byName = new Map<string, any>();
    for (const c of db.cards) if (c.fullName && !byName.has(c.fullName)) byName.set(c.fullName, c);

    for (const card of byName.values()) {
        if (!(card.abilities?.length || card.fullTextSections?.length)) continue;
        try {
            const defs: any[] = parseToAbilityDefinition(card as any) as any;
            for (const d of defs || []) {
                if (d?.type === 'triggered' && typeof d.event === 'string') {
                    if (!listened.has(d.event)) listened.set(d.event, new Set());
                    listened.get(d.event)!.add(card.fullName);
                }
            }
        } catch { /* parse failures are covered by parser-coverage-guard.test.ts */ }
    }
    return listened;
}

describe('No triggered ability listens for an event that is never emitted', () => {
    const emitted = emittedEvents();
    const listened = listenedEvents();

    it('sanity: the emitted-event scan actually found events', () => {
        // If this regex-based scan silently found nothing, every assertion below would
        // "pass" by reporting everything as dead, or fail confusingly. Pin it.
        expect(emitted.size).toBeGreaterThan(10);
        expect(emitted).toContain('card_played');
        expect(emitted).toContain('character_banished_in_challenge');
    });

    it('reports no NEW dead events', () => {
        const offenders = [...listened.entries()]
            .filter(([e]) => !emitted.has(e) && !KNOWN_DEAD_EVENTS.has(e))
            .map(([e, cards]) => `  '${e}' — ${cards.size} card(s), e.g. ${[...cards][0]}`);

        expect(
            offenders,
            'Cards listen for these events but NOTHING emits them, so those triggered ' +
            'abilities are dead and fail silently. Emit the event (or fix the alias at the ' +
            'parser), or add it to KNOWN_DEAD_EVENTS with a reason and raise the ratchet:\n' +
            offenders.join('\n')
        ).toEqual([]);
    });

    it('holds or improves the ratchet', () => {
        const dead = [...listened.entries()].filter(([e]) => !emitted.has(e));
        const cards = new Set<string>();
        dead.forEach(([, cs]) => cs.forEach(c => cards.add(c)));

        expect(dead.length, 'distinct dead events').toBeLessThanOrEqual(MAX_DEAD_EVENTS);
        expect(cards.size, 'cards with a dead triggered ability').toBeLessThanOrEqual(MAX_AFFECTED_CARDS);
    });

    it('the known-dead list has no stale entries', () => {
        const revived = [...KNOWN_DEAD_EVENTS].filter(e => emitted.has(e));
        expect(revived, 'now emitted — remove from KNOWN_DEAD_EVENTS').toEqual([]);
    });
});
