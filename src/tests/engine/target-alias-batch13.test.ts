import { AbilitySystemManager } from '../../engine/abilities/ability-system';
import { GameStateManager } from '../../engine/state';
import { TurnManager } from '../../engine/actions';
import { CardType } from '../../engine/models';
import { isTargetTypeImplemented } from '../../engine/abilities/target-types';

/**
 * APP-612 batch 13 — next_card_played (cost-modifier marker).
 *
 * "⟳ — You pay 1 ⬡ less for the next character you play this turn." (Lantern, Pluto,
 * Heart of Atlantis, Gaston, Hamm, Scrooge's Top Hat, Dr. Facilier's Cards, Starlight Vial.)
 *
 * The parser emits `{type:'cost_reduction', amount, target:{type:'next_card_played',
 * filter:{cardType}}, duration:'next_card'}`. Two things were wrong before this batch:
 *   1. cost-family pushed `filter: effect.filter` (undefined) — the affected type actually
 *      lives on `target.filter.cardType`, so the reduction matched NO card and Lantern was
 *      a silent no-op.
 *   2. it pushed `duration:'next_card'`, which the one-shot consumer never removes, so a
 *      fixed reduction would have leaked to every later card that turn.
 * cost-family now normalises the marker to `{filter:<lowercased cardType>, duration:'one_use'}`.
 *
 * The target itself resolves to no cards by design — it names a *future* card, not one in play.
 */
describe('APP-612 target aliases — batch 13 (next_card_played)', () => {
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

    const lanternEffect = (amount: number, cardType: string) => ({
        type: 'cost_reduction',
        amount,
        target: { type: 'next_card_played', filter: { cardType } },
        duration: 'next_card',
    });

    const activate = async (effect: any) =>
        executorOf().execute(effect, {
            player,
            card: { instanceId: 'src-1', ownerId: 'p1' },
            abilityName: 'BIRTHDAY LIGHTS',
        });

    it('reports as implemented', () => {
        expect(isTargetTypeImplemented('next_card_played')).toBe(true);
    });

    it('is a marker — resolving it yields no cards', async () => {
        const targets = await executorOf().resolveTargets(
            { type: 'next_card_played', filter: { cardType: 'character' } },
            { player, card: { instanceId: 'src-1' }, eventContext: {} });
        expect(targets).toEqual([]);
    });

    it('registers a one-shot, type-filtered reduction (not the broken undefined/next_card shape)', async () => {
        await activate(lanternEffect(1, 'character'));
        expect(player.costReductions).toHaveLength(1);
        expect(player.costReductions[0]).toMatchObject({
            amount: 1,
            filter: { cardType: 'character' },
            duration: 'one_use',
        });
    });

    it('reduces the next CHARACTER but leaves items untouched (Lantern)', async () => {
        await activate(lanternEffect(1, 'character'));
        const hero = { name: 'Hero', cost: 3, type: CardType.Character, ownerId: 'p1' };
        const gadget = { name: 'Gadget', cost: 3, type: CardType.Item, ownerId: 'p1' };
        expect(abilitySystem.getModifiedCost(hero, player)).toBe(2);   // -1
        expect(abilitySystem.getModifiedCost(gadget, player)).toBe(3); // type gate: unchanged
    });

    it('honours a larger amount (Heart of Atlantis, -2)', async () => {
        await activate(lanternEffect(2, 'character'));
        const hero = { name: 'Hero', cost: 5, type: CardType.Character, ownerId: 'p1' };
        expect(abilitySystem.getModifiedCost(hero, player)).toBe(3); // 5 - 2
    });

    it('honours a different card type (Dr. Facilier\'s Cards / Starlight Vial — actions only)', async () => {
        await activate(lanternEffect(1, 'action'));
        const spell = { name: 'Spell', cost: 3, type: CardType.Action, ownerId: 'p1' };
        const hero = { name: 'Hero', cost: 3, type: CardType.Character, ownerId: 'p1' };
        expect(abilitySystem.getModifiedCost(spell, player)).toBe(2);
        expect(abilitySystem.getModifiedCost(hero, player)).toBe(3); // characters unaffected
    });

    // The one-shot expiry itself (duration:'one_use' being removed on play) is exercised end to
    // end by play-card-action's consumer and its own tests; here we pin the SHAPE that makes that
    // consumer fire — see the "one-shot, type-filtered" case above.
});
