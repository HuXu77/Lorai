import { GameStateManager } from '../engine/state';
import { inkDrops } from '../engine/effects/ink-drops';
import { readyInk } from '../engine/game-actions/pay-ink';
import { CardInstance } from '../engine/models';

export function printGameState(game: GameStateManager, p1Id: string, p2Id: string) {
    const p1 = game.getPlayer(p1Id);
    const p2 = game.getPlayer(p2Id);
    const activePlayer = game.state.turnPlayerId === p1Id ? p1 : p2;
    const opponent = game.state.turnPlayerId === p1Id ? p2 : p1;

    // Mimic lorcana_ai style
    // Display Opponent's Board (Top)
    console.log("\n" + "─".repeat(15) + " Opponent's Board " + "─".repeat(15));
    if (opponent.play.length === 0) {
        console.log("  (Empty)");
    } else {
        opponent.play.forEach((c, i) => {
            let state = "[READY]  ";
            if (!c.ready) state = "[EXERTED]";
            else if (c.turnPlayed === game.state.turnCount) state = "[DRYING] ";

            const remainingWp = (c.willpower || 0) - c.damage;
            const stats = `(S:${c.strength}/W:${remainingWp}|L:${c.lore})`;
            console.log(`  ${i}: ${state} ${c.name} ${stats}`);
        });
    }

    // Display Active Player's Board (Bottom)
    console.log("\n" + "─".repeat(16) + " Your Board " + "─".repeat(17));
    if (activePlayer.play.length === 0) {
        console.log("  (Empty)");
    } else {
        activePlayer.play.forEach((c, i) => {
            let state = "[READY]  ";
            if (!c.ready) state = "[EXERTED]";
            else if (c.turnPlayed === game.state.turnCount) state = "[DRYING] ";

            const remainingWp = (c.willpower || 0) - c.damage;
            const stats = `(S:${c.strength}/W:${remainingWp}|L:${c.lore})`;
            // Only show ability if it exists
            const abilityText = c.abilities && c.abilities.length > 0
                ? ` | Ability: ${c.abilities.map(a => a.fullText || a.keyword || a.type).join(', ')}`
                : "";
            console.log(`  ${i}: ${state} ${c.name} ${stats}${abilityText}`);
        });
    }

    // Status Section
    console.log("\n" + "─".repeat(18) + " Status " + "─".repeat(18));
    console.log(`Your Lore: ${activePlayer.lore} | Opponent's Lore: ${opponent.lore}`);
    console.log(`Your Ink: ${readyInk(activePlayer)} available (${activePlayer.inkwell.length} total), ${inkDrops(activePlayer)} ink drops`);
    console.log(`Opponent's Hand Size: ${opponent.hand.length}`);
    console.log("─".repeat(44));

    // Hand Section
    console.log("Your Hand:");
    if (activePlayer.hand.length === 0) {
        console.log("  (Empty)");
    } else {
        // Sort by cost for cleaner display, matching reference
        const sortedHand = [...activePlayer.hand].sort((a, b) => a.cost - b.cost);
        sortedHand.forEach((c, i) => {
            const inkSymbol = c.inkwell ? "💧" : " ";
            const abilities = c.abilities && c.abilities.length > 0
                ? ` - ${c.abilities.map(a => a.fullText || a.keyword || a.type).join(', ')}`
                : "";
            console.log(`  ${i}: ${c.name} (Cost: ${c.cost}) ${inkSymbol}${abilities}`);
        });
    }
    console.log("─".repeat(44));
}
