import { BaseFamilyHandler } from './base-family-handler';
import { matchesFilter } from '../card-filter';
import type { GameContext } from '../executor';
import { ChoiceType } from '../../models';
import { checkMovedDamage, dealDamage, healCharacter } from '../../combat';
import { recordDamage } from '../../conditions';
import { recordOutcome } from '../../conditions/outcome';

/**
 * Damage Family Handler
 * Handles 13 damage-related effect types:
 * - damage_equal_to_count
 * - remove_all_damage
 * - damage_reflection
 * - redirect_damage
 * - prevent_damage
 * - prevent_damage_removal
 * - prevent_damage_high_strength
 * - multi_target_damage
 * - damage_on_any_play
 * - damage_on_character_play
 * - deal_damage_each_exerted
 * - play_trigger_damage_self
 * - location_damage_all_characters
 */
export class DamageFamilyHandler extends BaseFamilyHandler {

    constructor(executor: any) {
        super(executor);
    }

    /** "Remove up to 4 damage total from any number of your characters": chosen one damage at a time, removed at once. */
    private async healTotal(effect: any, context: GameContext): Promise<void> {
        const removing = new Map<any, number>();
        const characters = (Object.values(this.turnManager.game.state.players) as any[]).flatMap(player => player.play)
            .filter(card => card.type === 'Character' && this.executor.checkFilter(card, effect.filter, context));
        for (let left = effect.amount; left > 0; left--) {
            const damaged = characters.filter(card => (card.damage ?? 0) > (removing.get(card) ?? 0));
            if (damaged.length === 0) break;
            const [chosen] = await this.executor.requestTargetChoice({
                type: 'target_character', prompt: `Choose a character to remove 1 damage from (${left} left)`, min: 0, max: 1,
                options: damaged.map(card => ({ id: card.instanceId, display: card.fullName || card.name, card, valid: true })),
            }, context);
            if (!chosen) break;
            removing.set(chosen.card, (removing.get(chosen.card) ?? 0) + 1);
        }
        let removed = 0;
        for (const [card, amount] of removing) removed += await healCharacter(this.turnManager, card, amount, context.player?.id);
        recordOutcome(context, 'healed', [...removing.keys()], removed);
    }

    private evaluateCountExpression(expr: any, context: any): number {
        if (!expr || typeof expr !== 'object') {
            return 0;
        }

        // Handle different count expression types
        if (expr.count) {
            const countType = expr.count;
            const gameState = this.turnManager?.game;

            if (!gameState) {
                return 0;
            }

            // Semantic count types (e.g., "damaged_opponent_characters")
            switch (countType) {
                case 'damaged_opponent_characters': {
                    const opponent = this.getOpponent(context.player.id);
                    if (!opponent) return 0;
                    return opponent.play.filter((c: any) => (c.damage || 0) > 0).length;
                }

                case 'opponent_characters': {
                    const opponent = this.getOpponent(context.player.id);
                    if (!opponent) return 0;
                    return opponent.play.length;
                }

                case 'your_characters': {
                    return context.player?.play?.filter((c: any) => c.type === 'Character').length || 0;
                }

                case 'damaged_characters': {
                    const allPlayers = Object.values(gameState.state.players);
                    let count = 0;
                    for (const player of allPlayers) {
                        count += (player as any).play.filter((c: any) => (c.damage || 0) > 0).length;
                    }
                    return count;
                }

                default:
                    this.turnManager?.logger.warn(`[DamageFamily] Unknown count type: ${countType}`);
                    return 0;
            }
        }

        // Handle zone-based counts
        if (expr.zone && expr.controller) {
            const player = expr.controller === 'self' ? context.player : this.getOpponent(context.player.id);
            if (!player) return 0;

            const zone = player[expr.zone];
            if (!zone || !Array.isArray(zone)) return 0;

            // Apply filters if present
            if (expr.filter) {
                return zone.filter((card: any) => this.matchesFilter(card, expr.filter)).length;
            }

            return zone.length;
        }

        // Fallback: return 0 for unrecognized expressions
        this.turnManager?.logger.warn('[DamageFamily] Could not evaluate count expression:', expr);
        return 0;
    }

    /**
     * Delegates to the single predicate in `card-filter.ts`.
     *
     * This was a fourth independent matcher, understanding only `type` (case-SENSITIVELY),
     * `damaged` and `classifications`. `damaged` has been folded into the canonical
     * predicate; the rest it already handled — and handled better.
     */
    private matchesFilter(card: any, filter: any): boolean {
        return matchesFilter(card, filter, undefined, this.turnManager?.logger);
    }

    // Removed duplicate getOpponent - using inherited method from BaseFamilyHandler

    async execute(effect: any, context: GameContext): Promise<void> {
        const player = context.player;

        switch (effect.type) {
            case 'damage_equal_to_count':
                // Deal damage based on count expression
                const targets = await this.resolveTargets(effect.target, context);
                const count = this.evaluateCountExpression(effect.count, context);

                await dealDamage(this.turnManager, targets, count, context.card);

                this.turnManager.logger.effect(context.player.name, 'Damage', `Dealt ${count} damage to items`, {
                    type: 'damage_equal_to_count',
                    count,
                    targets: targets.map((t: any) => t.name)
                });
                break;

            case 'heal_total':
                await this.healTotal(effect, context);
                break;

            case 'heal_and_draw':
                const healAndDrawTargets = await this.resolveTargets(effect.target, context);
                if (healAndDrawTargets.length === 0) return;

                const target = healAndDrawTargets[0]; // Assuming single target for now
                const currentDamage = target.damage || 0;
                const maxHeal = Math.min(currentDamage, effect.amount || 0);

                let amountToHeal = maxHeal;

                // Prompt user for specific amount if there is damage to heal
                if (maxHeal > 0 && this.turnManager.requestChoice) {
                    const options = [];
                    for (let i = 0; i <= maxHeal; i++) {
                        options.push({ id: i.toString(), display: i.toString(), valid: true });
                    }

                    const choice = await this.turnManager.requestChoice({
                        id: `choice_heal_${Date.now()}`,
                        type: ChoiceType.MODAL_CHOICE,
                        playerId: context.player.id,
                        prompt: `Choose damage to remove from ${target.name}`,
                        options: options,
                        min: 1,
                        max: 1,
                        timestamp: Date.now(),
                        source: {
                            card: context.card,
                            player: context.player,
                            abilityText: context.abilityText || effect.type
                        }
                    });

                    if (choice && choice.selectedIds && choice.selectedIds.length > 0) {
                        amountToHeal = parseInt(choice.selectedIds[0]);
                    }
                } else {
                    amountToHeal = 0; // No damage to heal
                }

                if (amountToHeal > 0) {
                    await healCharacter(this.turnManager, target, amountToHeal, context.player.id);

                    this.turnManager.logger.effect(context.player.name, 'Heal', `Removed ${amountToHeal} damage from ${target.name}`, {
                        type: 'heal',
                        amount: amountToHeal,
                        target: target
                    });

                    // Draw cards equal to damage removed
                    if (this.turnManager.drawCards) {
                        await this.turnManager.drawCards(context.player.id, amountToHeal);
                    }
                }
                break;

            case 'remove_all_damage':
                // Heal all damage from targets
                const healTargets = await this.resolveTargets(effect.target, context);
                let totalRemoved = 0;

                for (const target of healTargets) {
                    totalRemoved += await healCharacter(this.turnManager, target, target.damage || 0, context.player.id);
                }

                this.turnManager.logger.info(`[DamageFamily] 🏥 Removed ${totalRemoved} total damage`, {
                    effectType: 'remove_all_damage',
                    totalRemoved,
                    targets: healTargets.map((t: any) => t.name)
                });
                break;

            case 'multi_target_damage':
                // Deal same damage to multiple targets
                const multiTargets: any[] = [];
                for (const t of effect.targets ?? []) multiTargets.push(...await this.resolveTargets(t, context));
                const damageAmount = effect.damage || 1;

                await dealDamage(this.turnManager, multiTargets, damageAmount, context.card);

                this.turnManager.logger.info(`[DamageFamily] 💥 Dealt ${damageAmount} damage to ${multiTargets.length} targets`, {
                    effectType: 'multi_target_damage',
                    damage: damageAmount,
                    targetCount: multiTargets.length
                });
                break;

            case 'play_trigger_damage_self':
                // Deal damage to self when played
                if (context.card) {
                    const selfDamage = effect.amount || 1;
                    await dealDamage(this.turnManager, [context.card], selfDamage, context.card);

                    this.turnManager.logger.info(`[DamageFamily] 💥 Self-damage on play`, {
                        effectType: 'play_trigger_damage_self',
                        damage: selfDamage,
                        card: context.card.name
                    });
                }
                break;

            case 'deal_damage_each_exerted':
                // Deal damage equal to number of exerted characters
                const exertedCount = player.play.filter((c: any) =>
                    c.type === 'Character' && !c.ready
                ).length;

                const exertedTargets = await this.resolveTargets(effect.target, context);
                await dealDamage(this.turnManager, exertedTargets, exertedCount, context.card);

                this.turnManager.logger.info(`[DamageFamily] 💥 Dealt ${exertedCount} damage (exerted count)`, {
                    effectType: 'deal_damage_each_exerted',
                    exertedCount,
                    targets: exertedTargets.map((t: any) => t.name)
                });
                break;

            case 'redirect_damage':
            case 'prevent_damage':
            case 'prevent_damage_removal':
            case 'prevent_damage_high_strength':
            case 'damage_on_any_play':
            case 'damage_on_character_play':
            case 'location_damage_all_characters':
                // Register passive damage effects
                this.registerPassiveEffect({
                    type: effect.type,
                    amount: effect.amount,
                    filter: effect.filter,
                    target: effect.target,
                    sourceCardId: context.card?.instanceId
                }, context);

                this.turnManager.logger.info(`[DamageFamily] 💥 Passive effect registered`, {
                    effectType: effect.type,
                    amount: effect.amount
                });
                break;

            case 'damage_reflection': // Namaari - Heir of Fang
            case 'damage_from_trigger':
                // Deal damage equal to the amount in the trigger event (e.g. Mulan)
                const triggerAmount = effect.amount ? this.executor.conditionEvaluator.evaluateExpression(effect.amount, context) : context.eventContext?.amount || 0;
                // 'target' from challenge.ts emission, 'targetCard' from other contexts
                const triggerVictim = (context.eventContext as any)?.target || (context.eventContext as any)?.targetCard;

                if (triggerAmount <= 0) {
                    this.turnManager.logger.debug(`[DamageFamily] Trigger amount was 0, skipping damage.`);
                    return;
                }

                // "deals damage to another CHARACTER in a challenge", so not to a location
                if (triggerVictim && triggerVictim.type === 'Location') return;

                // Clone target definition to avoid mutating AST
                const modifiedTarget = { ...effect.target };
                if (!modifiedTarget.filter) {
                    modifiedTarget.filter = {};
                } else {
                    modifiedTarget.filter = { ...modifiedTarget.filter };
                }

                // Add victim exclusion if present
                if (triggerVictim) {
                    const excludeIds = modifiedTarget.filter.excludeIds || [];
                    modifiedTarget.filter.excludeIds = [...excludeIds, triggerVictim.instanceId];
                }

                const triggerTargets = await this.resolveTargets(modifiedTarget, context);

                await dealDamage(this.turnManager, triggerTargets, triggerAmount, context.card);

                this.turnManager.logger.effect(context.player.name, 'Damage', `Dealt ${triggerAmount} splash damage to ${triggerTargets.length} targets`, {
                    type: 'damage_from_trigger',
                    amount: triggerAmount,
                    targets: triggerTargets.map((t: any) => t.name)
                });
                break;

            case 'move_damage':
                await this.executeMoveDamage(effect, context);
                break;

            default:
                this.turnManager.logger.warn(`[DamageFamily] Unhandled damage effect: ${effect.type}`);
                break;
        }
    }

    // Migrated verbatim from executor.ts (§5). Moving damage is NOT dealing/healing damage
    // (Lorcana rule), so it stays a direct mutation and does not route through healCharacter. It can
    // still be lethal, so the destination is checked afterwards.
    private async executeMoveDamage(effect: any, context: GameContext): Promise<void> {
        const sources = await this.resolveTargets(effect.from, context);
        const destinations = await this.resolveTargets(effect.to, context);

        recordOutcome(context, 'damage_moved', [], 0);
        if (sources.length === 0 || destinations.length === 0) return;

        const destination = destinations[0];
        let moved = 0;
        for (const source of sources) { // more than one: "from each damaged character you have in play"
            const damage = Math.min(effect.amount === 'all' ? Infinity : effect.amount, source.damage || 0);
            if (damage <= 0 || source === destination) continue;
            source.damage -= damage;
            moved += damage;
            this.turnManager?.logger.info(`Moved ${damage} damage from ${source.name} to ${destination.name}`);
        }
        if (moved === 0) return;
        destination.damage = (destination.damage || 0) + moved;
        recordDamage(this.turnManager, destination, moved);
        recordOutcome(context, 'damage_moved', [destination], moved);
        if (this.turnManager) await checkMovedDamage(this.turnManager, destination, context);
    }

    /**
     * Evaluate count expression (simplified for MVP)
     */
    private evaluateCount(countExpr: any, context: GameContext): number {
        // Simplified: just return 1 for now
        // TODO: Implement full count expression evaluation
        return countExpr?.value || 1;
    }
}
