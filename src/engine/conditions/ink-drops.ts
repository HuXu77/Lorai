import { GameEvent } from '../abilities/events';
import { inkDrops } from '../effects/ink-drops';
import { dropsRemovedToPlay, turnEntries } from './turn-log';
import type { ConditionRule } from './types';

const rule = (type: string, pattern: RegExp, evaluate: ConditionRule['evaluate']): ConditionRule =>
    ({ type, parse: clause => pattern.test(clause) ? { type } : null, evaluate });

export const INK_DROP_RULES: ConditionRule[] = [
    rule('gate_have_ink_drop', /^you have an ink drop$/i, (_, { player }) => inkDrops(player) > 0),
    rule('gate_got_ink_drop', /^you got an ink drop this turn$/i, (_, { turnManager, player, eventContext }) =>
        turnEntries(turnManager, GameEvent.INK_DROPS_GOT, eventContext).some(e => e.playerId === player.id)),
    // Those that a Shift takes count too (Baymax - Amped Up): it is a way to play the card
    rule('gate_removed_ink_drop_to_play', /^you removed an ink drop to play (?:him|her|it|them|this (?:character|action|item|location|card))$/i,
        (_, { turnManager, card, eventContext }) => dropsRemovedToPlay(turnManager, card, eventContext) > 0),
];
