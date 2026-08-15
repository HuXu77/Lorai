import { describe, it, expect } from 'vitest';
import { PreventionFamilyHandler } from '../../engine/abilities/families/prevention-family';

/**
 * Parity guard for the §5 migration of `prevent_next_damage` into the prevention family.
 *
 * The prevention family's `execute()` opens with `if (!player || !card) return;`, but the
 * pre-migration inline executor path had no such guard — `prevent_next_damage` is null-safe
 * (its body uses `context.card?.instanceId || 'unknown'` fallbacks) and applied the damage
 * shield even with no source card. Migrating it behind the blanket guard silently changed that.
 *
 * This test pins BOTH halves: prevent_next_damage still fires with no card/player, and the guard
 * still protects the card.instanceId-dependent cases.
 */
describe('prevent_next_damage parity (§5 migration)', () => {
    function handlerWith(target: any) {
        const stubExecutor: any = {
            turnManager: { logger: { info() {}, warn() {} } },
            resolveTargets: async () => [target],
        };
        return new PreventionFamilyHandler(stubExecutor);
    }

    it('applies the damage shield even when context has no source card/player', async () => {
        const target: any = { name: 'Victim', instanceId: 't1' };
        const handler = handlerWith(target);

        // Both player and card undefined — exactly the path the family guard used to block.
        await handler.execute(
            { type: 'prevent_next_damage', target: { type: 'self' }, amount: 2 } as any,
            { player: undefined, card: undefined } as any
        );

        expect(target.damageShields).toHaveLength(1);
        expect(target.damageShields[0]).toMatchObject({
            amount: 2,
            usage: 'next_time',
            sourceId: 'unknown',
            sourcePlayerId: 'unknown',
        });
    });

    it('still guards the card-dependent cases when context has no card (no crash, no effect)', async () => {
        const target: any = { name: 'Victim', instanceId: 't1' };
        const handler = handlerWith(target);

        // prevent_discard reads card.instanceId; the guard must still short-circuit it safely.
        await expect(
            handler.execute(
                { type: 'prevent_discard', target: { type: 'self' } } as any,
                { player: undefined, card: undefined } as any
            )
        ).resolves.toBeUndefined();
    });
});
