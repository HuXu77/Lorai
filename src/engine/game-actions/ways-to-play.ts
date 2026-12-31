import type { TurnManager } from '../actions';
import type { PlayerState } from '../state';
import { CardInstance, ChoiceRequest, ChoiceType } from '../models';
import { canPayShift, eligibleSingers, isSingTogether, shiftOptions, singingRequirement } from '../turn-manager/card-play-helpers';
import { alternativeCost } from './alternative-cost';
import { payableInk, payableNow } from './pay-ink';
import { describeInkDrops } from '../effects/ink-drops';
import type { PlayOptions } from './play-card-action';

interface WayToPlay {
    id: string;
    display: string;
    shiftTargetId?: string;
    singerIds?: string[];
    /** Sing Together: the player still has to say who sings. */
    singers?: CardInstance[];
}

/** Tells two characters with the same name apart. */
const state = (card: CardInstance) => (card.ready ? '' : ' (exerted)') + (card.damage ? ` (${card.damage} damage)` : '');

/**
 * How a player can play a card that an effect lets them play: for its cost, by shifting it or by
 * singing it. "For free" is one way and excludes the others (rule 6.1.7), unless the effect says "shift".
 */
export function waysToPlay(turnManager: TurnManager, player: PlayerState, card: CardInstance, { free, shift }: PlayOptions): WayToPlay[] {
    const ink = payableInk(player);
    const ways: WayToPlay[] = [];
    if (shift !== 'must') {
        const cost = free ? 0 : turnManager.abilitySystem.getModifiedCost(card, player);
        if (cost <= ink || alternativeCost(turnManager, player, card)) {
            ways.push({ id: 'play', display: free ? 'Play it for free' : `Play it for ${cost} ⬡` });
        }
    }
    const shifting = (!free || shift) && shiftOptions(turnManager, player, card);
    if (shifting) {
        const { costOnto, discard, drops, targets } = shifting;
        for (const target of targets) {
            if (!free && !canPayShift(shifting, payableNow(player), target)) continue;
            const price = free ? 'for free' : discard ? `by discarding ${discard.amount}`
                : drops ? `by removing ${describeInkDrops(drops)}` : `for ${costOnto(target)} ⬡`;
            ways.push({ id: target.instanceId, display: `Shift it onto ${target.fullName || target.name}${state(target)} ${price}`, shiftTargetId: target.instanceId });
        }
    }
    if (!free && card.subtypes?.includes('Song')) {
        const singers = eligibleSingers(turnManager, player);
        const needed = singingRequirement(card);
        if (isSingTogether(card)) {
            if (singers.reduce((sum, c) => sum + turnManager.getSingingValue(c), 0) >= needed) {
                ways.push({ id: 'sing', display: 'Sing it together', singers });
            }
        } else {
            singers.filter(c => turnManager.getSingingValue(c) >= needed).forEach(c => ways.push({
                id: c.instanceId, display: `Sing it with ${c.fullName || c.name}`, singerIds: [c.instanceId],
            }));
        }
    }
    return ways;
}

/** Asks only if there is more than one way. Undefined if there is none. */
export async function chooseWayToPlay(turnManager: TurnManager, player: PlayerState, card: CardInstance, options: PlayOptions): Promise<WayToPlay | undefined> {
    const ask = async (type: ChoiceType, prompt: string, choices: ChoiceRequest['options'], max: number) =>
        (await turnManager.requestChoice({
            id: `way_to_play_${card.instanceId}_${Date.now()}`, type, playerId: player.id, prompt, options: choices,
            min: 1, max, source: { card, player, abilityName: card.name }, timestamp: Date.now(),
        } as ChoiceRequest))?.selectedIds ?? [];

    const ways = waysToPlay(turnManager, player, card, options);
    const [id] = ways.length > 1 ? await ask(ChoiceType.MODAL_CHOICE, `How do you want to play ${card.fullName || card.name}?`,
        ways.map(way => ({ id: way.id, display: way.display, valid: true })), 1) : [];
    const way = ways.find(w => w.id === id) ?? ways[0];
    if (!way?.singers) return way;

    const chosen = await ask(ChoiceType.TARGET_CHARACTER, `Choose the characters that sing ${card.name} together (${singingRequirement(card)} or more)`,
        way.singers.map(c => ({ id: c.instanceId, display: `${c.fullName || c.name} (${turnManager.getSingingValue(c)})`, card: c, valid: true })), way.singers.length);
    // Those chosen first, and as many more as it takes
    const singers = [...way.singers].sort((a, b) => Number(chosen.includes(b.instanceId)) - Number(chosen.includes(a.instanceId)));
    let total = 0;
    const singerIds = singers.filter(c => {
        if (total >= singingRequirement(card) && !chosen.includes(c.instanceId)) return false;
        total += turnManager.getSingingValue(c);
        return true;
    }).map(c => c.instanceId);
    return { ...way, singerIds };
}
