import { BaseFamilyHandler } from './base-family-handler';
import type { GameContext } from '../executor';
import { checkMovedDamage } from '../../combat';
import { recordDamage } from '../../conditions';

/**
 * "Put 1 damage counter on chosen character." This is not dealing damage: Resist does not reduce it
 * and nothing that triggers on dealt damage sees it. It can be lethal.
 */
export class DamageCounterFamilyHandler extends BaseFamilyHandler {
    async execute(effect: any, context: GameContext): Promise<void> {
        switch (effect.type) {
            case 'put_damage_counter': {
                const targets = await this.resolveTargets(effect.target, context);
                for (const card of targets) {
                    card.damage = (card.damage ?? 0) + effect.amount;
                    recordDamage(this.turnManager, card, effect.amount);
                    this.turnManager.logger.info(`Put ${effect.amount} damage counter(s) on ${card.fullName || card.name}`);
                }
                for (const card of targets) await checkMovedDamage(this.turnManager, card, context);
                break;
            }
        }
    }
}
