import { parseClause } from '../../engine/conditions';
import { AbilitySystemManager } from '../../engine/abilities/ability-system';
import { GameStateManager } from '../../engine/state';
import { TurnManager } from '../../engine/actions';
import { CardType, ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 15 — move-cost markers (player_move_cost, move_to_location).
 *
 * All 6 producers reduce the cost to MOVE a character to a location, consumed by
 * getModifiedMoveCost (not by target resolution). Two real bugs are fixed here:
 *   - player_move_cost ("your <filter> characters move here for free/less" — Sorcerer's Tower,
 *     Jolly Roger, Sherwood Forest, RLS Legacy): the character filter was IGNORED, so Jolly
 *     Roger freed every character, not just Pirates. Ownership, the filter, RLS's `conditional`
 *     wrapper and the amount sign are now honoured.
 *   - move_to_location ("pay N less to move your characters/this character to a location" — Map
 *     of Treasure Planet, Raksha): not consumed at all. Now reduces move cost from any controlled
 *     source (Map is an Item, not the moving character).
 */
describe('APP-612 target aliases — batch 15 (move-cost markers)', () => {
    let gameState: GameStateManager;
    let turnManager: TurnManager;
    let abilitySystem: AbilitySystemManager;
    let player: any;

    beforeEach(() => {
        gameState = new GameStateManager();
        gameState.addPlayer('p1', 'Test Player 1');
        gameState.addPlayer('p2', 'Test Player 2');
        player = gameState.getPlayer('p1');
        turnManager = new TurnManager(gameState);
        abilitySystem = turnManager.abilitySystem;
    });

    const executorOf = () =>
        (abilitySystem as any).executor ?? (abilitySystem as any).effectExecutor;

    function registerStatic(source: any, effect: any) {
        (abilitySystem as any).staticAbilities.set(source, [{ type: 'static', effects: [effect] }]);
    }
    const loc = (moveCost: number, ownerId = 'p1', extra: any = {}) =>
        ({ instanceId: 'loc-1', name: 'A Location', type: CardType.Location, ownerId, moveCost, ...extra });
    const char = (ownerId = 'p1', extra: any = {}) =>
        ({ instanceId: 'ch-1', name: 'Someone', type: CardType.Character, ownerId, ...extra });

    it('reports both markers as implemented', () => {
        expect(isTargetTypeImplemented('player_move_cost')).toBe(true);
        expect(isTargetTypeImplemented('move_to_location')).toBe(true);
    });

    it('markers resolve to no cards', async () => {
        const ctx = { player, card: { instanceId: 'src' }, eventContext: {} };
        expect(await executorOf().resolveTargets({ type: 'player_move_cost', filter: { subtype: 'Pirate' } }, ctx)).toEqual([]);
        expect(await executorOf().resolveTargets({ type: 'move_to_location', target: { type: 'self' } }, ctx)).toEqual([]);
    });

    it('Jolly Roger: Pirates move here free, non-Pirates pay full (filter honoured)', () => {
        const ship = loc(2);
        registerStatic(ship, { type: 'move_cost_modifier', amount: 'free', target: { type: 'player_move_cost', filter: { subtype: 'Pirate' } } });

        const pirate = char('p1', { subtypes: ['Pirate'] });
        const civilian = char('p1', { subtypes: ['Hero'] });
        expect(abilitySystem.getModifiedMoveCost(pirate, ship)).toBe(0);   // free
        expect(abilitySystem.getModifiedMoveCost(civilian, ship)).toBe(2); // NOT freed (was 0 before)
    });

    it("player_move_cost respects ownership — opponent's character is not freed", () => {
        const ship = loc(2, 'p1');
        registerStatic(ship, { type: 'move_cost_modifier', amount: 'free', target: { type: 'player_move_cost', filter: { subtype: 'Pirate' } } });
        const enemyPirate = char('p2', { subtypes: ['Pirate'] });
        expect(abilitySystem.getModifiedMoveCost(enemyPirate, ship)).toBe(2);
    });

    it('RLS Legacy: -2 only while a character is here (conditional + negative-amount sign)', () => {
        const ship = loc(3, 'p1');
        registerStatic(ship, {
            type: 'conditional',
            condition: { type: 'has_character_here' },
            effect: { type: 'move_cost_modifier', amount: -2, target: { type: 'player_move_cost', destination: 'self' } },
        });
        const mover = char('p1');

        // No character here yet → no discount (not a cost INCREASE, which the old `-= amount` gave).
        expect(abilitySystem.getModifiedMoveCost(mover, ship)).toBe(3);

        // A character sitting at the ship → pay 2 less.
        player.addCardToZone({ name: 'Crew', type: CardType.Character, locationId: 'loc-1' } as any, ZoneType.Play);
        expect(abilitySystem.getModifiedMoveCost(mover, ship)).toBe(1);
    });

    it('Map of Treasure Planet (Item): your characters move for 1 less to ANY location', () => {
        const map = { instanceId: 'map-1', name: 'Map of Treasure Planet', type: CardType.Item, ownerId: 'p1' };
        registerStatic(map, { type: 'cost_reduction', reduction: 1, target: { type: 'move_to_location', target: { type: 'all_characters', mine: true } } });

        const mine = char('p1');
        const enemy = char('p2');
        expect(abilitySystem.getModifiedMoveCost(mine, loc(3))).toBe(2);   // -1
        expect(abilitySystem.getModifiedMoveCost(enemy, loc(3, 'p2'))).toBe(3); // opponent's Map doesn't help them here
    });

    it('Raksha: reduces only ITS OWN move (inner target self)', () => {
        const raksha = { instanceId: 'ch-1', name: 'Raksha - Fearless Mother', type: CardType.Character, ownerId: 'p1' };
        registerStatic(raksha, { type: 'cost_reduction', reduction: 1, target: { type: 'move_to_location', target: { type: 'self' } }, condition: { type: 'gate', gate: parseClause("unless you've paid to move this character this turn") } });

        const other = { instanceId: 'ch-2', name: 'Other', type: CardType.Character, ownerId: 'p1' };
        expect(abilitySystem.getModifiedMoveCost(raksha, loc(3))).toBe(2); // Raksha herself: -1
        expect(abilitySystem.getModifiedMoveCost(other, loc(3))).toBe(3);  // a different character: unaffected
    });
});
