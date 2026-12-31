import { BaseFamilyHandler } from './base-family-handler';
import { GameContext } from '../executor';
import { EffectAST } from '../effect-ast';
import { ZoneType } from '../../models';
import { recordOutcome } from '../../conditions/outcome';
import { moveCharacterToLocation } from '../../game-actions/move-to-location';

export class LocationFamilyHandler extends BaseFamilyHandler {

    constructor(executor: any) {
        super(executor);
    }

    async execute(effect: any, context: GameContext): Promise<void> {
        const player = context.player;
        if (!player) return;

        switch (effect.type) {
            case 'move_to_location':
                await this.handleMoveToLocation(effect, context);
                break;

            default:
                this.turnManager.logger.warn(`[LocationFamily] Unknown effect type: ${effect.type}`);
        }
    }

    // -- Implementation --

    private async handleMoveToLocation(effect: any, context: GameContext) {
        const characters = (await this.resolveTargets(effect.target, context))
            .filter((card: any) => card?.type?.toLowerCase() === 'character' && card.zone === ZoneType.Play); // paying can have banished it
        recordOutcome(context, 'moved', []);
        if (characters.length === 0) return;

        const destination = effect.destinationId ? context.player.play.find((card: any) => card.instanceId === effect.destinationId)
            : effect.destination === 'self' ? context.card : await this.chooseDestination(effect.destination, characters, context);
        const moving = characters.filter((card: any) => card.locationId !== destination?.instanceId);
        if (destination?.type?.toLowerCase() !== 'location' || destination.zone !== ZoneType.Play) return;

        recordOutcome(context, 'moved', moving);
        for (const character of moving) {
            await moveCharacterToLocation(this.turnManager, character, destination);
            this.turnManager.logger.info(`[LocationFamily] Moved ${character.name} to ${destination.name}`);
        }
    }

    /** "To a location", "to another location", "to the same location": the player chooses one, unless `where` says which. */
    private async chooseDestination(where: any, characters: any[], context: GameContext): Promise<any> {
        const { filter, ...target } = where ?? { type: 'chosen_location', filter: { mine: true } };
        const excludeIds = characters.map(card => card.locationId);
        const [location] = await this.resolveTargets(target.type === 'chosen_location' ? { ...target, filter: { ...filter, excludeIds } } : where, context);
        return location;
    }
}
