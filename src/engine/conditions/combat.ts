import { ConditionRule, GateContext } from './types';
import { parseCardPhrase, phraseHolds } from './board';

/**
 * Conditions about the challenge being resolved right now (`state.challenge`, set by
 * combat/challenge.ts from the moment the attacker exerts until any banishing is done).
 */
const challengeOf = (ctx: GateContext) => ctx.turnManager?.game?.state?.challenge;

export const COMBAT_RULES: ConditionRule[] = [
    {
        // "being challenged", "he's being challenged": this card. "they're being challenged": each
        // card the ability applies to, on its own.
        type: 'gate_being_challenged',
        parse: clause => {
            const m = clause.match(/^(?:(?:this character is |s?he['’]s )?|(they['’]re ))being challenged$/i);
            return m && { type: 'gate_being_challenged', who: m[1] ? 'subject' : 'self' };
        },
        evaluate: ({ who }, ctx) => {
            const id = (who === 'self' ? ctx.card : ctx.subject)?.instanceId;
            return !!id && challengeOf(ctx)?.targetId === id;
        },
    },
    {
        // "challenging a damaged character", "challenging a location"
        type: 'gate_challenging',
        parse: clause => {
            const m = clause.match(/^challenging (an? .+)$/i);
            const phrase = m && parseCardPhrase(m[1], 'play');
            return phrase && { type: 'gate_challenging', ...phrase };
        },
        evaluate: (condition, ctx) => {
            const challenge = challengeOf(ctx);
            if (!challenge || challenge.attackerId !== ctx.card?.instanceId) return false;
            const inPlay = (Object.values(ctx.turnManager.game.state.players) as any[]).flatMap(p => p.play);
            return phraseHolds(inPlay.filter(c => c.instanceId === challenge.targetId), condition, ctx);
        },
    },
];
