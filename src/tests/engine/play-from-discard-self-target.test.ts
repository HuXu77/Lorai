import { createDebugGameState } from '../test-utils/debug-state-builder';
import { executePlayCard } from '../../engine/game-actions/play-card-action';
import { Phase } from '../../engine/actions';
import { matchesCardFilter } from '../../engine/abilities/filters';

/**
 * Regression guard for the `play_from_discard` self-target fallback.
 *
 * That fallback exists so a card whose own ability plays it out of the discard
 * (Lilo - Escape Artist: "if this card is in your discard, you may play her")
 * can find itself as a target. It used to apply whenever target resolution came
 * back empty, WITHOUT checking that the card was a legal target of the effect.
 *
 * Metamorphosis is an Action whose effect is filtered to `cardType: 'character'`.
 * With no character in the discard it resolved to nothing, fell back to playing
 * *itself*, which re-ran its own effect, which resolved to nothing... It looped
 * 2,215 times and exhausted the 2 GB worker heap. Because vitest's forks pool
 * reports an OOM as a bare "Worker exited unexpectedly", this surfaced only as a
 * silent 1-error run that quietly dropped 7-26 tests from every full run.
 *
 * These tests drive `executePlayCard` — the same path the loop occurred on.
 * They must terminate: a hang or OOM here IS the regression.
 */
describe('play_from_discard — self-target fallback', () => {

    async function playFromHand(opts: { discard: string[]; play?: string[] }) {
        const { game, turnManager, p1Id } = await createDebugGameState({
            player1: { hand: ['Metamorphosis'], discard: opts.discard, play: opts.play, ink: 15 },
            player2: { play: ['Stitch - Rock Star'], ink: 5 }
        });

        game.state.phase = Phase.Main;
        const player = game.getPlayer(p1Id)!;

        turnManager.registerChoiceHandler(p1Id, async (choice: any) => ({
            requestId: choice.id,
            playerId: p1Id,
            selectedIds: choice.options?.[0]?.id ? [choice.options[0].id] : [],
            timestamp: Date.now()
        }));

        const metamorphosis = player.hand[0];
        await executePlayCard(turnManager, player, metamorphosis.instanceId);

        return { player, metamorphosisId: metamorphosis.instanceId };
    }

    it('does not replay itself when no legal target is in the discard', async () => {
        const { player, metamorphosisId } = await playFromHand({ discard: [] });

        // The Action must resolve exactly once and never enter play.
        expect(player.play.filter((c: any) => c.name === 'Metamorphosis')).toHaveLength(0);
        expect(
            player.discard.filter((c: any) => c.instanceId === metamorphosisId)
        ).toHaveLength(1);
    }, 30000);

    it('shifts the chosen character out of the discard (APP-610)', async () => {
        const { player, metamorphosisId } = await playFromHand({
            discard: ['Stitch - Rock Star'],
            play: ['Stitch - New Dog'],
        });

        // The card actually works: the character leaves the discard and enters play.
        expect(player.play.map((c: any) => c.fullName)).toEqual(['Stitch - Rock Star']);
        expect(player.discard.some((c: any) => c.name === 'Stitch')).toBe(false);

        // ...and the Action itself still resolves exactly once and never self-plays.
        expect(player.play.filter((c: any) => c.name === 'Metamorphosis')).toHaveLength(0);
        expect(
            player.discard.filter((c: any) => c.instanceId === metamorphosisId)
        ).toHaveLength(1);
    }, 30000);

    it('keeps the filter check permissive when an effect declares none', () => {
        // Guards the Lilo path: an effect with no filter must still accept the
        // resolving card, otherwise this fix would break legitimate self-play.
        expect(matchesCardFilter({ type: 'Character' }, undefined as any)).toBe(true);
        expect(matchesCardFilter({ type: 'Character' }, { cardType: 'character' })).toBe(true);

        // ...and stays strict for the case that caused the loop.
        expect(matchesCardFilter({ type: 'Action' }, { cardType: 'character' })).toBe(false);
    });
});
