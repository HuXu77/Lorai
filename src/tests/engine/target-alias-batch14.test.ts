import { AbilitySystemManager } from '../../engine/abilities/ability-system';
import { GameStateManager } from '../../engine/state';
import { TurnManager } from '../../engine/actions';
import { CardType, ZoneType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 14 — play (static play-cost marker).
 *
 * "…you pay 1 ⬡ less to play Items." (Belle's House - Maurice's Workshop, conditional on a
 * character being at the location) / "During your turn you pay 1 ⬡ less to play Locations."
 * (Map of Treasure Planet.)
 *
 * The parser emits `{type:'cost_reduction', reduction:1, target:{type:'play', cardType:'item'},
 * condition?}` on a STATIC ability. Before this batch getModifiedCost read `effect.filter`
 * (undefined) — and `matchesFilter(card, undefined)` passes EVERY card, so Belle's House
 * reduced the cost of every card type, and its "character here" condition was ignored
 * (fail-open). Now the filter/amount come off the marker target and the condition is honoured.
 */
describe('APP-612 target aliases — batch 14 (play cost marker)', () => {
    let gameState: GameStateManager;
    let turnManager: TurnManager;
    let abilitySystem: AbilitySystemManager;
    let player: any;

    beforeEach(() => {
        gameState = new GameStateManager();
        gameState.addPlayer('p1', 'Test Player 1');
        gameState.addPlayer('p2', 'Test Player 2');
        player = gameState.getPlayer('p1');
        turnManager = new TurnManager({ state: gameState.state } as any);
        abilitySystem = turnManager.abilitySystem;
    });

    const executorOf = () =>
        (abilitySystem as any).executor ?? (abilitySystem as any).effectExecutor;

    /** Register a static cost_reduction on a source card as the engine's staticAbilities map does. */
    function registerStatic(source: any, effect: any) {
        source.ownerId = 'p1';
        (abilitySystem as any).staticAbilities.set(source, [{ type: 'static', effects: [effect] }]);
    }

    it('reports as implemented', () => {
        expect(isTargetTypeImplemented('play')).toBe(true);
    });

    it('is a marker — resolving it yields no cards', async () => {
        const targets = await executorOf().resolveTargets(
            { type: 'play', cardType: 'item' },
            { player, card: { instanceId: 'src' }, eventContext: {} });
        expect(targets).toEqual([]);
    });

    it('Map of Treasure Planet: reduces LOCATIONS by 1, not other types', () => {
        const map = { instanceId: 'map-1', name: 'Map of Treasure Planet', type: CardType.Item, ownerId: 'p1' };
        registerStatic(map, { type: 'cost_reduction', reduction: 1, target: { type: 'play', cardType: 'location', count: 1 }, duration: 'turn' });

        const loc = { name: 'A Location', cost: 3, type: CardType.Location, ownerId: 'p1' };
        const hero = { name: 'Hero', cost: 3, type: CardType.Character, ownerId: 'p1' };
        expect(abilitySystem.getModifiedCost(loc, player)).toBe(2);   // -1
        expect(abilitySystem.getModifiedCost(hero, player)).toBe(3);  // untouched (was wrongly -1 before)
    });

    it("Belle's House: reduces ITEMS only, and ONLY while a character is at the location", () => {
        const house = { instanceId: 'house-1', name: "Belle's House - Maurice's Workshop", type: CardType.Location, ownerId: 'p1' };
        registerStatic(house, { type: 'cost_reduction', reduction: 1, target: { type: 'play', cardType: 'item' }, condition: { type: 'location_has_character', count: 1 } });

        const item = { name: 'An Item', cost: 3, type: CardType.Item, ownerId: 'p1' };
        const hero = { name: 'Hero', cost: 3, type: CardType.Character, ownerId: 'p1' };

        // No character at the house yet → condition not met → no reduction (was fail-open before).
        expect(abilitySystem.getModifiedCost(item, player)).toBe(3);

        // Put a character AT the house (locationId points at the house instance).
        player.addCardToZone({ name: 'Belle', type: CardType.Character, locationId: 'house-1' } as any, ZoneType.Play);
        expect(abilitySystem.getModifiedCost(item, player)).toBe(2);   // now -1
        expect(abilitySystem.getModifiedCost(hero, player)).toBe(3);   // type gate: characters unaffected
    });

    it("Belle's House condition ignores characters at OTHER locations", () => {
        const house = { instanceId: 'house-1', name: "Belle's House", type: CardType.Location, ownerId: 'p1' };
        registerStatic(house, { type: 'cost_reduction', reduction: 1, target: { type: 'play', cardType: 'item' }, condition: { type: 'location_has_character', count: 1 } });

        const item = { name: 'An Item', cost: 3, type: CardType.Item, ownerId: 'p1' };
        // A character sitting at a DIFFERENT location must not satisfy the condition.
        player.addCardToZone({ name: 'Elsewhere', type: CardType.Character, locationId: 'other-loc' } as any, ZoneType.Play);
        expect(abilitySystem.getModifiedCost(item, player)).toBe(3);
    });
});
