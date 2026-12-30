import { ConditionRule } from './types';

/** Conditions about the CURRENT game state: cards in play/hand/discard/inkwell, damage, lore. */
export const BOARD_RULES: ConditionRule[] = [
    {
        type: 'gate_have_location',
        parse: clause => /^you have a location in play$/i.test(clause) ? { type: 'gate_have_location' } : null,
        evaluate: (_condition, { player }) => player.play.some((c: any) => c.type === 'Location'),
    },
];
