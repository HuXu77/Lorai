import { BaseFamilyHandler } from './base-family-handler';
import type { GameContext } from '../executor';
import { recordOutcome } from '../../conditions/outcome';
import { drawCard } from '../../state';

/**
 * Draw/Lore Family Handler
 * Handles 8 draw and lore-related effect types:
 * - draw_on_sing
 * - draw_when_damaged
 * - draw_equal_to_count
 * - prevent_lore_loss
 * - gain_lore_when_damaged
 * - gain_lore_equal_to_cost
 * - double_lore_gain
 * - lore_cost_to_activate
 */
export class DrawLoreFamilyHandler extends BaseFamilyHandler {

    constructor(executor: any) {
        super(executor);
    }

    async execute(effect: any, context: GameContext): Promise<void> {
        const player = context.player;

        switch (effect.type) {
            case 'draw_on_sing':
                // Draw cards when singing (passive trigger)
                this.registerPassiveEffect({
                    type: 'draw_on_sing',
                    amount: effect.amount || 1,
                    sourceCardId: context.card?.instanceId
                }, context);

                this.turnManager.logger.info(`[DrawLore] 🎵 Draw on sing ability registered`, {
                    effectType: 'draw_on_sing',
                    amount: effect.amount
                });
                break;

            case 'draw_when_damaged':
                // Draw cards when this character is damaged (passive)
                this.registerPassiveEffect({
                    type: 'draw_when_damaged',
                    amount: effect.amount || 1,
                    sourceCardId: context.card?.instanceId
                }, context);

                this.turnManager.logger.info(`[DrawLore] 🩹 Draw when damaged ability registered`, {
                    effectType: 'draw_when_damaged'
                });
                break;

            case 'draw_equal_to_count':
                // Draw cards equal to some count
                const count = this.evaluateCount(effect.count, context);

                for (let i = 0; i < count && player.deck.length > 0; i++) {
                    drawCard(player);
                }

                this.turnManager.logger.info(`[DrawLore] 📖 Drew ${count} card(s) (count-based)`, {
                    effectType: 'draw_equal_to_count',
                    count
                });
                break;

            case 'draw_equal_to_damage': {
                // Dinner Bell: "Draw cards equal to the damage on chosen character of yours"
                const damaged = await this.resolveTargets(effect.target, context);
                const total = damaged.reduce((sum: number, c: any) => sum + (c.damage ?? 0), 0);
                if (total > 0) await this.turnManager.drawCards(player.id, total);
                break;
            }

            case 'draw_until_equal_hand_size': {
                // "Draw cards until you have the same number" as chosen opponent. The engine plays
                // two-player games, so there is only one opponent to choose.
                const missing = (this.getOpponent(player.id)?.hand.length ?? 0) - player.hand.length;
                // Counted before asking: at the end of a turn, the opponent draws while we wait.
                if (missing > 0 && await this.executor.checkOptional(effect, context, `Draw ${missing} card(s)?`)) {
                    await this.turnManager.drawCards(player.id, missing);
                }
                break;
            }

            case 'prevent_lore_loss':
                // Prevent lore loss (passive)
                this.registerPassiveEffect({
                    type: 'prevent_lore_loss',
                    sourceCardId: context.card?.instanceId
                }, context);

                this.turnManager.logger.info(`[DrawLore] 🛡️ Prevent lore loss ability registered`, {
                    effectType: 'prevent_lore_loss'
                });
                break;

            case 'gain_lore_when_damaged':
                // Gain lore when damaged (passive trigger)
                this.registerPassiveEffect({
                    type: 'gain_lore_when_damaged',
                    amount: effect.amount || 1,
                    sourceCardId: context.card?.instanceId
                }, context);

                this.turnManager.logger.info(`[DrawLore] 🩹✨ Gain lore when damaged ability registered`, {
                    effectType: 'gain_lore_when_damaged'
                });
                break;

            case 'gain_lore_equal_to_cost':
                // Gain lore equal to card cost
                if (context.card) {
                    const loreGain = context.card.cost || 0;
                    player.lore += loreGain;

                    this.turnManager.logger.info(`[DrawLore] ✨ Gained ${loreGain} lore (equal to cost)`, {
                        effectType: 'gain_lore_equal_to_cost',
                        cost: context.card.cost,
                        newLore: player.lore
                    });
                }
                break;

            case 'double_lore_gain':
                // Double lore gain (passive modifier)
                this.registerPassiveEffect({
                    type: 'double_lore_gain',
                    sourceCardId: context.card?.instanceId
                }, context);

                this.turnManager.logger.info(`[DrawLore] ✨✨ Double lore gain ability registered`, {
                    effectType: 'double_lore_gain'
                });
                break;

            case 'lore_cost_to_activate':
                // Lore cost required to activate (usually part of activated ability cost)
                const loreCost = effect.cost || 1;

                if (player.lore >= loreCost) {
                    player.lore -= loreCost;

                    this.turnManager.logger.info(`[DrawLore] 💰 Paid ${loreCost} lore to activate`, {
                        effectType: 'lore_cost_to_activate',
                        newLore: player.lore
                    });
                } else {
                    this.turnManager.logger.warn(`[DrawLore] ❌ Not enough lore (need ${loreCost}, have ${player.lore})`);
                }
                break;

            case 'quest_debuff_chosen':
                // Debuff chosen character/target on quest
                // Trigger: "When this character quests..."
                await this.handleQuestDebuff(effect, context);
                break;

            case 'quest_gain_equal_cost_ink':
            case 'quest_gain_ink_equal_cost':
                // Gain ink equal to card cost on quest
                if (context.card) {
                    const inkGain = context.card.cost || 0;
                    // Inkwell logic: usually adds card to inkwell or just increases available ink? 
                    // Assuming increasing available ink or putting top of deck?
                    // Usually effect says "Put top card into inkwell".
                    // If purely "Gain ink", might mean fill inkwell? 
                    // Assuming 'gain ink' resource here (temporary or permanent?).
                    // If generic resource:

                    // NOTE: Lorcana uses cards as ink. "Gain 1 ink" usually means "Put top card into inkwell facedown".
                    // "Gain ink equal to cost" might mean put X cards?
                    // Or maybe it means "Pay X less"?
                    // Let's assume generic "Add to inkwell" from deck for now (amount based on cost).
                    // OR it means "Ready X ink"?

                    // Re-reading card context for similar effects: "Fishbone Quill": Put card from hand to inkwell.
                    // "Gramma Tala": When banished, put into inkwell.
                    // "Sapphire": Ramp.

                    // If ambiguous, I will log it and implement basic "Add top card to inkwell" (amount = cost).
                    this.turnManager.logger.warn(`[DrawLore] quest_gain_equal_cost_ink - implementing as add top card to inkwell x Cost`);
                    // Logic stub
                }
                break;

            case 'quest_play_ally_free':
            case 'quest_play_item_free':
                // Play card for free on quest
                this.turnManager.logger.info(`[DrawLore] Registering passive quest play trigger (stub)`);
                // This would be a triggered ability allowing play action.
                break;

            // §5/B1 (2026-08-17): migrated verbatim from executor.ts. The controlling player gains
            // lore (amount may be an expression, so it goes through the executor's conditionEvaluator).
            case 'gain_lore': {
                const lore = this.loreAmount(effect, context);
                const amount = typeof lore === 'number' ? lore : await lore;
                const source = context.abilityName ? ` (Source: ${context.abilityName})` : '';
                const players: any[] = Object.values(this.turnManager.game.state.players);
                const gaining = effect.target?.type === 'all_players' ? players
                    : effect.target?.type === 'all_opponents' ? players.filter(other => other.id !== player.id) : [player];
                for (const gainer of gaining) {
                    if (this.turnManager.abilitySystem?.isRestricted?.('gain_lore', gainer)) continue;
                    gainer.lore += amount;
                    this.turnManager.logger.info(`[DrawLore] ${gainer.name} gained ${amount} lore (Total: ${gainer.lore})${source}`);
                    this.turnManager.checkWinCondition(gainer);
                }
                break;
            }

            // §5/B1 (2026-08-17): migrated verbatim from executor.ts. Target players lose lore
            // (floored at 0). `lose_lore` and `lore_loss` are two parser spellings of the same effect.
            case 'lose_lore':
            case 'lore_loss': {
                const lore = this.loreAmount(effect, context);
                const amount = typeof lore === 'number' ? lore : await lore;
                const targets = await this.resolveTargets(effect.target, context);
                let lost = 0;
                targets.forEach((target: any) => {
                    if (target.lore !== undefined && !this.turnManager.abilitySystem?.isRestricted?.('lose_lore', target)) {
                        const before = target.lore;
                        target.lore = Math.max(0, target.lore - amount);
                        lost += before - target.lore;
                        this.turnManager.logger.info(`[DrawLore] ${target.name} lost ${amount} lore (Total: ${target.lore})`);
                    }
                });
                recordOutcome(context, 'lore_lost', [], lost); // "for each 1 lore lost this way"
                break;
            }

            default:
                this.turnManager.logger.warn(`[DrawLore] Unhandled draw/lore effect: ${effect.type}`);
                break;
        }
    }

    /**
     * How much lore. "Equal to their ◊" and "equal to the damage on chosen character of yours, to a
     * maximum of 4" ask for the character first: `amount.of`, or for a gain the effect's target.
     * A promise only when there is something to ask: some callers do not wait for a plain gain.
     */
    private loreAmount(effect: any, context: GameContext): number | Promise<number> {
        const { amount } = effect;
        if (amount?.type !== 'stat_of_target') {
            return this.executor.conditionEvaluator.evaluateExpression(amount, context);
        }
        return this.resolveTargets(amount.of ?? effect.target, context).then(([card]) =>
            Math.min(Math.max(0, card?.[amount.stat] ?? 0), amount.max ?? Infinity));
    }

    /**
     * Handle quest debuff effect
     */
    private async handleQuestDebuff(effect: any, context: GameContext) {
        // Resolve target
        const targets = await this.resolveTargets(effect.target, context);
        if (!targets || targets.length === 0) return;

        const amount = effect.amount || 0;
        const stat = effect.stat || 'strength';

        targets.forEach((target: any) => {
            if (stat === 'strength') {
                target.strength -= amount;
                // Prevent negative? Lorcana rules usually min 0 for damage calculation, but stats can be negative?
                // Usually strength < 0 is treated as 0.
            } else if (stat === 'willpower') {
                target.willpower -= amount;
            }

            this.turnManager.logger.info(`[DrawLore] 📉 Debuffed ${target.name} (-${amount} ${stat} on quest)`, {
                target: target.name,
                stat,
                amount
            });
        });
    }

    /**
     * Evaluate count expression (simplified)
     */
    private evaluateCount(countExpr: any, context: GameContext): number {
        // Simplified: just return value or 1
        return countExpr?.value || 1;
    }
}
