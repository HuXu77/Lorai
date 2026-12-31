import type { ChoiceOption, ChoiceRequest } from '../engine/models';

/**
 * A bot's answer to "How do you want to pay 3 ⬡?"; undefined if the question is another one. What it can
 * still pay this turn is the same whichever it takes, but ink readies every turn and an ink drop is gone,
 * so it uses as few as it can. One more is worth it for "if you removed an ink drop to play this".
 */
export function chooseHowToPay({ options, source }: Pick<ChoiceRequest, 'options' | 'source'>): ChoiceOption | undefined {
    if (!options.every(option => /^drops_\d+$/.test(option.id))) return undefined;
    const isRewarded = /removed\s+an\s+ink\s+drop\s+to\s+play/i.test((source?.card as any)?.fullText ?? '');
    return (isRewarded && options.find(option => option.id !== 'drops_0')) || options[0]; // fewest first
}
