// @vitest-environment node
/**
 * Plays full games with random decks and random choices, and checks after every action that no
 * card was duplicated, lost or left in the wrong place, that no character or location stayed in play
 * with damage at or above its willpower, that no effect was
 * left on a covered character, that no turn got stuck, that nothing threw, and that no action set off an endless chain of triggers.
 *
 * Everything is seeded, Math.random included, so a failure names the game that reproduces it:
 *   RANDOM_GAMES_SEED=1234 RANDOM_GAMES=1 npx vitest run src/tests/engine/random-games.test.ts
 * Longer run (one process per seed range):
 *   RANDOM_GAMES_SEED=10000 RANDOM_GAMES=1000 npx vitest run src/tests/engine/random-games.test.ts
 * RANDOM_GAMES_TRACE=1 adds the stack of every zone change of the cards involved.
 */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { TestHarness } from '../engine-test-utils';
import { ActionType, ZoneType } from '../../engine/models';
import { shiftedUnder } from '../../engine/cards-under';
import { getValidActions } from '../../engine/ai/valid-actions';
import { GameEvent } from '../../engine/abilities/events';

const GAMES = Number(process.env.RANDOM_GAMES ?? 40);
const FIRST_SEED = Number(process.env.RANDOM_GAMES_SEED ?? 1);
const TRACE = !!process.env.RANDOM_GAMES_TRACE;
const MAX_ACTIONS = 400;
const MAX_ABILITIES_PER_ACTION = 300;
const ZONES = ['deck', 'hand', 'play', 'discard', 'inkwell'] as const;

function seededRandom(seed: number) {
    return () => {
        seed = (seed + 0x6D2B79F5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
}

/** Every place each card is in. Cards under a card in play are in one place: under it. */
function locate(players: any[]): Map<string, string[]> {
    const places = new Map<string, string[]>();
    const add = (card: any, place: string) =>
        places.set(card.instanceId, [...(places.get(card.instanceId) ?? []), place]);
    for (const player of players) {
        for (const zone of ZONES) {
            for (const card of player[zone]) {
                add(card, `${player.id} ${zone}`);
                if (zone !== 'play') continue;
                for (const under of card.meta?.cardsUnder ?? card.cardsUnder ?? []) add(under, `under ${card.fullName}`);
                for (let c = card.meta?.shiftedUnder; c; c = c.meta?.shiftedUnder) add(c, `shifted under ${card.fullName}`);
            }
        }
    }
    return places;
}

function findProblems(players: any[], cards: Map<string, any>): string[] {
    const problems: string[] = [];
    const places = locate(players);
    for (const [id, card] of cards) {
        const found = places.get(id) ?? [];
        if (found.length !== 1) problems.push(`${card.fullName} (${id}) is in ${found.length} places: ${found.join(' + ')}`);
    }
    for (const id of places.keys()) {
        if (!cards.has(id)) problems.push(`card ${id} came from nowhere: ${places.get(id)}`);
    }
    for (const player of players) {
        if (player.inkDrops < 0) problems.push(`${player.id} has ${player.inkDrops} ink drops`);
        for (const zone of ZONES) {
            for (const card of player[zone]) {
                if (zone === 'play' && ['Character', 'Location'].includes(card.type) && card.damage >= card.willpower) {
                    problems.push(`${card.fullName} is in play with ${card.damage} damage and ${card.willpower} willpower`);
                }
                if (card.ownerId !== player.id) problems.push(`${card.fullName} of ${card.ownerId} is in the ${zone} of ${player.id}`);
                if (card.zone !== ZoneType[zone[0].toUpperCase() + zone.slice(1) as keyof typeof ZoneType]) {
                    problems.push(`${card.fullName} is in ${zone} but its zone says ${card.zone}`);
                }
            }
        }
    }
    return problems;
}

/** An effect with a duration goes along to the character shifted onto the one it was on. */
function findLeftBehind(players: any[], activeEffects: any[]): string[] {
    const covered = new Map(players.flatMap(player => player.play.flatMap(shiftedUnder)).map((card: any) => [card.instanceId, card.fullName]));
    return activeEffects.filter(effect => !['while_active', 'while_condition'].includes(effect.duration))
        .flatMap(effect => [effect.targetCardId, ...(effect.targetCardIds ?? [])].filter(id => covered.has(id))
            .map(id => `${effect.type} (${effect.duration}) is still on ${covered.get(id)}, which is covered`));
}

/** Remember the stack of every write to a zone array, by card. */
function traceZones(players: any[], history: Map<string, string[]>) {
    for (const player of players) {
        for (const zone of ZONES) {
            const watch = (array: any[]) => new Proxy(array, {
                set(target, key, value) {
                    if (value?.instanceId && !target.includes(value)) {
                        const stack = new Error().stack!.split('\n').slice(2)
                            .filter(line => line.includes('/engine/') && !line.includes('.test.'))
                            .map(line => line.trim().replace(/\(?\/.*\/src\//, '').replace(')', '')).slice(0, 14);
                        history.set(value.instanceId, [...(history.get(value.instanceId) ?? []), `${player.id} ${zone}\n      ${stack.join('\n      ')}`]);
                    }
                    return Reflect.set(target, key, value);
                },
            });
            let current = watch(player[zone]);
            Object.defineProperty(player, zone, { enumerable: true, get: () => current, set: v => { current = watch(v); } });
        }
    }
}

async function playGame(seed: number) {
    const random = seededRandom(seed);
    Math.random = random;
    const pick = <T,>(items: T[]) => items[Math.floor(random() * items.length)];
    const harness = new TestHarness();
    await harness.initialize();
    const state: any = harness.game.state;
    const pool = harness.loader.getAllCards().filter(card => card.type);
    const players = [harness.p1Id, harness.p2Id].map(id => harness.getPlayer(id) as any);
    const cards = new Map<string, any>();
    const history = new Map<string, string[]>();
    const problems: string[] = [];

    for (const player of players) {
        const deck: typeof pool = [];
        for (let i = 0; i < 60; i++) {
            // Half of the cards share a name with an earlier one, so that characters get shifted.
            const name = deck.length && random() < 0.5 ? pick(deck).name : undefined;
            const chosen = pick(name ? pool.filter(card => card.name === name) : pool);
            deck.push(chosen);
            const card = player.addCardToZone({ ...chosen, parsedEffects: undefined }, i < 53 ? ZoneType.Deck : ZoneType.Hand);
            cards.set(card.instanceId, card);
        }
        harness.turnManager.registerChoiceHandler(player.id, async (choice: any) => {
            const options = (choice.options ?? []).filter((option: any) => option.valid !== false);
            const count = Math.min(options.length, Math.max(choice.min ?? 1, random() < 0.8 ? 1 : 0));
            const selectedIds: string[] = [];
            while (selectedIds.length < count) {
                selectedIds.push(options.splice(Math.floor(random() * options.length), 1)[0].id);
            }
            return { requestId: choice.id, playerId: choice.playerId, selectedIds, timestamp: Date.now() };
        });
    }
    // Few cards give ink drops, so every fourth game starts with some, to have them paid with.
    if (seed % 4 === 0) for (const player of players) player.inkDrops = 4;
    if (TRACE) traceZones(players, history);

    const abilities: any = harness.turnManager.abilitySystem;
    const executeAbility = abilities.executeAbility.bind(abilities);
    let executed = 0;
    abilities.executeAbility = async (ability: any, card: any, ...rest: any[]) => {
        if (++executed > MAX_ABILITIES_PER_ACTION) {
            if (executed < MAX_ABILITIES_PER_ACTION + 6) problems.push(`endless triggers: ${card.fullName} [${ability.event}] ${ability.rawText}`);
            return; // Breaks the loop, so the run can go on to report it
        }
        return executeAbility(ability, card, ...rest);
    };

    const inked = new Set<any>();
    /** The type of each action that ink drops were removed in. */
    const paidWithDrops: string[] = [];
    const emitEvent = abilities.emitEvent.bind(abilities);
    abilities.emitEvent = (event: any, context: any) => {
        if (event === GameEvent.CARD_INKED) inked.add(context.card);
        if (event === GameEvent.INK_DROPS_REMOVED) paidWithDrops.push(trail[trail.length - 1].split(' ')[0]);
        return emitEvent(event, context);
    };

    const onError = (error: any) => { problems.push(`error: ${error?.stack ?? error}`); };
    process.on('unhandledRejection', onError);
    let actions = 0;
    let finished = false;
    const trail: string[] = [];
    try {
        while (actions < MAX_ACTIONS && problems.length === 0) {
            if (state.winnerId || players.some(player => player.lore >= 20)) { finished = true; break; }
            const playerId = state.turnPlayerId;
            const valid = getValidActions(harness.turnManager, playerId);
            const mayPass = valid.some(action => action.type === ActionType.PassTurn);
            const options = valid
                .filter(action => action.type !== ActionType.PassTurn && action.type !== ActionType.Concede);
            const action: any = options.length && random() < 0.85 ? pick(options) : { type: ActionType.PassTurn, playerId };
            trail.push(`${action.type} ${cards.get(action.cardId)?.fullName ?? ''}`
                + (action.targetId ? ` -> ${cards.get(action.targetId)?.fullName ?? action.targetId}` : ''));
            actions++;
            executed = 0;
            inked.clear();
            const inkwells = new Set(players.flatMap(player => [...player.inkwell]));
            let settled = false;
            let done: boolean | void = false;
            harness.turnManager.resolveAction(action).then(ok => { done = ok; }).catch(onError).finally(() => { settled = true; });
            harness.turnManager.resolveAction({ type: ActionType.PassTurn, playerId })
                .then(ok => { if (ok) problems.push(`a second action was taken during ${trail[trail.length - 1]}`); }).catch(onError);
            // The engine uses no timers, so everything an action sets off, awaited or not, is over
            // once the microtasks have run.
            for (let i = 0; i < 3 || (!settled && i < 100); i++) await new Promise(resolve => setImmediate(resolve));
            if (!settled) problems.push(`action never finished: ${trail[trail.length - 1]}`);
            // What is offered works. Nobody may get stuck: a turn that can't end yet offers something to quest or challenge with.
            const accepted = action.type === ActionType.PassTurn ? mayPass : true;
            if (settled && done !== accepted) {
                problems.push(`${trail[trail.length - 1]} was ${done ? 'accepted' : 'refused'}`);
            }
            if (!mayPass && !options.some(option => [ActionType.Quest, ActionType.Challenge].includes(option.type))) {
                problems.push(`stuck: the turn can't end and there is nothing to do about it`);
            }
            if (!state.winnerId && state.phase !== 'Main') problems.push(`${trail[trail.length - 1]} ended in the ${state.phase} phase`);
            for (const card of players.flatMap(player => [...player.inkwell])) {
                if (!inkwells.has(card) && !inked.has(card)) problems.push(`${card.fullName} was put into an inkwell unannounced`);
            }
            problems.push(...findProblems(players, cards), ...findLeftBehind(players, state.activeEffects));
        }
    } catch (error) {
        onError(error);
    } finally {
        process.off('unhandledRejection', onError);
    }
    if (TRACE) {
        for (const [id, moves] of history) {
            if (problems.some(problem => problem.includes(id))) problems.push(`moves of ${cards.get(id)?.fullName}:\n    ${moves.slice(-4).join('\n    ')}`);
        }
    }
    return { seed, actions, finished, problems, paidWithDrops, trail: trail.slice(-3) };
}

// Replaced by hand: a vi.spyOn mock keeps the arguments of every call, which fills the memory here.
const originals = { console: { ...console }, random: Math.random };
beforeEach(() => {
    for (const level of ['log', 'warn', 'info', 'debug', 'error'] as const) console[level] = () => {};
});
afterEach(() => {
    Object.assign(console, originals.console);
    Math.random = originals.random;
});

it(`plays ${GAMES} random games without duplicating or losing a card`, async () => {
    const failures: string[] = [];
    let actions = 0, finished = 0, gamesWithDrops = 0;
    const paidWithDrops: Record<string, number> = {};
    for (let seed = FIRST_SEED; seed < FIRST_SEED + GAMES; seed++) {
        const game = await playGame(seed);
        actions += game.actions;
        if (game.finished) finished++;
        if (game.paidWithDrops.length) gamesWithDrops++;
        for (const type of game.paidWithDrops) paidWithDrops[type] = (paidWithDrops[type] ?? 0) + 1;
        if (game.problems.length) {
            failures.push(`game ${seed}, action ${game.actions} (${game.trail.join(' | ')}):\n  ${game.problems.join('\n  ')}`);
        }
    }
    process.stdout.write(`random games: ${GAMES} from seed ${FIRST_SEED}, ${finished} finished, ${actions} actions, ${failures.length} failed, ${gamesWithDrops} paid with ink drops ${JSON.stringify(paidWithDrops)}\n`);
    expect(failures.join('\n')).toBe('');
    // Guards against a simulation that quietly stops playing.
    expect(finished).toBeGreaterThan(GAMES * 0.8);
    if (GAMES >= 40) expect(gamesWithDrops).toBeGreaterThan(0);
}, 15_000 + GAMES * 1000);
