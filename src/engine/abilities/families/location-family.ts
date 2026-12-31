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
            case 'move_characters':
            case 'free_move_to_location':
                await this.handleMoveToLocation(effect, context);
                break;

            default:
                this.turnManager.logger.warn(`[LocationFamily] Unknown effect type: ${effect.type}`);
        }
    }

    // -- Implementation --

    private async handleMoveToLocation(effect: any, context: GameContext) {
        // "Move <amount> chosen characters …" (Voyage): the count of characters to choose is on the
        // effect (effect.amount), not the chosen_characters target — thread it onto target.count.
        const moveTarget = effect.amount && effect.target?.type === 'chosen_characters'
            ? { ...effect.target, count: effect.amount }
            : effect.target;
        // Resolve characters to move
        const characters = (await this.resolveTargets(moveTarget, context))
            .filter((card: any) => card?.zone === ZoneType.Play); // paying can have banished it
        recordOutcome(context, 'moved', []);
        if (characters.length === 0) return;

        // Resolve Destination
        // Destination might be 'self' (the card with the ability, if it's a location), 
        // or a chosen location.
        let destinationLocation: any = null;

        if (effect.destination === 'self') {
            if (context.card && context.card.type.toLowerCase() === 'location') {
                destinationLocation = context.card;
            } else {
                this.turnManager.logger.warn(`[LocationFamily] destination 'self' invalid: source is not a location`);
                return;
            }
        } else if (effect.destination) {
            const locParams = effect.destination;

            // If destination is a target resolver AST
            if (locParams.type && (locParams.type.includes('chosen') || locParams.type.includes('location'))) {
                const dests = await this.resolveTargets(locParams, context);
                if (dests.length > 0) destinationLocation = dests[0];
            }
        } else if (effect.destinationId) {
            // Find in play
            destinationLocation = context.player.play.find((c: any) => c.instanceId === effect.destinationId);
        }

        // "to a location", "to another location", "to the same location": the player chooses it
        if (!effect.destination?.type && effect.destination !== 'self' && !effect.destinationId) {
            [destinationLocation] = await this.resolveTargets({
                type: 'chosen_location', filter: { mine: true, excludeIds: characters.map((card: any) => card.locationId) },
            } as any, context);
        }

        if (!destinationLocation) {
            this.turnManager.logger.warn(`[LocationFamily] No valid destination location found`);
            return;
        }

        // Perform Move
        for (const char of characters) {
            // Validate: must be character
            if (!char.type || char.type.toLowerCase() !== 'character') {
                continue;
            }
            // Validate: must be in play
            if (char.zone !== ZoneType.Play) {
                continue;
            }

            // Move logic: effects move "for free" unless specified. Route through the one mover
            // so CARD_MOVED_TO_LOCATION fires (location is moveCharacterToLocation's job).
            await moveCharacterToLocation(this.turnManager, char, destinationLocation);
            recordOutcome(context, 'moved', characters);

            this.turnManager.logger.info(`[LocationFamily] Moved ${char.name} to ${destinationLocation.name}`);
        }
    }
}
