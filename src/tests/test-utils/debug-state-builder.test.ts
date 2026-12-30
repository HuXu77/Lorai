/**
 * Tests for the debug game state builder
 * 
 * Verifies that we can quickly set up any board state by card name
 */

import { createDebugGameState, createQuickDebugGame, addCardToHand, putCardIntoPlay, addCardsToDiscard } from '../test-utils/debug-state-builder';

describe('Debug State Builder', () => {
    describe('createDebugGameState', () => {
        it('should create a game with specified hand cards', async () => {
            const { game, p1Id } = await createDebugGameState({
                player1: {
                    hand: ['Mickey Mouse - Brave Little Tailor', 'Elsa - Spirit of Winter']
                }
            });

            const player = game.getPlayer(p1Id)!;
            expect(player.hand).toHaveLength(2);
            expect(player.hand[0].name).toBe('Mickey Mouse');
            expect(player.hand[1].name).toBe('Elsa');
        });

        it('should create a game with cards in play', async () => {
            const { game, p1Id, getP1Card } = await createDebugGameState({
                player1: {
                    play: ['Stitch - Rock Star', 'Captain Hook - Forceful Duelist'],
                    ink: 10
                }
            });

            const player = game.getPlayer(p1Id)!;
            expect(player.play).toHaveLength(2);
            expect(player.inkwell).toHaveLength(10);

            const stitch = getP1Card('Stitch');
            expect(stitch).toBeDefined();
            expect(stitch!.ready).toBe(true);
        });

        it('should handle exerted cards', async () => {
            const { getP1Card } = await createDebugGameState({
                player1: {
                    play: ['Moana - Of Motunui', 'Maui - Hero to All'],
                    exerted: ['Moana - Of Motunui']
                }
            });

            const moana = getP1Card('Moana');
            const maui = getP1Card('Maui');

            expect(moana!.ready).toBe(false);
            expect(maui!.ready).toBe(true);
        });

        it('should handle damaged cards', async () => {
            const { getP1Card } = await createDebugGameState({
                player1: {
                    play: ['Stitch - Rock Star'],
                    damaged: { 'Stitch - Rock Star': 3 }
                }
            });

            const stitch = getP1Card('Stitch');
            expect(stitch!.damage).toBe(3);
        });

        it('should create cards in discard pile', async () => {
            const { game, p1Id } = await createDebugGameState({
                player1: {
                    discard: ['Aladdin - Street Rat', 'Simba - Protective Cub']
                }
            });

            const player = game.getPlayer(p1Id)!;
            expect(player.discard).toHaveLength(2);
        });

        it('should set up deck in order', async () => {
            const { game, p1Id } = await createDebugGameState({
                player1: {
                    deck: ['Mickey Mouse - Brave Little Tailor', 'Elsa - Spirit of Winter', 'Stitch - Rock Star']
                }
            });

            const player = game.getPlayer(p1Id)!;
            expect(player.deck).toHaveLength(3);
            expect(player.deck[0].name).toBe('Mickey Mouse'); // Top of deck
        });

        it('should set lore for players', async () => {
            const { game, p1Id, p2Id } = await createDebugGameState({
                player1: { lore: 15 },
                player2: { lore: 10 }
            });

            expect(game.getPlayer(p1Id)!.lore).toBe(15);
            expect(game.getPlayer(p2Id)!.lore).toBe(10);
        });

        it('should set active player and turn count', async () => {
            const { game, p2Id } = await createDebugGameState({
                activePlayer: 2,
                turnCount: 5
            });

            expect(game.state.turnPlayerId).toBe(p2Id);
            expect(game.state.turnCount).toBe(5);
        });

        it('should support fuzzy card name matching', async () => {
            const { getP1Card } = await createDebugGameState({
                player1: {
                    play: ['Stitch - Rock Star']
                }
            });

            // getP1Card matches on name or fullName
            expect(getP1Card('Stitch')).toBeDefined();
            expect(getP1Card('Stitch - Rock Star')).toBeDefined();
        });

        it('should throw for unknown card names', async () => {
            await expect(createDebugGameState({
                player1: {
                    hand: ['Nonexistent Card That Does Not Exist']
                }
            })).rejects.toThrow(/Card not found/);
        });
    });

    describe('helper functions', () => {
        it('addCardToHand should add a card to player hand', async () => {
            const result = await createQuickDebugGame();
            const player = result.game.getPlayer(result.p1Id)!;

            expect(player.hand).toHaveLength(0);

            const instance = await addCardToHand(result, result.p1Id, 'Mickey Mouse - Brave Little Tailor');

            expect(player.hand).toHaveLength(1);
            expect(instance.name).toBe('Mickey Mouse');
        });

        it('putCardIntoPlay should add a card to play area', async () => {
            const result = await createQuickDebugGame();
            const player = result.game.getPlayer(result.p1Id)!;

            const instance = await putCardIntoPlay(result, result.p1Id, 'Stitch - Rock Star', {
                exerted: true,
                damage: 2
            });

            expect(player.play).toHaveLength(1);
            expect(instance.ready).toBe(false);
            expect(instance.damage).toBe(2);
        });

        it('addCardsToDiscard should add cards to discard pile', async () => {
            const result = await createQuickDebugGame();
            const player = result.game.getPlayer(result.p1Id)!;

            const instances = await addCardsToDiscard(result, result.p1Id, [
                'Aladdin - Street Rat',
                'Elsa - Spirit of Winter'
            ]);

            expect(player.discard).toHaveLength(2);
            expect(instances).toHaveLength(2);
        });
    });

    describe('findCard helper', () => {
        it('should find cards across all zones', async () => {
            const { findCard } = await createDebugGameState({
                player1: {
                    hand: ['Mickey Mouse - Brave Little Tailor'],
                    play: ['Stitch - Rock Star'],
                    discard: ['Elsa - Spirit of Winter']
                },
                player2: {
                    play: ['Moana - Of Motunui']
                }
            });

            expect(findCard('Mickey')).toBeDefined();
            expect(findCard('Stitch')).toBeDefined();
            expect(findCard('Elsa')).toBeDefined();
            expect(findCard('Moana')).toBeDefined();
        });
    });
});
