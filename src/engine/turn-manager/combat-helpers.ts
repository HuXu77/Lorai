/**
 * Combat Helpers
 * 
 * Pure functions for combat validation and calculations.
 * Uses loose typing for runtime card state compatibility.
 */

export interface CombatResult {
    attackerDamageDealt: number;
    defenderDamageDealt: number;
    attackerBanished: boolean;
    defenderBanished: boolean;
}

/**
 * Calculate combat damage between two cards
 */
export function calculateCombatDamage(
    attacker: any,
    defender: any,
    attackerChallengerBonus: number = 0
): CombatResult {
    // Get effective stats (currentX takes precedence over base X)
    const attackerStrength = (attacker.currentStrength ?? attacker.strength ?? 0) + attackerChallengerBonus;
    const defenderStrength = defender.currentStrength ?? defender.strength ?? 0;

    const attackerWillpower = attacker.currentWillpower ?? attacker.willpower ?? 0;
    const defenderWillpower = defender.currentWillpower ?? defender.willpower ?? 0;

    // Damage happens simultaneously
    const damageToDefender = attackerStrength;
    const damageToAttacker = defenderStrength;

    // Check for banishment (total damage >= willpower)
    const attackerTotalDamage = (attacker.damage || 0) + damageToAttacker;
    const defenderTotalDamage = (defender.damage || 0) + damageToDefender;

    return {
        attackerDamageDealt: damageToDefender,
        defenderDamageDealt: damageToAttacker,
        attackerBanished: attackerTotalDamage >= attackerWillpower,
        defenderBanished: defenderTotalDamage >= defenderWillpower
    };
}

/**
 * Apply Resist keyword damage reduction
 */
export function applyResist(damage: number, resistValue: number): number {
    return Math.max(0, damage - resistValue);
}
