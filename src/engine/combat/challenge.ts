/**
 * Challenge Handler
 * 
 * Handles character combat (challenges) including:
 * - Validation (ready, dry, Rush, Bodyguard, Evasive)
 * - Damage calculation (Challenger bonus, Resist)
 * - Combat resolution and banishment
 */

import { moveCardToZone, PlayerState } from '../state';
import { CardInstance, ZoneType } from '../models';
import { GameEvent } from '../abilities/events';
import { forbiddenActions, restrictsChallenger } from '../abilities/static-restrictions';
import type { TurnManager } from '../actions';
import { checkBanishment } from './banishment';

/**
 * Why `attacker` can't challenge `target` right now, or undefined if it can. The one check:
 * executeChallenge enforces it, and the UI and the bots ask it (TurnManager.canChallenge) for what
 * to offer.
 */
export function challengeProblem(turnManager: TurnManager, attacker: CardInstance, target: CardInstance): string | undefined {
    const problem = problemWithoutBodyguard(turnManager, attacker, target);
    if (problem || target.type !== 'Character' || hasKeyword(turnManager, target, 'bodyguard')) return problem;

    // "An opposing character who challenges one of your characters must choose one with Bodyguard if
    // able": it does not protect locations, nor count when this attacker can't challenge it either.
    const bodyguard = turnManager.game.getPlayer(target.ownerId).play.find(card => !card.ready && card.type === 'Character'
        && hasKeyword(turnManager, card, 'bodyguard') && !problemWithoutBodyguard(turnManager, attacker, card));
    return bodyguard && `Must challenge a Bodyguard character (e.g., ${bodyguard.name}).`;
}

function problemWithoutBodyguard(turnManager: TurnManager, attacker: CardInstance, target: CardInstance): string | undefined {
    const { abilitySystem, game } = turnManager;
    if (attacker.type !== 'Character') return `${attacker.name} is not a character.`;
    if (target.type !== 'Character' && target.type !== 'Location') return 'Only characters and locations can be challenged.';
    if (!attacker.ready) return `${attacker.name} is exerted and cannot challenge.`;
    if (attacker.turnPlayed === game.state.turnCount && !hasKeyword(turnManager, attacker, 'rush')) {
        return `${attacker.name} is drying and cannot challenge.`;
    }
    // Locations can be challenged whether they are ready or exerted
    if (target.ready && target.type === 'Character'
        && !attacker.parsedEffects?.some(e => e.action === 'can_challenge_ready_characters')
        && !abilitySystem.canChallengeReady(attacker, target)) return `${target.name} is ready and cannot be challenged.`;
    if (isChallengeForbidden(turnManager, attacker, target)) return `${attacker.name} can't challenge ${target.name}.`;
    // Alert: "can challenge as if they had Evasive"
    if (hasKeyword(turnManager, target, 'evasive') && !hasKeyword(turnManager, attacker, 'evasive') && !hasKeyword(turnManager, attacker, 'alert')) {
        return `${target.name} has Evasive and can only be challenged by characters with Evasive or Alert.`;
    }
    return undefined;
}

function hasKeyword(turnManager: TurnManager, card: CardInstance, wanted: 'rush' | 'evasive' | 'alert' | 'bodyguard'): boolean {
    if (turnManager.abilitySystem.getLostKeywords(card).includes(wanted)) return false;
    const keywords = turnManager.abilitySystem.getModifiedKeywords(card, turnManager.game.getPlayer(card.ownerId));
    return [...(card.keywords ?? []), ...keywords].some(k => k.toLowerCase() === wanted) // grants are written in either case
        // Written into an ability's effects, which getModifiedKeywords does not read
        || !!card.parsedEffects?.some((e: any) => e.type === 'static' && e.effects?.some((ef: any) => ef.type === wanted));
}

/** Does an effect ("can't challenge", "can't be challenged") forbid this challenge? */
function isChallengeForbidden(turnManager: TurnManager, attacker: CardInstance, target: CardInstance): boolean {
    const { abilitySystem, game } = turnManager;
    return abilitySystem.isRestricted('challenge', attacker)
        || abilitySystem.isRestricted('be_challenged', target, attacker)
        // Those with a duration ("… until the start of your next turn") are kept on the game, by card
        || (game.state.activeEffects as any[]).some(effect => {
            const forbids = forbiddenActions({ ...effect, duration: undefined });
            const covers = (card: CardInstance) => !!effect.targetCardIds?.includes(card.instanceId);
            return (forbids.includes('challenge') && covers(attacker))
                || (forbids.includes('be_challenged') && covers(target) && restrictsChallenger(effect, attacker));
        });
}

/**
 * Execute a challenge between two characters
 * 
 * @param turnManager - The TurnManager instance
 * @param player - The player initiating the challenge
 * @param attackerId - Instance ID of the attacking character
 * @param targetId - Instance ID of the target character
 * @param payload - Optional: Additional data
 * @returns True if challenge was successful
 */
export async function executeChallenge(
    turnManager: TurnManager,
    player: PlayerState,
    attackerId: string,
    targetId: string,
    payload?: any
): Promise<boolean> {
    const logger = turnManager.logger;
    const game = turnManager.game;
    const abilitySystem = turnManager.abilitySystem;

    const attacker = player.play.find(c => c.instanceId === attackerId);
    if (!attacker) {
        logger.debug('Attacker not found.');
        return false;
    }

    // Find opponent
    const opponentId = Object.keys(game.state.players).find(id => id !== player.id);
    if (!opponentId) return false;
    const opponent = game.getPlayer(opponentId);

    const target = opponent.play.find(c => c.instanceId === targetId);
    if (!target) {
        logger.debug('Target not found.');
        return false;
    }

    const problem = challengeProblem(turnManager, attacker, target);
    if (problem) {
        logger.debug(`[${player.name}] ${problem}`);
        return false;
    }

    logger.action(player.name, `Challenge`, {
        type: 'challenge_start',
        attacker,
        defender: target,
        attackerName: attacker.fullName || attacker.name,
        defenderName: target.fullName || target.name
    });

    // Exert Attacker
    attacker.ready = false;

    // Emit CARD_EXERTED event (await to ensure triggers process)
    await abilitySystem.emitEvent(GameEvent.CARD_EXERTED, {
        event: GameEvent.CARD_EXERTED,
        card: attacker,
        sourceCard: attacker,
        player: player,
        reason: 'challenge',
        timestamp: Date.now()
    });

    // Emit CARD_CHALLENGED event
    logger.info(`📢 [Event] Emitting CARD_CHALLENGED for ${target.name} (challenged by ${attacker.name})`);
    await abilitySystem.emitEvent(GameEvent.CARD_CHALLENGED, {
        card: target,
        player: opponent,
        challenger: attacker,
        challengingPlayer: player
    });

    // Calculate damage
    let attackerDmg = attacker.strength || 0;
    const targetDmg = target.strength || 0;

    // Apply Challenger Bonus
    const challengerEffect = attacker.parsedEffects?.find((e: any) =>
        e.action === 'keyword_challenger' ||
        e.keyword === 'challenger' ||
        (e.type === 'static' && e.keyword === 'challenger')
    );
    if (challengerEffect) {
        const bonus = (challengerEffect as any).amount || (challengerEffect as any).value || 0;
        attackerDmg += bonus;
    }
    attackerDmg += abilitySystem.getGrantedChallenger(attacker);

    // Check for granted Challenger effects
    const activeChallengerEffects = game.state.activeEffects.filter(e =>
        e.type === 'modification' &&
        e.targetCardIds?.includes(attacker.instanceId) &&
        e.modification?.challenger
    );
    activeChallengerEffects.forEach(e => {
        attackerDmg += (e.modification?.challenger || 0);
    });

    // Calculate Resist
    const targetResist = target.meta?.resist || 0;
    const attackerResist = attacker.meta?.resist || 0;
    const damageToTarget = Math.max(0, attackerDmg - targetResist);
    const damageToAttacker = Math.max(0, targetDmg - attackerResist);

    logger.action(player.name,
        `Combat: ${attacker.name} ⚔️ ${target.name}`,
        {
            type: 'challenge_result',
            attacker,
            defender: target,
            damageToAttacker,
            damageToTarget,
            attackerDmg,
            targetDmg,
            attackerResist,
            targetResist
        }
    );

    // Apply Damage
    const dealtToAttacker = turnManager.applyDamage(player, attacker, targetDmg, target.instanceId);
    const dealtToTarget = turnManager.applyDamage(opponent, target, attackerDmg, attacker.instanceId);

    // Emit CARD_DEALS_DAMAGE events (for triggers like Mulan), with what was left after Resist
    if (dealtToTarget > 0) {
        // Attacker deals damage to target
        await abilitySystem.emitEvent(GameEvent.CARD_DEALS_DAMAGE, {
            card: attacker,
            target: target,
            amount: dealtToTarget,
            source: 'challenge',
            player: player
        });
    }

    if (dealtToAttacker > 0) {
        // Defender deals damage to attacker
        await abilitySystem.emitEvent(GameEvent.CARD_DEALS_DAMAGE, {
            card: target,
            target: attacker,
            amount: dealtToAttacker,
            source: 'challenge',
            player: opponent
        });
    }

    turnManager.recalculateEffects();

    // Emit CARD_CHALLENGES event
    await abilitySystem.emitEvent(GameEvent.CARD_CHALLENGES, {
        card: attacker,
        target: target,
        player: player
    });

    // Resolve queued triggered abilities (The Bag)
    await abilitySystem.resolveQueuedAbilities((player: any, abilities: any[]) => {
        const randomIndex = Math.floor(Math.random() * abilities.length);
        return Promise.resolve(abilities[randomIndex]);
    });

    // Handle Vanish
    const hasVanish = attacker.keywords?.includes('Vanish') ||
        attacker.parsedEffects?.some((e: any) =>
            e.keyword === 'vanish' ||
            e.type === 'vanish' ||
            e.action === 'keyword_vanish'
        );

    if (hasVanish) {
        const stillInPlay = player.play.some(c => c.instanceId === attacker.instanceId);
        if (stillInPlay) {
            attacker.ready = true;
            attacker.damage = 0;
            moveCardToZone(player, attacker, ZoneType.Hand);
            logger.effect(attacker.name, `Vanish: Returned to hand after challenging`);
        }
    }

    // Check Banishment
    await checkBanishment(turnManager, player, attacker, target, true);
    await checkBanishment(turnManager, opponent, target, attacker, true);

    return true;
}
