import type { GameContext } from '../executor';

/**
 * Base class for effect family handlers
 * Provides common utilities and structure for family-specific implementations
 */
export abstract class BaseFamilyHandler {
    /**
     * The executor is the single owner of target resolution. Every family handler is
     * constructed with it (`new XFamilyHandler(executor)` in `executor.ts`), and
     * `turnManager` is derived from it. Held here so `resolveTargets` has exactly one
     * implementation, shared by every subclass.
     */
    protected executor: any;
    protected turnManager: any;

    constructor(executor: any) {
        this.executor = executor;
        // `executor.turnManager` in production; some tests pass a bare turnManager mock.
        this.turnManager = executor?.turnManager ?? executor;
    }

    /**
     * Execute an effect within this family
     * Each family handler implements this to handle its specific effect types
     */
    abstract execute(effect: any, context: GameContext): Promise<void>;

    setTurnManager(turnManager: any) {
        this.turnManager = turnManager;
    }

    /**
     * Resolve targets for an effect.
     *
     * Target resolution has exactly ONE canonical implementation —
     * `EffectExecutor.resolveTargets` (~60 target types). Every family handler delegates
     * here so a target type means the same thing on every path. This method used to carry a
     * second, 4-type reimplementation that fell through to `return []` on anything else — a
     * silent no-op, the exact failure mode the project forbids. That is deleted; if no
     * executor is available to delegate to, we throw loudly rather than resolve nothing.
     */
    protected async resolveTargets(target: any, context: GameContext): Promise<any[]> {
        if (!this.executor?.resolveTargets) {
            throw new Error(
                `[${this.constructor.name}] cannot resolve target type ` +
                `'${target?.type ?? 'undefined'}': no executor.resolveTargets to delegate to. ` +
                `Family handlers must be constructed with the EffectExecutor.`
            );
        }
        return this.executor.resolveTargets(target, context);
    }

    /**
     * The same resolution as another player resolves it: "each player chooses …", "each opponent
     * chooses …". The target the event or the active player supplied was not their choice.
     */
    protected asPlayer(context: GameContext, player: any): GameContext {
        return {
            ...context, player, targets: undefined, payload: undefined,
            eventContext: { ...context.eventContext, targetCard: undefined },
        };
    }

    /**
     * Register a passive effect to the game state
     */
    protected registerPassiveEffect(effect: any, context: GameContext): void {
        if (!this.turnManager.game.state.activeEffects) {
            this.turnManager.game.state.activeEffects = [];
        }

        this.turnManager.addActiveEffect({
            type: effect.type,
            playerId: context.player.id,
            sourceCardId: context.card?.instanceId,
            ...effect
        });
    }

    /**
     * Get opponent player
     */
    protected getOpponent(currentPlayerId: string): any {
        return Object.values(this.turnManager.game.state.players).find(
            (p: any) => p.id !== currentPlayerId
        );
    }
}
