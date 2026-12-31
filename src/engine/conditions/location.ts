import { ConditionRule } from './types';
import { parseCardPhrase, phraseHolds } from './board';

/** Conditions about who is at which location, and about who moved or quested there. */
export const LOCATION_RULES: ConditionRule[] = [
    {
        // On a location: "you have a character named Mama Odie here". Only their own player can move
        // characters to a location, so the controller's cards are all there is to look at.
        type: 'gate_cards_here',
        parse: clause => {
            const m = clause.match(/^you have (.+) here$/i);
            const phrase = m && parseCardPhrase(m[1], 'play');
            return phrase && { type: 'gate_cards_here', ...phrase };
        },
        evaluate: (condition, ctx) => Boolean(ctx.card) && phraseHolds(
            ctx.player.play.filter((c: any) => c.locationId === ctx.card.instanceId), condition, ctx),
    },
    {
        // The card the trigger is about: "the moved character is a Knight", "they're a Hero character"
        type: 'gate_event_card',
        parse: clause => {
            const m = clause.match(/^(?:the moved character is|they['’]re) (an? [A-Z]\w+)(?: character)?$/);
            const phrase = m && parseCardPhrase(`${m[1]} character`, 'play');
            return phrase && { type: 'gate_event_card', ...phrase };
        },
        evaluate: (condition, ctx) => Boolean(ctx.eventContext?.card) && phraseHolds([ctx.eventContext.card], condition, ctx),
    },
    {
        type: 'gate_self_at_location',
        parse: clause => /^this character is at a location$/i.test(clause) ? { type: 'gate_self_at_location' } : null,
        evaluate: (_condition, { card }) => Boolean(card?.locationId),
    },
];
