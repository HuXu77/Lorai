/**
 * StatFamilyHandler - Stat Modification Effect Handlers
 * ======================================================
 * 
 * Handles all stat modification effects:
 * - modify_stats: Change strength, willpower, lore, damage
 * - grant_keyword: Grant keywords like Resist, Rush, Evasive
 * - grant_ability: Grant special abilities
 * - permanent_buff: Apply permanent stat buffs
 * - temporary_buff: Apply temporary stat buffs with duration
 * - copy_stats: Copy stats from one card to another
 * - set_cost: Set card cost
 * - double_lore: Double a card's lore value
 * - lose_all_abilities: Remove all abilities from a card
 * - transform: Transform card type/stats
 * 
 * @module StatFamilyHandler
 * @since 1.0.0
 */

import { BaseFamilyHandler } from './base-family-handler';
import type { GameContext } from '../executor';
import type { EffectAST, TargetAST } from '../effect-ast';

/**
 * When a grant ends. TurnManager only cleans up 'turn' and its aliases, and 'until_next_turn_start'
 * and its aliases; the parsers also write these, which then never ended.
 */
function expiry(duration: string | undefined): string {
    const d = duration?.trim() || 'until_end_of_turn';
    return ['until_start_of_next_turn', 'next_start_turn'].includes(d) ? 'until_next_turn_start' : d;
}

export class StatFamilyHandler extends BaseFamilyHandler {

    constructor(executor: any) {
        super(executor);
    }

    setTurnManager(turnManager: any): void {
        this.turnManager = turnManager;
    }

    /**
     * Route stat-related effects to handlers
     */
    async execute(effect: any, context: GameContext): Promise<void> {
        switch (effect.type) {
            case 'modify_stats':
                await this.executeModifyStats(effect, context);
                break;
            case 'grant_keyword':
                await this.executeGrantKeyword(effect, context);
                break;
            case 'grant_triggered_ability': {
                // Nothing takes a listener away again, so the ability itself checks the turn.
                const { turnCount, turnPlayerId } = this.turnManager.game.state;
                for (const card of await this.resolveTargets(effect.target, context)) {
                    this.turnManager.abilitySystem.registerAbility(card, {
                        ...effect.ability,
                        id: `granted_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                        type: 'triggered',
                        granted: true,
                        effects: effect.ability.effects.map((granted: any) => ({
                            type: 'conditional', condition: { type: 'is_turn', turnCount, turnPlayerId }, effect: granted,
                        })),
                    });
                    this.turnManager.logger.info(`[StatFamily] ${card.name} gains "${effect.ability.rawText}"`);
                }
                break;
            }
            case 'grant_activated_ability': // "Your characters gain “⟳ — …” this turn": read by grantActivatedAbilities
                this.addModification(effect.type, { ability: effect.ability }, effect.duration, context,
                    { targetCardIds: (await this.resolveTargets(effect.target, context)).map((card: any) => card.instanceId) });
                break;
            case 'modify_sing_cost': // "counts as having +3 cost to sing songs": read by TurnManager.getSingingValue
            case 'add_subtype': // "give chosen character the Hunny classification": applied by recalculateEffects
                for (const card of await this.resolveTargets(effect.target, context)) {
                    this.addModification(effect.type, { amount: effect.amount, subtype: effect.subtype }, effect.duration, context,
                        { targetCardIds: [card.instanceId] });
                }
                break;
            case 'modify_next_card': // "the next character you play this turn enters play exerted and gains Bodyguard until …"
                this.addModification(effect.type, {
                    filter: effect.filter, exerted: effect.exerted, keyword: effect.keyword, duration: effect.duration,
                }, 'until_end_of_turn', context, { targetPlayerIds: [context.player.id] });
                break;
            case 'remove_keyword': {
                const losing = await this.resolveTargets(effect.target, context);
                this.turnManager.addActiveEffect({
                    id: `effect_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                    sourceCardId: context.card?.instanceId || 'unknown',
                    targetCardIds: losing.map((card: any) => card.instanceId),
                    type: 'modification',
                    modificationType: 'lose_keyword', // read by AbilitySystemManager.getLostKeywords
                    params: { keyword: effect.keyword },
                    duration: expiry(effect.duration),
                    sourcePlayerId: context.player.id,
                    timestamp: Date.now()
                });
                this.turnManager.logger.info(`[StatFamily] ${losing.length} card(s) lose ${effect.keyword}`);
                break;
            }
            case 'grant_ability':
                await this.executeGrantAbility(effect, context);
                break;
            case 'permanent_buff':
                await this.executePermanentBuff(effect, context);
                break;
            case 'temporary_buff':
                await this.executeTemporaryBuff(effect, context);
                break;
            case 'copy_stats':
                await this.executeCopyStats(effect, context);
                break;
            case 'set_cost':
                await this.executeSetCost(effect, context);
                break;
            case 'double_lore':
                await this.executeDoubleLore(effect, context);
                break;
            case 'lose_all_abilities':
                await this.executeLoseAllAbilities(effect, context);
                break;
            case 'transform':
                await this.executeTransform(effect, context);
                break;
            case 'set_strength':
                await this.executeSetStrength(effect, context);
                break;
            case 'set_willpower':
                await this.executeSetWillpower(effect, context);
                break;
            case 'add_counter':
                await this.executeAddCounter(effect, context);
                break;
            case 'modify_stats_by_count':
                await this.executeModifyStatsByCount(effect, context);
                break;
            default:
                this.turnManager?.logger.warn(`StatFamilyHandler: Unknown effect type ${effect.type}`);
        }
    }

    // Migrated verbatim from executor.ts (§5). evaluateExpression lives on the executor.
    private async executeSetStrength(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const value = this.executor.conditionEvaluator.evaluateExpression(effect.value, context);

        targets.forEach(target => {
            if (target.strength !== undefined) {
                target.strength = value;
            }
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`💪 Set strength to ${value} for ${targets.length} target(s)`);
        }
    }

    private async executeSetWillpower(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const value = this.executor.conditionEvaluator.evaluateExpression(effect.value, context);

        targets.forEach(target => {
            if (target.willpower !== undefined) {
                target.willpower = value;
            }
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`🛡️ Set willpower to ${value} for ${targets.length} target(s)`);
        }
    }

    private async executeAddCounter(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const counterType = effect.counterType || 'generic';
        const amount = effect.amount || 1;

        targets.forEach(target => {
            if (!target.counters) target.counters = {};
            target.counters[counterType] = (target.counters[counterType] || 0) + amount;
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`➕ Added ${amount} ${counterType} counter(s) to ${targets.length} target(s)`);
        }
    }

    // Migrated verbatim from executor.ts (§5). "+X per Y in play" dynamic stat buffs.
    private async executeModifyStatsByCount(effect: any, context: GameContext): Promise<void> {
        const countCards = await this.resolveTargets(effect.countTarget, context);
        const count = countCards.length;
        const totalModifier = count * effect.amountMultiplier;

        const targets = await this.resolveTargets(effect.target, context);

        targets.forEach((target: any) => {
            if (!this.turnManager?.game?.state?.activeEffects) {
                if (!this.turnManager?.game?.state) return;
                this.turnManager.game.state.activeEffects = [];
            }

            let effectType: 'modify_strength' | 'modify_willpower' | 'modify_lore' | 'modify_damage';
            if (effect.stat === 'strength') {
                effectType = 'modify_strength';
                target.strength = (target.strength || 0) + totalModifier;
            } else if (effect.stat === 'willpower') {
                effectType = 'modify_willpower';
                target.willpower = (target.willpower || 0) + totalModifier;
            } else if (effect.stat === 'lore') {
                effectType = 'modify_lore';
                target.lore = (target.lore || 0) + totalModifier;
            } else if (effect.stat === 'damage') {
                effectType = 'modify_damage';
                target.damage = (target.damage || 0) + totalModifier;
            } else {
                return;
            }

            const activeEffect = {
                id: `effect_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                sourceCardId: context.card?.instanceId || 'unknown',
                targetCardId: target.instanceId,
                type: effectType,
                value: totalModifier,
                duration: expiry(effect.duration),
                sourcePlayerId: context.player?.id,
                timestamp: Date.now()
            };

            if (this.turnManager && typeof this.turnManager.addActiveEffect === 'function') {
                this.turnManager.addActiveEffect(activeEffect);
            }

            const durationStr = effect.duration === 'until_end_of_turn' ? 'this_turn' : effect.duration;
            console.log(`→ Effect: ${target.name} ${totalModifier > 0 ? '+' : ''}${totalModifier} ${effect.stat} (${durationStr})`);
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`[StatFamily] Modified ${effect.stat} by ${totalModifier} (count: ${count})`);
        }
    }

    /**
     * Modify stats (strength, willpower, lore, damage)
     */
    private async executeModifyStats(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const amounts = targets.map(target => {
            const value: number = effect.amount?.type === 'stat_of_target'
                ? target[effect.amount.stat] ?? 0 // "+¤ equal to their ⛉"
                : this.executor?.conditionEvaluator?.evaluateExpression(effect.amount ?? 0, { ...context, target } as any) ?? effect.amount ?? 0;
            return effect.negative ? -value : value; // "loses ¤ equal to …"
        });

        targets.forEach((target, index) => {
            const amount = amounts[index];
            if (!this.turnManager?.game?.state?.activeEffects) {
                if (!this.turnManager?.game?.state) return;
                this.turnManager.game.state.activeEffects = [];
            }

            let effectType: string;
            // Olympus Would Be That Way: "… while challenging a location this turn", asked by recalculateEffects
            const now = effect.whileCondition ? 0 : amount;
            if (effect.stat === 'strength') {
                effectType = 'modify_strength';
                target.strength = (target.strength || 0) + now;
            } else if (effect.stat === 'willpower') {
                effectType = 'modify_willpower';
                target.willpower = (target.willpower || 0) + now;
            } else if (effect.stat === 'lore') {
                effectType = 'modify_lore';
                target.lore = (target.lore || 0) + now;
            } else if (effect.stat === 'damage') {
                effectType = 'modify_damage';
                target.damage = (target.damage || 0) + now;
            } else {
                return;
            }

            const activeEffect = {
                id: `effect_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                sourceCardId: context.card?.instanceId || 'unknown',
                targetCardId: target.instanceId,
                type: effectType,
                value: amount,
                ...(effect.whileCondition && { whileCondition: effect.whileCondition }),
                duration: expiry(effect.duration),
                sourcePlayerId: context.player?.id,
                timestamp: Date.now()
            };

            this.turnManager.addActiveEffect(activeEffect);
        });

        if (this.turnManager) {
            const source = context.abilityName ? ` (Source: ${context.abilityName})` : '';
            this.turnManager.logger.info(`[StatFamily] Modified ${effect.stat} by ${amounts.join(', ')} for ${targets.length} target(s)${source}`);
        }
    }

    private addModification(modificationType: string, params: any, duration: string | undefined, context: GameContext, targets: any): void {
        this.turnManager.addActiveEffect({
            id: `effect_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            sourceCardId: context.card?.instanceId || 'unknown',
            type: 'modification',
            modificationType,
            params,
            duration: expiry(duration),
            sourcePlayerId: context.player.id,
            timestamp: Date.now(),
            ...targets,
        });
    }

    /**
     * Grant keyword to targets
     */
    private async executeGrantKeyword(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        // The rules look for "Rush", not "rush".
        let finalKeyword = effect.keyword.charAt(0).toUpperCase() + effect.keyword.slice(1);
        const counted = /^(resist|challenger)$/i.exec(effect.keyword);
        if (effect.amount !== undefined && counted) {
            // recalculateEffects reads "Resist +2", in this case.
            finalKeyword = `${counted[1].toLowerCase() === 'resist' ? 'Resist' : 'Challenger'} +${effect.amount}`;
        }

        targets.forEach(target => {
            if (!this.turnManager?.game?.state?.activeEffects) {
                if (!this.turnManager?.game?.state) return;
                this.turnManager.game.state.activeEffects = [];
            }

            if (!target.meta) target.meta = {};
            if (!target.meta.grantedKeywords) target.meta.grantedKeywords = [];
            if (!target.meta.grantedKeywords.includes(finalKeyword)) {
                target.meta.grantedKeywords.push(finalKeyword);
            }

            const activeEffect = {
                id: `effect_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                sourceCardId: context.card?.instanceId || 'unknown',
                targetCardIds: [target.instanceId],
                type: 'modification',
                modificationType: 'grant_keyword',
                params: { keyword: finalKeyword },
                duration: expiry(effect.duration),
                targetPlayerIds: [target.ownerId],
                sourcePlayerId: context.card?.ownerId || target.ownerId,
                timestamp: Date.now()
            };

            this.turnManager.addActiveEffect(activeEffect);
        });

        if (this.turnManager) {
            const source = context.abilityName ? ` (Source: ${context.abilityName})` : '';
            this.turnManager.logger.info(`[StatFamily] Granted ${finalKeyword} to ${targets.length} target(s)${source}`);
        }
    }

    /**
     * Grant special ability
     */
    private async executeGrantAbility(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const duration = effect.duration || 'turn';

        if (!this.turnManager) return;

        targets.forEach(target => {
            this.turnManager.addActiveEffect({
                type: 'ability_grant',
                ability: effect.ability,
                targetCardIds: [target.instanceId],
                duration,
                sourceCardId: context.card?.instanceId
            });
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`[StatFamily] Granted ability ${effect.ability} to ${targets.length} target(s)`);
        }
    }

    /**
     * Apply permanent stat buff
     */
    private async executePermanentBuff(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        targets.forEach(target => {
            if (effect.strength !== undefined) {
                target.strength = (target.strength || 0) + effect.strength;
                target.baseStrength = (target.baseStrength || target.strength) + effect.strength;
            }
            if (effect.willpower !== undefined) {
                target.willpower = (target.willpower || 0) + effect.willpower;
                target.baseWillpower = (target.baseWillpower || target.willpower) + effect.willpower;
            }
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`[StatFamily] Applied permanent buff to ${targets.length} target(s)`);
        }
    }

    /**
     * Apply temporary stat buff with duration
     */
    private async executeTemporaryBuff(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        targets.forEach(target => {
            if (!this.turnManager?.game?.state?.activeEffects) {
                if (!this.turnManager?.game?.state) return;
                this.turnManager.game.state.activeEffects = [];
            }

            if (effect.strength !== undefined) {
                target.strength = (target.strength || 0) + effect.strength;
                this.turnManager.addActiveEffect({
                    id: `effect_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                    sourceCardId: context.card?.instanceId || 'unknown',
                    targetCardId: target.instanceId,
                    type: 'modify_strength',
                    value: effect.strength,
                    duration: effect.duration,
                    timestamp: Date.now()
                });
            }
            if (effect.willpower !== undefined) {
                target.willpower = (target.willpower || 0) + effect.willpower;
                this.turnManager.addActiveEffect({
                    id: `effect_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                    sourceCardId: context.card?.instanceId || 'unknown',
                    targetCardId: target.instanceId,
                    type: 'modify_willpower',
                    value: effect.willpower,
                    duration: effect.duration,
                    timestamp: Date.now()
                });
            }
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`[StatFamily] Applied temporary buff to ${targets.length} target(s) for ${effect.duration}`);
        }
    }

    /**
     * Copy stats from source to target
     */
    private async executeCopyStats(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);
        const sources = await this.resolveTargets(effect.source, context);

        if (sources.length === 0 || targets.length === 0) return;

        const source = sources[0];
        targets.forEach(target => {
            target.strength = source.strength;
            target.willpower = source.willpower;
            if (source.lore !== undefined) {
                target.lore = source.lore;
            }
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`[StatFamily] Copied stats from ${source.name} to ${targets.length} target(s)`);
        }
    }

    /**
     * Set card cost
     */
    private async executeSetCost(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        targets.forEach(target => {
            target.cost = effect.value;
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`[StatFamily] Set cost to ${effect.value} for ${targets.length} target(s)`);
        }
    }

    /**
     * Double target's lore value
     */
    private async executeDoubleLore(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        targets.forEach(target => {
            target.lore = (target.lore || 0) * 2;
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`[StatFamily] Doubled lore for ${targets.length} target(s)`);
        }
    }

    /**
     * Remove all abilities from target
     */
    private async executeLoseAllAbilities(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        targets.forEach(target => {
            target.parsedEffects = [];
            if (target.meta) {
                target.meta.grantedKeywords = [];
            }
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`[StatFamily] Removed all abilities from ${targets.length} target(s)`);
        }
    }

    /**
     * Transform card type/stats
     */
    private async executeTransform(effect: any, context: GameContext): Promise<void> {
        const targets = await this.resolveTargets(effect.target, context);

        targets.forEach(target => {
            if (effect.cardType) {
                target.type = effect.cardType;
            }
            if (effect.strength !== undefined) {
                target.strength = effect.strength;
                target.baseStrength = effect.strength;
            }
            if (effect.willpower !== undefined) {
                target.willpower = effect.willpower;
                target.baseWillpower = effect.willpower;
            }
        });

        if (this.turnManager) {
            this.turnManager.logger.info(`[StatFamily] Transformed ${targets.length} target(s)`);
        }
    }
}
