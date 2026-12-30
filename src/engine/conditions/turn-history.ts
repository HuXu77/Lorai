import { ConditionRule } from './types';
import { turnEntries } from './turn-log';
import { GameEvent } from '../abilities/events';

/** Conditions about what has already happened THIS TURN, answered from the turn log. */
export const TURN_HISTORY_RULES: ConditionRule[] = [
    {
        type: 'gate_played_another_character',
        parse: clause => /^you(?:'ve)? played another character this turn$/i.test(clause)
            ? { type: 'gate_played_another_character' } : null,
        evaluate: (_condition, { turnManager, player, card }) =>
            turnEntries(turnManager, GameEvent.CARD_PLAYED).some(e =>
                e.playerId === player.id && e.card?.type === 'Character' && e.card.instanceId !== card?.instanceId),
    },
];
