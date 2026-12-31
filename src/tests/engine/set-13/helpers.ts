import type { CardInstance } from '../../../engine/models';
import { ZoneType } from '../../../engine/models';
import type { Game } from '../conditions/turn-history-game';

export const { Hand, Deck, Discard, Inkwell, Play } = ZoneType;

/** Characters without abilities, unless noted. */
export const FLOODBORN = 'Li Shang - Valiant Leader'; // cost 7, 9 ¤, 5 ⛉, 2 ◊, Shift
export const HUNNY = 'Piglet - Hunny Mage Apprentice'; // cost 1, 2 ¤, 2 ⛉, 1 ◊
export const WEAK = 'Meeko - Lucky Raccoon'; // cost 1, 1 ¤, 3 ⛉, 1 ◊
export const PLAIN = 'Mickey Mouse - Inquisitive Explorer'; // cost 4, 3 ¤, 5 ⛉, 2 ◊
export const BIG = 'Cetus - Mighty Serpent'; // cost 6, 6 ¤, 7 ⛉, 2 ◊
export const EVASIVE = 'Dash Parr - Dodgeball Dynamo';
export const ITEM = 'Dinglehopper'; // cost 1
export const PLACE = 'Never Land - Mermaid Lagoon'; // cost 1, 4 ⛉, 1 ◊
export const SONG = 'You Can Fly!'; // cost 2

const ids = (options: any[] = []) => options.filter(o => o.valid !== false).map(o => o.id as string);
export const offered = (choice: any) => ids(choice?.options);

/** Say yes, and choose each of these cards once, in this order, whenever it is offered. */
export const pick = (g: Game, ...cards: CardInstance[]) => {
    const left = cards.map(card => card.instanceId);
    g.answer = choice => {
        const now = left.filter(id => offered(choice).includes(id)).slice(0, choice.max ?? 1);
        now.forEach(id => left.splice(left.indexOf(id), 1));
        return now.length ? now : offered(choice).includes('yes') ? ['yes'] : choice.options?.length ? [] : undefined;
    };
};
/** Say no, or choose nothing, wherever the question allows that. */
export const decline = (g: Game) => {
    g.answer = choice => offered(choice).includes('no') ? ['no'] : choice.min === 0 || choice.optional ? [] : undefined;
};

export const zones = (...cards: CardInstance[]) => cards.map(card => card.zone);
export const stat = (g: Game, card: CardInstance, name: 'strength' | 'willpower' | 'lore'): number => {
    g.h.turnManager.recalculateEffects();
    return g.h.turnManager.abilitySystem.getModifiedStat(card, name);
};
export const keywords = (g: Game, card: CardInstance): string[] => {
    g.h.turnManager.recalculateEffects();
    return g.h.turnManager.abilitySystem.getModifiedKeywords(card, g.h.getPlayer(card.ownerId)).map(k => k.toLowerCase());
};
export const resist = (g: Game, card: CardInstance): number => {
    g.h.turnManager.recalculateEffects();
    return g.h.turnManager.abilitySystem.getModifiedResist(card);
};
/** The way the UI asks whether a character may challenge another. */
export const canChallenge = async (g: Game, attacker: CardInstance, target: CardInstance) =>
    g.challenge(attacker, target).then(() => true, () => false);

/** Put these on the deck; the first one is on top. */
export const deckTop = (g: Game, player: any, ...names: string[]): CardInstance[] => {
    const cards = names.map(name => g.add(player, name, Deck));
    player.deck.splice(player.deck.length - cards.length, cards.length, ...[...cards].reverse());
    return cards;
};
export const top = (player: any): CardInstance => player.deck[player.deck.length - 1];
