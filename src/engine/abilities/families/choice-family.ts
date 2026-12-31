import { BaseFamilyHandler } from './base-family-handler';
import { moveCardToZone } from '../../state';
import { dealDamage, returnCardToHand } from '../../combat';
import { matchesCardFilter } from '../filters';
import type { GameContext } from '../executor';
import type { EffectAST, TargetAST } from '../effect-ast';
import type { ChoiceOption } from '../../models';
import type { ChoiceRequest } from '../../models';
import { ChoiceType, ZoneType } from '../../models';
import { GameEvent } from '../events';
import { recordOutcome } from '../../conditions/outcome';

export class ChoiceFamilyHandler extends BaseFamilyHandler {

    constructor(executor: any) {
        super(executor);
    }


    async execute(effect: any, context: GameContext): Promise<void> {
        switch (effect.type) {
            case 'choose_and_discard':
                await this.executeChooseAndDiscard(effect, context);
                break;
            case 'choose_card_from_discard':
                await this.executeChooseCardFromDiscard(effect, context);
                break;
            case 'choose_to_play_for_free':
                await this.executeChooseToPlayForFree(effect, context);
                break;
            case 'opponent_choose_and_discard':
                await this.executeOpponentChooseAndDiscard(effect, context);
                break;
            case 'look_and_choose':
                await this.executeLookAndChoose(effect, context);
                break;
            case 'reveal_and_choose':
                await this.executeRevealAndChoose(effect, context);
                break;
            case 'choose_target_effect':
                await this.executeChooseTargetEffect(effect, context);
                break;
            case 'distribute_damage_choice':
                await this.executeDistributeDamageChoice(effect, context);
                break;
            case 'choose_keyword_to_grant':
                await this.executeChooseKeywordToGrant(effect, context);
                break;
            case 'optional_trigger':
                await this.executeOptionalTrigger(effect, context);
                break;
            case 'choose_zone_target':
                await this.executeChooseZoneTarget(effect, context);
                break;
            case 'opponent_discard_choice':
                await this.executeOpponentDiscardChoice(effect, context);
                break;
            case 'opponent_reveal_and_discard':
                await this.executeOpponentRevealAndDiscard(effect, context);
                break;
            case 'choose_one':
                await this.executeChooseOne(effect, context);
                break;
            case 'discard_chosen':
                await this.executeDiscardChosen(effect, context);
                break;
            case 'discard':
                await this.executeDiscard(effect, context);
                break;
        }
    }

    // §5/B1 (2026-08-17): migrated verbatim from executor.ts. Target players discard N cards.
    // (Placeholder selection: pops the last card — matches the pre-migration behavior; a
    // "choose card to discard" prompt is a separate TODO carried over from the executor.)
    private async executeDiscard(effect: any, context: GameContext): Promise<void> {
        if (!this.turnManager) return;
        const amount = effect.amount;
        const targets = await this.executor.resolvePlayerTargets(effect.target, context);

        targets.forEach((player: any) => {
            for (let i = 0; i < amount && player.hand.length > 0; i++) {
                const card = player.hand.pop();
                if (card) {
                    moveCardToZone(player, card, ZoneType.Discard);
                    this.turnManager.trackZoneChange(card, 'hand', 'discard');
                }
            }
            const source = context.abilityName ? ` (Source: ${context.abilityName})` : '';
            this.turnManager.logger.info(`[Choice] ${player.name} discarded ${amount} card(s)${source}`);
            this.turnManager.logger.effect(player.name, `Discarded ${amount} card(s)`, context.card?.name,
                { amount, handRemaining: player.hand.length });
        });
    }

    // Migrated verbatim from executor.ts (§5). Choose a card (self/opponent) from a hand and discard it.
    private async executeDiscardChosen(effect: { type: 'discard_chosen', target: TargetAST, filter: any, chooser: 'self' | 'opponent' }, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const chooser = effect.chooser;
        const filter = effect.filter;

        const choiceId = context.payload?.discardChoiceId;

        // Use for-of loop to allow await
        for (const targetPlayer of targets) {
            let eligibleCards = targetPlayer.hand;

            // Apply filter
            if (filter) {
                eligibleCards = eligibleCards.filter((c: any) => this.executor.checkFilter(c, filter, context));
            }

            if (eligibleCards.length === 0) {
                if (this.turnManager) {
                    this.turnManager.logger.info(`[EffectExecutor] ${targetPlayer.name} has no valid cards to discard.`);
                }
                continue;
            }

            let cardToDiscard: any;
            const chooserPlayer = (chooser === 'opponent') ? targetPlayer : context.player;

            if (choiceId) {
                cardToDiscard = eligibleCards.find((c: any) => c.instanceId === choiceId);
            }

            // If no choice provided (interactive mode), request it
            if (!cardToDiscard) {
                // Construct choice request
                const choice: import('../../models').ChoiceRequest = {
                    id: `discard_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                    playerId: chooserPlayer.id,
                    type: 'general_select' as any, // using general_select for hand selection
                    min: 1,
                    max: 1,
                    options: eligibleCards.map((c: any) => ({
                        id: c.instanceId,
                        value: c.instanceId,
                        label: c.name,
                        valid: true
                    })),
                    prompt: (() => {
                        let base = chooser === 'opponent'
                            ? `Choose a card to discard from your hand`
                            : `Choose a card from ${targetPlayer.name}'s hand to discard`;

                        let contextStr = '';
                        if (context.abilityName) contextStr += context.abilityName;
                        if (context.abilityText) {
                            if (contextStr) contextStr += ': ';
                            contextStr += context.abilityText.replace(/\n/g, ' ');
                        }

                        if (contextStr) {
                            if (context.abilityText) {
                                return `${contextStr}\n\n${base}`;
                            } else {
                                return `${contextStr}: ${base}`;
                            }
                        }
                        return base;
                    })(),
                    source: {
                        card: context.card,
                        player: context.player,
                        abilityName: context.abilityName,
                        abilityText: context.abilityText
                    },
                    timestamp: Date.now()
                };

                // Request choice (waits for UI/Bot response)
                const response = await this.executor.requestChoice(choice);

                if (response.selectedIds && response.selectedIds.length > 0) {
                    cardToDiscard = eligibleCards.find((c: any) => c.instanceId === response.selectedIds[0]);
                }
            }

            // Fallback if still no choice (e.g. timed out or error)
            if (!cardToDiscard) {
                if (chooser === 'opponent') {
                    // Opponent chooses (Bot logic: discard least valuable)
                    // Sort by cost ascending
                    eligibleCards.sort((a: any, b: any) => a.cost - b.cost);
                    cardToDiscard = eligibleCards[0];
                } else {
                    // Player chooses (Bot logic: discard most valuable from opponent)
                    // Sort by cost descending
                    eligibleCards.sort((a: any, b: any) => b.cost - a.cost);
                    cardToDiscard = eligibleCards[0];
                }
            }

            if (cardToDiscard) {
                // Execute discard
                moveCardToZone(targetPlayer, cardToDiscard, ZoneType.Discard);

                // Log and emit event
                if (this.turnManager) {
                    const chooserName = chooserPlayer.name;
                    this.turnManager.logger.action(targetPlayer.name, `Discarded ${cardToDiscard.name} (chosen by ${chooserName})`);
                    this.turnManager.eventBus.emit(GameEvent.CARD_DISCARDED, {
                        card: cardToDiscard,
                        player: targetPlayer,
                        source: context.card,
                        sourcePlayer: context.player,
                        chooser: chooserPlayer
                    });
                    this.turnManager.trackZoneChange(cardToDiscard, 'hand', 'discard');
                }
            }
        }
    }

    private async executeChooseAndDiscard(effect: any, context: GameContext): Promise<void> {
        const player = context.player;
        const amount = effect.amount || 1;
        const discarded: any[] = [];
        recordOutcome(context, 'discarded', discarded);

        if (this.turnManager) {
            this.turnManager.logger.debug(`[executeChooseAndDiscard] Called for ${player.name}, amount: ${amount}, hand size: ${player.hand.length}`);
        }

        if (player.hand.length === 0) {
            if (this.turnManager) {
                this.turnManager.logger.info(`${player.name} has no cards to discard`);
            }
            return;
        }

        if (amount === 'any') {
            await this.discardAnyNumber(context, discarded);
            return;
        }

        const toDiscard = Math.min(amount, player.hand.length);

        for (let i = 0; i < toDiscard; i++) {
            if (player.hand.length === 0) break;

            const options = player.hand.map((card: any) => ({
                id: card.instanceId,
                display: `${card.name} (${card.cost}💧)`,
                label: card.name,
                card: card,
                valid: true
            }));

            const choices = await this.turnManager.requestChoice({
                id: `discard_${Date.now()}_${i}`,
                type: 'discard_from_hand' as any,
                playerId: player.id,
                prompt: `Choose a card to discard (${i + 1}/${toDiscard})`,
                options: options,
                min: 1,
                max: 1,
                source: {
                    card: context.card,
                    player: context.player,
                    abilityName: context.abilityName,
                    abilityText: context.abilityText
                }
            });

            const selectedId = choices.selectedIds[0];
            const cardToDiscard = player.hand.find((c: any) => c.instanceId === selectedId);

            if (cardToDiscard) await this.discardFromHand(cardToDiscard, context, discarded);
        }
    }

    /** Discard one card the player chose, adding it to the outcome "if you discarded …" asks about. */
    private async discardFromHand(card: any, context: GameContext, discarded: any[]): Promise<void> {
        const player = context.player;
        moveCardToZone(player, card, ZoneType.Discard);
        discarded.push(card);
        recordOutcome(context, 'discarded', discarded);

        if (this.turnManager) {
            this.turnManager.trackZoneChange(card, 'hand', 'discard');
            this.turnManager.logger.effect(player.name, 'discarded', card.name, {
                ability: context.abilityName
            });

            if (this.turnManager.abilitySystem) {
                await this.turnManager.abilitySystem.emitEvent(GameEvent.CARD_DISCARDED, {
                    card,
                    player: player,
                    source: context.card
                });
            }
        }
    }

    /** "Choose and discard any number of cards": one choice, which may be none. */
    private async discardAnyNumber(context: GameContext, discarded: any[]): Promise<void> {
        const hand = [...context.player.hand];
        const chosen = await this.executor.requestTargetChoice({
            type: 'hand',
            prompt: 'Choose any number of cards to discard',
            options: hand.map((card: any) => ({
                id: card.instanceId, display: card.fullName || card.name, card, valid: true,
            })),
            min: 0,
            max: hand.length,
        }, context);
        for (const option of chosen) await this.discardFromHand(option.card, context, discarded);
    }

    private async executeChooseCardFromDiscard(effect: { type: 'choose_card_from_discard', filter?: any }, context: GameContext): Promise<void> {
        const player = context.player;

        if (player.discard.length === 0) {
            if (this.turnManager) {
                this.turnManager.logger.info(`${player.name} has no cards in discard`);
            }
            return;
        }

        const eligibleCards = player.discard.filter((card: any) => matchesCardFilter(card, effect.filter));

        if (eligibleCards.length > 0) {
            const options = eligibleCards.map((card: any) => ({
                id: card.instanceId,
                display: `${card.name}`,
                card: card,
                valid: true
            }));

            // Use request choice instead of random
            const choice = await this.turnManager.requestChoice({
                id: `choose_discard_${Date.now()}`,
                type: 'general_select' as any, // Should be choose_from_discard?
                playerId: player.id,
                prompt: 'Choose a card from your discard',
                options: options,
                min: 1,
                max: 1,
                source: { card: context.card, abilityName: context.abilityName, abilityText: context.abilityText, player: context.player }
            });

            const selectedId = choice.selectedIds[0];
            const chosen = eligibleCards.find((c: any) => c.instanceId === selectedId);

            if (chosen) {
                await returnCardToHand(this.turnManager, player, chosen);

                if (this.turnManager) {
                    this.turnManager.logger.effect(player.name, 'chose from discard', chosen.name, {
                        ability: context.abilityName
                    });
                    this.turnManager.trackZoneChange(chosen, 'discard', 'hand');
                }
            }
        }
    }

    private async executeChooseToPlayForFree(effect: { type: 'choose_to_play_for_free', filter?: any }, context: GameContext): Promise<void> {
        const player = context.player;

        const eligibleCards = player.hand.filter((card: any) => {
            if (!matchesCardFilter(card, effect.filter)) return false;
            if (effect.filter && effect.filter.cost && card.cost > effect.filter.cost) return false;
            return true;
        });

        if (eligibleCards.length > 0) {
            const options = eligibleCards.map((card: any) => ({
                id: card.instanceId,
                display: `${card.name} (${card.cost})`,
                card: card,
                valid: true
            }));

            const choice = await this.turnManager.requestChoice({
                id: `play_free_${Date.now()}`,
                type: 'general_select' as any,
                playerId: player.id,
                prompt: 'Choose a card to play for free',
                options: options,
                min: 1,
                max: 1, // Or 0 if optional? Usually mandatory if "Choose a card..."
                source: { card: context.card, abilityName: context.abilityName, abilityText: context.abilityText, player: context.player }
            });

            const selectedId = choice.selectedIds[0];
            const chosen = eligibleCards.find((c: any) => c.instanceId === selectedId);

            if (chosen) {
                if (this.turnManager) {
                    this.turnManager.logger.effect(player.name, 'may play for free', chosen.name, {
                        ability: context.abilityName
                    });
                    chosen.freePlayToken = true;
                    // Trigger play logic? Or just mark it? 
                    // Executor implementation only marked it.
                }
            }
        }
    }

    private async executeOpponentChooseAndDiscard(effect: { type: 'opponent_choose_and_discard', amount: number }, context: GameContext): Promise<void> {
        const opponent = Object.values(this.turnManager?.game?.state?.players || {}).find(
            (p: any) => p.id !== context.player.id
        ) as any;

        if (!opponent || opponent.hand.length === 0) return;

        const toDiscard = Math.min(effect.amount, opponent.hand.length);

        // TODO: Implement actual choice request to opponent. For now keeping simulation (random) or implementing choice?
        // Since we are consolidating, let's keep random/simulation as placeholder unless we want to fix opponent choice.
        // The original implementation was random.

        for (let i = 0; i < toDiscard; i++) {
            const randomIndex = Math.floor(Math.random() * opponent.hand.length);
            const card = opponent.hand[randomIndex];

            moveCardToZone(opponent, card, ZoneType.Discard);

            if (this.turnManager) {
                this.turnManager.logger.info(`${opponent.name} discards ${card.name}`);
                this.turnManager.trackZoneChange(card, 'hand', 'discard');
                this.turnManager.eventBus.emit(GameEvent.CARD_DISCARDED, {
                    card: card,
                    player: opponent,
                    source: context.card
                });
            }
        }
    }

    private async executeLookAndChoose(effect: { type: 'look_and_choose', amount: number, chooseAmount: number }, context: GameContext): Promise<void> {
        const player = context.player;
        const lookAmount = Math.min(effect.amount, player.deck.length);

        if (lookAmount > 0) {
            const topCards = player.deck.slice(-lookAmount);

            // Should be a choice UI for player. 
            // Original strict implementation was random.
            // Keeping random for now to match behavior, but TODO: Implement UI
            const chosen = topCards.slice(0, Math.min(effect.chooseAmount, topCards.length));

            chosen.forEach((card: any) => {
                moveCardToZone(player, card, ZoneType.Hand);

                if (this.turnManager) {
                    this.turnManager.logger.info(`${player.name} chose ${card.name}`);
                    this.turnManager.trackZoneChange(card, 'deck', 'hand');
                }
            });
        }
    }

    private async executeRevealAndChoose(effect: { type: 'reveal_and_choose', amount: number }, context: GameContext): Promise<void> {
        const player = context.player;
        const revealAmount = Math.min(effect.amount, player.deck.length);

        if (revealAmount > 0) {
            const revealed = player.deck.slice(-revealAmount);

            if (this.turnManager) {
                this.turnManager.logger.info(`${player.name} reveals: ${revealed.map((c: any) => c.name).join(', ')}`);
            }

            // Random choice (legacy)
            const chosen = revealed[Math.floor(Math.random() * revealed.length)];

            moveCardToZone(player, chosen, ZoneType.Hand);

            if (this.turnManager) {
                this.turnManager.logger.info(`${player.name} chose ${chosen.name}`);
                this.turnManager.trackZoneChange(chosen, 'deck', 'hand');
            }
        }
    }

    private async executeChooseTargetEffect(effect: { type: 'choose_target_effect', effects: EffectAST[] }, context: GameContext): Promise<void> {
        if (effect.effects.length > 0) {
            // Should request choice of effect types/descriptions.
            // Legacy was random.
            const chosen = effect.effects[Math.floor(Math.random() * effect.effects.length)];
            await this.executor.execute(chosen, context);
        }
    }

    private async executeDistributeDamageChoice(effect: { type: 'distribute_damage_choice', totalDamage: number, targets: TargetAST }, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.targets, context);

        if (targets.length === 0) return;

        if (targets.length === 1) {
            if (this.turnManager) {
                await dealDamage(this.turnManager, targets, effect.totalDamage, context.card);
                this.turnManager.logger.effect(context.card.name, 'dealt damage', `${targets[0].name} (${effect.totalDamage})`, {
                    ability: context.abilityName,
                    amount: effect.totalDamage
                });
            }
            return;
        }

        if (!this.turnManager) return;

        const options = targets.map((t: any) => ({
            id: t.instanceId,
            display: t.name,
            valid: true
        }));

        const response = await this.turnManager.requestChoice({
            id: 'distribute-damage-' + Date.now(),
            type: 'distribute_damage' as any,
            playerId: context.player.id,
            prompt: `Distribute ${effect.totalDamage} damage among targets`,
            options: options,
            min: effect.totalDamage,
            max: effect.totalDamage,
            optional: false,
            source: {
                card: context.card,
                abilityName: context.abilityName || 'Distribute Damage',
                abilityText: context.abilityText,
                player: context.player
            },
            timestamp: Date.now(),
            context: {
                totalDamage: effect.totalDamage || (effect as any).amount
            }
        });

        if (response.declined) return;

        const distribution: Record<string, number> = {};
        response.selectedIds.forEach((id: string) => {
            distribution[id] = (distribution[id] || 0) + 1;
        });

        await dealDamage(this.turnManager, targets, (target: any) => distribution[target.instanceId] || 0, context.card);
        targets.forEach((target: any) => {
            const amount = distribution[target.instanceId] || 0;
            if (amount > 0) {
                this.turnManager.logger.effect(context.card.name, 'dealt damage', `${target.name} (${amount})`, {
                    ability: context.abilityName,
                    amount: amount
                });
            }
        });
    }

    private async executeChooseKeywordToGrant(effect: { type: 'choose_keyword_to_grant', target: TargetAST, keywords: string[] }, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        if (effect.keywords.length === 0 || targets.length === 0) return;

        // Legacy: Random
        const chosenKeyword = effect.keywords[Math.floor(Math.random() * effect.keywords.length)];

        targets.forEach((target: any) => {
            if (!target.keywords) {
                target.keywords = [];
            }
            if (!target.keywords.includes(chosenKeyword)) {
                target.keywords.push(chosenKeyword);
            }
            if (this.turnManager) {
                this.turnManager.logger.info(`${target.name} gains ${chosenKeyword}`);
            }
        });
    }

    private async executeOptionalTrigger(effect: { type: 'optional_trigger', effect: EffectAST }, context: GameContext): Promise<void> {
        if (!this.turnManager) return;

        const response = await this.turnManager.requestChoice({
            id: 'optional-trigger-' + Date.now(),
            type: 'yes_no',
            playerId: context.player.id,
            prompt: `Do you want to use the ability of ${context.card?.name}?`,
            options: [
                { id: 'yes', display: 'Yes', valid: true },
                { id: 'no', display: 'No', valid: true }
            ],
            min: 1,
            max: 1,
            optional: false,
            source: {
                card: context.card,
                abilityName: context.abilityName || 'Optional Ability',
                player: context.player
            },
            timestamp: Date.now()
        });

        const choice = response.selectedIds[0];

        if (choice === 'yes') {
            await this.executor.execute(effect.effect, context);
        }
    }

    private async executeChooseZoneTarget(effect: { type: 'choose_zone_target', zones: string[] }, context: GameContext): Promise<void> {
        const player = context.player;
        if (effect.zones.length === 0) return;

        const chosenZone = effect.zones[Math.floor(Math.random() * effect.zones.length)];

        if (this.turnManager) {
            this.turnManager.logger.info(`${player.name} chooses to target ${chosenZone}`);
        }
    }

    private async executeOpponentDiscardChoice(effect: { type: 'opponent_discard_choice', amount?: number, target?: any, choices?: any[] }, context: GameContext): Promise<void> {
        const affectsEachOpponent = effect.target?.type === 'each_opponent';
        const allPlayers = Object.values(this.turnManager?.game?.state?.players || {}) as any[];
        const opponents = affectsEachOpponent
            ? allPlayers.filter((p: any) => p.id !== context.player.id)
            : [allPlayers.find((p: any) => p.id !== context.player.id)];

        for (const opponent of opponents) {
            if (!opponent || opponent.hand.length === 0) {
                if (this.turnManager) {
                    this.turnManager.logger.info(`${opponent?.name || 'Opponent'} has no cards to discard`);
                }
                continue;
            }

            if (effect.amount && (!effect.choices || effect.choices.length === 0)) {
                const toDiscard = Math.min(effect.amount, opponent.hand.length);

                for (let i = 0; i < toDiscard; i++) {
                    if (opponent.hand.length === 0) break;

                    // Create choice options from opponent's hand
                    const options = opponent.hand.map((card: any) => ({
                        id: card.instanceId,
                        display: `${card.name} (${card.cost}💧)`,
                        label: card.name,
                        card: card,
                        valid: true
                    }));

                    // Request choice from the OPPONENT (not the active player)
                    const choiceRequest = {
                        id: `opponent_discard_${Date.now()}_${i}`,
                        type: 'discard_from_hand' as any,
                        playerId: opponent.id, // Key fix: prompt the opponent!
                        prompt: `Choose a card to discard (${i + 1}/${toDiscard})`,
                        options: options,
                        min: 1,
                        max: 1,
                        source: {
                            card: context.card,
                            player: context.player,
                            abilityName: context.abilityName || 'Opponent Discard',
                            abilityText: context.abilityText
                        },
                        timestamp: Date.now()
                    };

                    const response = await this.turnManager.requestChoice(choiceRequest);
                    const selectedId = response.selectedIds?.[0];

                    // If no response (e.g., timeout or AI), fall back to random
                    let cardToDiscard;
                    if (selectedId) {
                        cardToDiscard = opponent.hand.find((c: any) => c.instanceId === selectedId);
                    }
                    if (!cardToDiscard && opponent.hand.length > 0) {
                        // Fallback for AI/bot or timeout
                        const randomIndex = Math.floor(Math.random() * opponent.hand.length);
                        cardToDiscard = opponent.hand[randomIndex];
                    }

                    if (cardToDiscard) {
                        moveCardToZone(opponent, cardToDiscard, ZoneType.Discard);

                        if (this.turnManager) {
                            this.turnManager.logger.info(`[ChoiceFamily] ${opponent.name} chose to discard ${cardToDiscard.name}`);
                            this.turnManager.trackZoneChange(cardToDiscard, 'hand', 'discard');
                            this.turnManager.eventBus?.emit(GameEvent.CARD_DISCARDED, {
                                card: cardToDiscard,
                                player: opponent,
                                source: context.card
                            });
                        }
                    }
                }
                continue;
            }

            if (effect.choices && effect.choices.length > 0) {
                const chosenOption = effect.choices[Math.floor(Math.random() * effect.choices.length)];

                if (this.turnManager) {
                    this.turnManager.logger.info(`${opponent.name} chooses option: ${JSON.stringify(chosenOption)}`);
                }

                if (chosenOption.type === 'discard') {
                    const amount = chosenOption.amount || 1;
                    const toDiscard = Math.min(amount, opponent.hand.length);

                    for (let i = 0; i < toDiscard; i++) {
                        const randomIndex = Math.floor(Math.random() * opponent.hand.length);
                        const card = opponent.hand[randomIndex];
                        moveCardToZone(opponent, card, ZoneType.Discard);
                        if (this.turnManager) {
                            this.turnManager.logger.info(`${opponent.name} chose to discard ${card.name}`);
                            this.turnManager.trackZoneChange(card, 'hand', 'discard');
                            this.turnManager.eventBus.emit(GameEvent.CARD_DISCARDED, {
                                card: card,
                                player: opponent,
                                source: context.card
                            });
                        }
                    }
                }
            }
        }
    }

    private async executeOpponentRevealAndDiscard(effect: { type: 'opponent_reveal_and_discard', filter?: any }, context: GameContext): Promise<void> {
        const opponent = Object.values(this.turnManager?.game?.state?.players || {}).find(
            (p: any) => p.id !== context.player.id
        ) as any;

        if (!opponent || opponent.hand.length === 0) {
            if (this.turnManager) {
                this.turnManager.logger.info(`Opponent has no cards to reveal/discard`);
            }
            return;
        }

        if (this.turnManager) {
            const cardNames = opponent.hand.map((c: any) => c.name).join(', ');
            this.turnManager.logger.info(`${opponent.name} reveals hand: ${cardNames}`);

            opponent.handRevealed = true;
            opponent.hand.forEach((c: any) => c.revealed = true);

            // Send reveal event to the player who played the card
            this.turnManager.eventBus?.emit(GameEvent.HAND_REVEALED, {
                player: context.player, // The one seeing the hand
                revealedPlayer: opponent, // The one whose hand is revealed
                hand: opponent.hand,
                duration: 'until_end_of_turn'
            });
        }

        const eligibleCards = opponent.hand.filter((card: any) => matchesCardFilter(card, effect.filter));
        // Note: original had custom filter logic for excludeCardType, which matchesCardFilter might not cover yet.

        let finalEligible = eligibleCards;
        if (effect.filter && effect.filter.excludeCardType) {
            const excludeType = effect.filter.excludeCardType.toLowerCase();
            finalEligible = finalEligible.filter((card: any) => !card.type?.toLowerCase().includes(excludeType));
        }

        if (finalEligible.length > 0) {
            // Check if there is only 1 valid option? 
            // The card says "discards a non-character card of their choice". 
            // If only 1 valid card, usually it's forced? But let's stick to choice if possible.

            if (this.turnManager.requestChoice) {
                // Map ALL cards to options, but mark non-matching ones as invalid
                const options = opponent.hand.map((card: any) => ({
                    id: card.instanceId,
                    display: card.name, // Client should show full card details
                    card: card, // Pass full card object for rendering
                    valid: finalEligible.some((c: any) => c.instanceId === card.instanceId),
                }));

                const chooserId = effect.filter?.chooser === 'opponent' || (effect as any).chooser === 'opponent' ? opponent.id : context.player.id;
                const isSelf = chooserId === opponent.id;

                const choiceRequest: ChoiceRequest = {
                    id: `choice_discard_${Date.now()}`,
                    type: ChoiceType.TARGET_CARD_IN_HAND,
                    playerId: chooserId,
                    prompt: isSelf ? `Choose a card from your hand to discard` : `Choose a card from ${opponent.name}'s hand to discard`,
                    options: options, // Show all cards (some invalid)
                    source: {
                        card: context.card,
                        abilityName: context.abilityName || 'Reveal and Discard',
                        abilityText: context.abilityText,
                        player: context.player // The source player
                    },
                    context: {
                        revealedCards: opponent.hand, // Reveal ALL cards (to whom? The chooser knows their hand)
                        opponentHand: opponent.hand
                    },
                    min: 1,
                    max: 1,
                    timestamp: Date.now()
                };

                const response = await this.turnManager.requestChoice(choiceRequest);
                if (response.selectedIds && response.selectedIds.length > 0) {
                    const toDiscard = opponent.hand.find((c: any) => c.instanceId === response.selectedIds[0]);

                    // Validate selection again
                    if (toDiscard && finalEligible.some((c: any) => c.instanceId === toDiscard.instanceId)) {
                        moveCardToZone(opponent, toDiscard, ZoneType.Discard);

                        if (this.turnManager) {
                            this.turnManager.logger.effect(context.player.name, 'opponent discarded', toDiscard.name, {
                                opponent: opponent.name,
                                ability: context.abilityName
                            });
                            this.turnManager.trackZoneChange(toDiscard, 'hand', 'discard');
                            this.turnManager.eventBus?.emit(GameEvent.CARD_DISCARDED, {
                                card: toDiscard,
                                player: opponent,
                                source: context.card
                            });
                        }
                    } else if (toDiscard) {
                        this.turnManager?.logger.warn(`Opponent attempted to discard invalid target ${toDiscard.name}`);
                    }
                }
            } else {
                // Fallback for AI/No-UI: randomly pick a VALID card
                if (finalEligible.length > 0) {
                    const toDiscard = finalEligible[Math.floor(Math.random() * finalEligible.length)];
                    moveCardToZone(opponent, toDiscard, ZoneType.Discard);

                    if (this.turnManager) {
                        this.turnManager.logger.info(`${opponent.name} discards ${toDiscard.name} (random fallback)`);
                        this.turnManager.trackZoneChange(toDiscard, 'hand', 'discard');
                        this.turnManager.eventBus?.emit(GameEvent.CARD_DISCARDED, {
                            card: toDiscard,
                            player: opponent,
                            source: context.card
                        });
                    }
                }
            }
        } else {
            if (this.turnManager) {
                this.turnManager.logger.info(`${opponent.name} has no matching cards to discard, but hand is revealed`);
                // Still reveal hand event? Yes, already emitted above.
            }
        }
    }
    private async executeChooseOne(effect: { type: 'choose_one', options: { label?: string, text?: string, effects: any[] }[] }, context: GameContext): Promise<void> {
        if (!effect.options || effect.options.length === 0) return;

        const player = context.player;

        // Construct options for UI
        const options = effect.options.map((opt: any, index: number) => ({
            id: `option_${index}`,
            display: opt.label || opt.text,
            label: opt.label || opt.text,
            valid: true,
            optionIndex: index
        }));

        // Request Choice
        const choice = await this.turnManager.requestChoice({
            id: `choose_one_${Date.now()}`,
            type: 'modal_choice' as any, // ChoiceType.MODAL_CHOICE
            playerId: player.id,
            prompt: 'Choose one:',
            options: options,
            min: 1,
            max: 1,
            optional: false,
            source: {
                card: context.card,
                abilityName: context.abilityName,
                abilityText: context.abilityText,
                player: context.player
            },
            timestamp: Date.now()
        });

        // Execute selected option
        const selectedId = choice.selectedIds[0];
        const selectedOptionIndex = options.find((o: any) => o.id === selectedId)?.optionIndex;

        if (selectedOptionIndex !== undefined) {
            const selectedEffects = effect.options[selectedOptionIndex].effects;
            if (selectedEffects) {
                if (this.turnManager) {
                    const opt = effect.options[selectedOptionIndex];
                    this.turnManager.logger.info(`${player.name} chose: ${opt.label || opt.text}`);
                }

                // Execute effects
                for (const eff of selectedEffects) {
                    // Pass choice context?
                    await this.executor.execute(eff, context);
                }
            }
        }
    }
}
