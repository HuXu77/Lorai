import { TestHarness } from '../engine-test-utils';
import { ZoneType } from '../../engine/models';
import { executeMove } from '../../engine/game-actions';

/**
 * `card_moved_to_location` triggers, and their self / destination gating (APP-614).
 *
 * Moving a character to a location was a bare `character.locationId = …` at three sites, none
 * emitting — so five "when this character moves to a location" cards were silently dead. Moves
 * now route through `moveCharacterToLocation` (game-actions/move-to-location.ts), the one place
 * `CARD_MOVED_TO_LOCATION` is emitted, carrying the destination location and where the mover
 * came from.
 *
 * ⚠️ Gating (event-bus.ts) is load-bearing:
 *   - "THIS character moves" (Cubby, Peter Pan) must fire only for the character that moved,
 *   - and Peter Pan reads the DESTINATION location's ◊ off the event context.
 * The negative (a different character moving must not buff Cubby) is asserted as hard as the
 * positive.
 */
describe('card_moved_to_location triggers and self/destination gating', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initGame([], []);
    });

    const strOf = (card: any) => h.turnManager.abilitySystem.getModifiedStat(card, 'strength');

    function addLocation(ownerId: string, lore: number) {
        const owner = h.getPlayer(ownerId);
        const loc = h.createCard(ownerId, {
            name: 'Test Location', type: 'Location' as any, lore, willpower: 6, moveCost: 0,
        });
        loc.zone = ZoneType.Play;
        owner.play.push(loc);
        return loc;
    }

    it('Cubby gets +3 ¤ when HE moves to a location', async () => {
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [{ name: 'Cubby - Mighty Lost Boy', ready: true, turnPlayed: 0 } as any]);
        const cubby = p1.play[0];
        const loc = addLocation(h.p1Id, 1);

        const before = strOf(cubby);
        await executeMove(h.turnManager, p1, cubby.instanceId, loc.instanceId);
        h.turnManager.recalculateEffects();

        expect(cubby.locationId, 'Cubby actually moved to the location').toBe(loc.instanceId);
        expect(strOf(cubby), 'Cubby should get +3 ¤ from moving to a location').toBe(before + 3);
    });

    it('does NOT buff Cubby when a DIFFERENT character moves (self gate)', async () => {
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [
            { name: 'Cubby - Mighty Lost Boy', ready: true, turnPlayed: 0 } as any,
            { name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 } as any,
        ]);
        const cubby = p1.play[0];
        const mickey = p1.play[1];
        const loc = addLocation(h.p1Id, 1);

        const before = strOf(cubby);
        await executeMove(h.turnManager, p1, mickey.instanceId, loc.instanceId);
        h.turnManager.recalculateEffects();

        expect(mickey.locationId, 'Mickey moved').toBe(loc.instanceId);
        expect(strOf(cubby), 'Cubby must NOT be buffed by another character moving').toBe(before);
    });

    it('Peter Pan gains lore equal to the destination location\'s ◊', async () => {
        // "Once per turn, when this character moves to a location, gain lore equal to that
        // location's ◊." Reads the destination location off the event context.
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [{ name: 'Peter Pan - Lost Boy Leader', ready: true, turnPlayed: 0 } as any]);
        const peter = p1.play[0];
        const loc = addLocation(h.p1Id, 2);
        p1.lore = 0;

        await executeMove(h.turnManager, p1, peter.instanceId, loc.instanceId);

        expect(peter.locationId, 'Peter Pan moved').toBe(loc.instanceId);
        expect(p1.lore, "Peter Pan should gain lore equal to the location's 2 ◊").toBe(2);
    });
});
