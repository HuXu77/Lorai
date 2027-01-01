import { TestHarness } from '../../engine-test-utils';
import { ActionType, CardInstance, ZoneType } from '../../../engine/models';

export const VANILLA = 'Mickey Mouse - Brave Little Tailor';

/** A two-player game driven only through real player actions. "me" is Player 1 and goes first. */
export class Game {
    h = new TestHarness();
    /** Pick the option whose id is listed here when a choice offers it, else the first valid one. */
    prefer = new Set<string>();
    /** Every choice that was offered, and a way to answer one with other ids ([] declines). */
    asked: any[] = [];
    answer?: (choice: any) => string[] | undefined;

    static async start(): Promise<Game> {
        const g = new Game();
        await g.h.initialize();
        for (const p of [g.me, g.opp]) {
            for (let i = 0; i < 20; i++) g.add(p, VANILLA, ZoneType.Deck);
            g.h.setInk(p.id, 30);
        }
        g.h.turnManager.registerChoiceHandler(g.me.id, g.choose);
        g.h.turnManager.registerChoiceHandler(g.opp.id, g.choose);
        return g;
    }

    get me(): any { return this.h.getPlayer(this.h.p1Id); }
    get opp(): any { return this.h.getPlayer(this.h.p2Id); }
    get active(): any { return this.h.getPlayer(this.h.game.state.turnPlayerId); }

    private choose = async (choice: any) => {
        this.asked.push(choice);
        const answer = this.answer?.(choice);
        if (answer) return { requestId: choice.id, playerId: choice.playerId, selectedIds: answer, timestamp: Date.now() } as any;
        const options = (choice.options ?? []).filter((o: any) => o.valid !== false);
        const picked = options.filter((o: any) => this.prefer.has(o.id));
        const wanted = picked.length ? picked : options;
        const ids = wanted.length ? wanted.slice(0, Math.max(1, choice.min ?? 1)).map((o: any) => o.id) : ['yes'];
        return { requestId: choice.id, playerId: choice.playerId, selectedIds: ids, timestamp: Date.now() } as any;
    };

    add(player: any, name: string, zone: ZoneType): CardInstance {
        const data = this.h.getCard(name);
        if (data?.fullName !== name) throw new Error(`No card '${name}'`);
        return player.addCardToZone({ ...data, parsedEffects: undefined }, zone); // so it is parsed now
    }

    hand(name: string, player = this.me) { return this.add(player, name, ZoneType.Hand); }

    /** Put a card on the board as if it had been there since an earlier turn. */
    board(name: string, player = this.me, state: { exerted?: boolean; damage?: number } = {}) {
        const card = this.add(player, name, ZoneType.Play);
        card.turnPlayed = -1;
        card.ready = !state.exerted;
        card.damage = state.damage ?? 0;
        this.h.turnManager.abilitySystem.registerCard(card);
        this.h.turnManager.recalculateEffects();
        return card;
    }

    private async act(action: any): Promise<boolean> {
        const ok = await this.h.turnManager.resolveAction({ playerId: this.active.id, ...action });
        await new Promise(resolve => setTimeout(resolve, 0)); // some banishes are not awaited
        return ok as boolean;
    }

    async play(name: string, target?: CardInstance, opts: { shiftOnto?: CardInstance; singer?: CardInstance } = {}) {
        const card = this.hand(name, this.active);
        if (target) this.prefer.add(target.instanceId);
        const ok = await this.act({
            type: ActionType.PlayCard, cardId: card.instanceId, targetId: target?.instanceId,
            shiftTargetId: opts.shiftOnto?.instanceId, singerId: opts.singer?.instanceId,
        });
        if (target) this.prefer.delete(target.instanceId);
        if (!ok) throw new Error(`Could not play ${name}`);
        return card;
    }

    async quest(card: CardInstance) {
        if (!await this.act({ type: ActionType.Quest, cardId: card.instanceId })) throw new Error(`${card.name} could not quest`);
    }

    async challenge(attacker: CardInstance, target: CardInstance) {
        if (!await this.act({ type: ActionType.Challenge, cardId: attacker.instanceId, targetId: target.instanceId })) {
            throw new Error(`${attacker.name} could not challenge`);
        }
    }

    /** Use a card's activated ability: the first, or the one with this number (from 0). */
    async use(card: CardInstance, target?: CardInstance, payload: any = {}, which = 0) {
        const abilityIndex = card.parsedEffects!.flatMap((e: any, i: number) => e.type === 'activated' ? [i] : [])[which];
        const ok = await this.act({
            type: ActionType.UseAbility, cardId: card.instanceId, abilityIndex, targetId: target?.instanceId, payload,
        });
        if (!ok) throw new Error(`Could not use ${card.name}`);
    }

    async move(character: CardInstance, location: CardInstance) {
        if (!await this.act({ type: ActionType.Move, cardId: character.instanceId, destinationId: location.instanceId })) {
            throw new Error(`${character.name} could not move`);
        }
    }

    async pass() { await this.act({ type: ActionType.PassTurn }); }

    cost(card: CardInstance, player = this.me): number {
        return this.h.turnManager.abilitySystem.getModifiedCost(card, player);
    }
}
