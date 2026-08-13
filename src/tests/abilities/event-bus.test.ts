import { EventBus } from '../../engine/abilities/event-bus';
import { GameEvent, EventContext } from '../../engine/abilities/events';
import { TriggeredAbility } from '../../engine/abilities/types';

describe('EventBus', () => {
    let eventBus: EventBus;

    beforeEach(() => {
        eventBus = new EventBus();
    });

    describe('Registration', () => {
        it('should register triggered abilities', () => {
            const ability: TriggeredAbility = {
                id: 'test-1',
                cardId: 'card-1',
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{ type: 'draw', amount: 1 }],
                rawText: 'When you play this character, draw a card'
            };

            const card = { id: 'card-1' };
            eventBus.register(ability, card);

            const listeners = eventBus.getListeners(GameEvent.CARD_PLAYED);
            expect(listeners).toHaveLength(1);
            expect(listeners[0].ability).toBe(ability);
            expect(listeners[0].card).toBe(card);
        });

        it('should not register non-triggered abilities', () => {
            const ability: any = {
                id: 'test-1',
                cardId: 'card-1',
                type: 'static', // Not triggered!
                effects: [],
                rawText: 'Static ability'
            };

            const card = { id: 'card-1' };
            eventBus.register(ability, card);

            const allListeners = eventBus.getListeners();
            expect(allListeners).toHaveLength(0);
        });
    });

    describe('Event Emission', () => {
        it('should trigger abilities when event is emitted', () => {
            const ability: TriggeredAbility = {
                id: 'test-1',
                cardId: 'card-1',
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{ type: 'draw', amount: 1 }],
                rawText: 'When you play this character, draw a card'
            };

            const card = { id: 'card-1' };
            eventBus.register(ability, card);

            const context: Partial<EventContext> = {
                card,
                player: { id: 'player-1' }
            };

            const triggered = eventBus.emit(GameEvent.CARD_PLAYED, context);

            expect(triggered).toHaveLength(1);
            expect(triggered[0].ability).toBe(ability);
        });

        it('should not trigger abilities for different events', () => {
            const ability: TriggeredAbility = {
                id: 'test-1',
                cardId: 'card-1',
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{ type: 'draw', amount: 1 }],
                rawText: 'When you play this character, draw a card'
            };

            const card = { id: 'card-1' };
            eventBus.register(ability, card);

            const context: Partial<EventContext> = {
                card,
                player: { id: 'player-1' }
            };

            const triggered = eventBus.emit(GameEvent.CARD_QUESTED, context);

            expect(triggered).toHaveLength(0);
        });

        it('should check conditions before triggering', () => {
            const ability: TriggeredAbility = {
                id: 'test-1',
                cardId: 'card-1',
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                eventConditions: [{ type: 'is_self', card: { id: 'card-1' } }],
                effects: [{ type: 'draw', amount: 1 }],
                rawText: 'When you play this character, draw a card'
            };

            const card = { id: 'card-1' };
            eventBus.register(ability, card);

            // Should trigger when card matches
            const triggered1 = eventBus.emit(GameEvent.CARD_PLAYED, { card });
            expect(triggered1).toHaveLength(1);

            // Should NOT trigger when different card
            const triggered2 = eventBus.emit(GameEvent.CARD_PLAYED, { card: { id: 'card-2' } });
            expect(triggered2).toHaveLength(0);
        });

        it('applies canonical type, object-bound, ownership, and self-exclusion filters', () => {
            const ability: TriggeredAbility = {
                id: 'filtered-play',
                cardId: 'watcher',
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                triggerFilter: {
                    mine: true,
                    type: 'character',
                    cost: { max: 2 },
                    excludeSelf: true,
                },
                effects: [{ type: 'draw', amount: 1 }],
                rawText: 'Whenever you play another character with cost 2 or less, draw a card',
            };
            const watcher = { instanceId: 'watcher', ownerId: 'p1', type: 'Character', cost: 2 };
            eventBus.register(ability, watcher);

            expect(eventBus.emit(GameEvent.CARD_PLAYED, {
                card: { instanceId: 'cheap', ownerId: 'p1', type: 'Character', cost: 2 },
                player: { id: 'p1' },
            })).toHaveLength(1);
            expect(eventBus.emit(GameEvent.CARD_PLAYED, {
                card: { instanceId: 'expensive', ownerId: 'p1', type: 'Character', cost: 3 },
                player: { id: 'p1' },
            })).toHaveLength(0);
            expect(eventBus.emit(GameEvent.CARD_PLAYED, {
                card: watcher,
                player: { id: 'p1' },
            })).toHaveLength(0);
            expect(eventBus.emit(GameEvent.CARD_PLAYED, {
                card: { instanceId: 'opposing', ownerId: 'p2', type: 'Character', cost: 1 },
                player: { id: 'p2' },
            })).toHaveLength(0);
        });

        it('recognizes a played Song without treating every Action as a Song', () => {
            const ability: TriggeredAbility = {
                id: 'opposing-song',
                cardId: 'contract',
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                triggerFilter: { opponent: true, type: 'song' },
                effects: [{ type: 'draw', amount: 1 }],
                rawText: 'Whenever an opponent plays a song, draw a card',
            };
            eventBus.register(ability, { instanceId: 'contract', ownerId: 'p1' });

            expect(eventBus.emit(GameEvent.CARD_PLAYED, {
                card: { instanceId: 'song', ownerId: 'p2', type: 'Action', subtypes: ['Song'] },
                player: { id: 'p2' },
            })).toHaveLength(1);
            expect(eventBus.emit(GameEvent.CARD_PLAYED, {
                card: { instanceId: 'action', ownerId: 'p2', type: 'Action', subtypes: [] },
                player: { id: 'p2' },
            })).toHaveLength(0);
        });

        it('limits "this character sings" triggers to the actual singer', () => {
            const ability: TriggeredAbility = {
                id: 'self-sings',
                cardId: 'singer',
                type: 'triggered',
                event: GameEvent.CARD_SINGS_SONG,
                effects: [{ type: 'draw', amount: 1 }],
                rawText: 'Whenever this character sings a song, draw a card',
            };
            const singer = { instanceId: 'singer', ownerId: 'p1' };
            eventBus.register(ability, singer);

            expect(eventBus.emit(GameEvent.CARD_SINGS_SONG, {
                card: singer,
                sourceCard: singer,
                player: { id: 'p1' },
            })).toHaveLength(1);
            expect(eventBus.emit(GameEvent.CARD_SINGS_SONG, {
                card: { instanceId: 'other-singer', ownerId: 'p1' },
                player: { id: 'p1' },
            })).toHaveLength(0);
        });
    });

    describe('Unregistration', () => {
        it('should remove all abilities for a card when unregistered', () => {
            const ability: TriggeredAbility = {
                id: 'test-1',
                cardId: 'card-1',
                type: 'triggered',
                event: GameEvent.CARD_PLAYED,
                effects: [{ type: 'draw', amount: 1 }],
                rawText: 'When you play this character, draw a card'
            };

            const card = { id: 'card-1' };
            eventBus.register(ability, card);

            expect(eventBus.getListeners(GameEvent.CARD_PLAYED)).toHaveLength(1);

            eventBus.unregister(card);

            expect(eventBus.getListeners(GameEvent.CARD_PLAYED)).toHaveLength(0);
        });
    });
});
