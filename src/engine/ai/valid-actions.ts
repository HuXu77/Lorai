import { TurnManager } from '../actions';
import { PlayerState } from '../state';
import { CardInstance, GameAction, ActionType, CardType } from '../models';
import { abilityProblem, isActivated, usedThisTurn } from '../game-actions/use-ability';
import { moveProblem } from '../game-actions/move-action';
import { alternativeCost } from '../game-actions/alternative-cost';
import { shiftOptions } from '../turn-manager/card-play-helpers';

export function getValidActions(manager: TurnManager, playerId: string): GameAction[] {
    // CRITICAL: If game is already over, no actions are valid
    if (manager.game.state.winnerId) {
        return [];
    }

    if (manager.game.state.activeEffects.length > 0) {
        // manager.game.state.activeEffects.forEach(e => console.log(` - ${e.type} ${e.restrictionType}`));
    }

    const actions: GameAction[] = [];
    const player = manager.game.getPlayer(playerId);
    const opponentId = Object.keys(manager.game.state.players).find(id => id !== playerId);
    const opponent = opponentId ? manager.game.getPlayer(opponentId) : null;

    // 0. Concede, and Pass Turn unless a character must still quest or challenge (offered below)
    if (!manager.passProblem(playerId)) actions.push({ type: ActionType.PassTurn, playerId });
    actions.push({ type: ActionType.Concede, playerId });

    // 1. Ink Card
    if (!player.inkedThisTurn) {
        player.hand.forEach(card => {
            if (card.inkwell) {
                actions.push({ type: ActionType.InkCard, playerId, cardId: card.instanceId });
            }
        });
    }

    // 2. Play Card
    const readyInk = player.inkwell.filter(c => c.ready).length;

    // Check for Play Restrictions
    const cantPlaySongs = manager.game.state.activeEffects.some(e =>
        e.restrictionType === 'cant_play_songs' &&
        (e.target === 'all' || (e.target === 'opponent' && e.sourceCardId && manager.game.getPlayer(opponentId || '').play.some(c => c.instanceId === e.sourceCardId)))
    );

    const restrictedSongs = manager.game.state.activeEffects.some(e => {
        if (e.restrictionType !== 'cant_play_songs') return false;
        const sourceOwnerId = Object.keys(manager.game.state.players).find(pid =>
            manager.game.state.players[pid].play.some(c => c.instanceId === e.sourceCardId)
        );
        if (!sourceOwnerId) return false; // Source gone

        if (e.target === 'all') return true;
        if (e.target === 'self' && sourceOwnerId === playerId) return true;
        if (e.target === 'opponent' && sourceOwnerId !== playerId) return true;
        return false;
    });

    const restrictedActions = manager.game.state.activeEffects.some(e => {
        if (e.restrictionType !== 'cant_play_actions') return false;

        // Check explicit player targets
        if (e.targetPlayerIds && e.targetPlayerIds.includes(playerId)) return true;

        // Legacy target check
        const sourceOwnerId = e.sourcePlayerId;
        if (!sourceOwnerId) return false;

        if (e.target === 'all') return true;
        if (e.target === 'opponent' && sourceOwnerId !== playerId) return true;
        return false;
    });

    const isRestricted: typeof manager.abilitySystem.isRestricted = (action, subject, challenger) =>
        !!manager.abilitySystem?.isRestricted(action, subject, challenger);

    const playable = [...player.hand, ...player.discard.filter(card => manager.abilitySystem?.playFromDiscard(card))];
    playable.forEach(card => {
        if (isRestricted('play', card)) return;

        const cost = manager.abilitySystem ? manager.abilitySystem.getModifiedCost(card, player) : card.cost;
        if (cost <= readyInk || (manager.abilitySystem && alternativeCost(manager, player, card))) {
            if (restrictedSongs && card.subtypes.includes('Song')) {
                return; // Skip
            }
            if (restrictedActions && card.type === CardType.Action) {
                return; // Skip
            }
            actions.push({ type: ActionType.PlayCard, playerId, cardId: card.instanceId });
        }

        // 2b. Shift
        const shift = shiftOptions(manager, player, card);
        if (shift && (!shift.discard || shift.discard.payable.length >= shift.discard.amount)) {
            shift.targets.filter(target => shift.costOnto(target) <= readyInk).forEach(target => actions.push({
                type: ActionType.PlayCard, playerId, cardId: card.instanceId, shiftTargetId: target.instanceId,
            }));
        }
    });

    // 3. Quest
    player.play.forEach(card => {
        if (!manager.questProblem(card)) actions.push({ type: ActionType.Quest, playerId, cardId: card.instanceId });
    });

    // 4. Challenge
    player.play.forEach(attacker => opponent?.play.forEach(target => {
        if (!manager.canChallenge(attacker, target)) return;
        actions.push({
            type: ActionType.Challenge,
            playerId,
            cardId: attacker.instanceId,
            targetId: target.instanceId
        });
    }));

    // Move to a location
    player.play.filter(card => card.type === CardType.Character).forEach(character => player.play.forEach(location => {
        if (location.type !== CardType.Location || moveProblem(manager, player, character, location)) return;
        actions.push({ type: ActionType.Move, playerId, cardId: character.instanceId, destinationId: location.instanceId });
    }));

    // 5. Sing Song
    // Characters with cost >= 3 (or Singer N keyword) can exert to sing songs from hand
    const songCards = player.hand.filter(card => card.subtypes?.includes('Song') && !isRestricted('play', card));
    if (songCards.length > 0) {
        // Find eligible singers: ready, dry characters that can sing
        const eligibleSingers = player.play.filter(character => {
            if (!character.ready) return false;
            if (character.turnPlayed >= manager.game.state.turnCount) return false; // Not dry
            if (isRestricted('sing', character)) return false;
            return true;
        });

        songCards.forEach(song => {
            // Default song requirement is the song's cost
            // Songs say "(A character with cost X or more can ⟳ to sing this song for free.)"
            const songRequirement = song.cost || 0;

            // Single singer actions
            eligibleSingers.forEach(singer => {
                const singingValue = manager.getSingingValue(singer);
                if (singingValue >= songRequirement) {
                    actions.push({
                        type: ActionType.SingSong,
                        playerId,
                        cardId: song.instanceId, // The song being sung
                        singerId: singer.instanceId // The character singing
                    });
                }
            });

            // Check for Sing Together songs - allows multiple singers
            const singTogetherEffect = song.parsedEffects?.find((e: any) =>
                e.action === 'keyword_sing_together' ||
                e.keyword === 'sing_together' ||
                (e.type === 'static' && e.effects?.some((ef: any) => ef.type === 'sing_together'))
            ) as any;

            if (singTogetherEffect && eligibleSingers.length >= 2) {
                // Sing Together: sum of singer values must meet requirement
                const singTogetherReq = singTogetherEffect.amount || singTogetherEffect.value || 7;

                // For bots: Generate some reasonable two-singer combinations
                // For UI: A special action will trigger multi-select modal
                // Generate pairs of singers that can meet the requirement
                for (let i = 0; i < eligibleSingers.length; i++) {
                    for (let j = i + 1; j < eligibleSingers.length; j++) {
                        const singer1 = eligibleSingers[i];
                        const singer2 = eligibleSingers[j];
                        const combinedValue = manager.getSingingValue(singer1) + manager.getSingingValue(singer2);

                        if (combinedValue >= singTogetherReq) {
                            actions.push({
                                type: ActionType.SingSong,
                                playerId,
                                cardId: song.instanceId,
                                singerIds: [singer1.instanceId, singer2.instanceId] as any
                            });
                        }
                    }
                }
            }
        });
    }

    // 6. Use Ability
    // A player may repeat an ability while they can pay for it. A bot doesn't: it would spend its whole hand on one.
    // Some of an opponent's cards have abilities for this player to use (Hercules - Manipulated Hero).
    [...player.play, ...(opponent?.play ?? [])].forEach(card => card.parsedEffects?.forEach((ability, abilityIndex) => {
        if (isActivated(ability) && !usedThisTurn(manager, card, abilityIndex) && !abilityProblem(manager, player, card, abilityIndex)) {
            actions.push({ type: ActionType.UseAbility, playerId, cardId: card.instanceId, abilityIndex });
        }
    }));

    return actions;
}
