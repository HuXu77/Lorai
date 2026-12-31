/**
 * Combat Module - Challenge and banishment handlers
 * 
 * Extracted from TurnManager to reduce file size and improve modularity.
 * Handles character combat, damage application, and banishment.
 */

export { executeChallenge, canChallenge, isChallengeForbidden } from './challenge';
export {
    checkBanishment, checkMovedDamage, holdBanishmentChecks, releaseBanishmentChecks, banishCard, triggerBanishEffects,
} from './banishment';
export { healCharacter } from './healing';
export { returnCardToHand } from './return-to-hand';
export { banishLethallyDamaged, whileResolving } from './lethal-damage';
export { dealDamage } from './deal-damage';
