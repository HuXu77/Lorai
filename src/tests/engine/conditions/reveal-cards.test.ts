import { describe, it, expect } from 'vitest';
import { ActionType, CardInstance, ZoneType } from '../../../engine/models';
import { Game, VANILLA } from './turn-history-game';

/**
 * Cards whose effect types nothing handled, so they silently did nothing: "reveal the top card of
 * your deck. If it's X, …. Otherwise, …", "draw until you have the same number", "that many cards".
 * Each is played for real with a card that matches and one that doesn't.
 */

const SONG = 'Friends on the Other Side'; // draws 2
const ACTION = 'Dragon Fire'; // banish chosen character
const ITEM = 'Dinglehopper';
const LOCATION = 'Agrabah - Marketplace';
const DRAGON = 'Sisu - Wise Friend';
const CHEAP = 'Minnie Mouse - Beloved Princess'; // a Princess, cost 2
const COST_5 = 'Virana - Fang Chief'; // a Queen
const COST_6 = 'Mufasa - King of the Pride Lands'; // a King
const BODYGUARD = 'Simba - Protective Cub'; // 2/3

const top = (g: Game, name: string, player = g.me) => g.add(player, name, ZoneType.Deck);
const topOf = (player: any) => player.deck[player.deck.length - 1];
const settle = () => new Promise(resolve => setTimeout(resolve, 10));

/** Answer prompts whose text matches; everything else goes to the game's usual answers. */
function answer(g: Game, prompt: RegExp, ids: (choice: any) => string[]) {
    const usual = (g as any).choose;
    const asked: any[] = [];
    g.h.turnManager.registerChoiceHandler(g.me.id, async (choice: any) => {
        if (!prompt.test(choice.prompt)) return usual(choice);
        asked.push(choice);
        return { requestId: choice.id, playerId: choice.playerId, selectedIds: ids(choice), timestamp: Date.now() } as any;
    });
    return asked;
}

/** Where a revealed card can end up. */
function whereIs(g: Game, card: CardInstance): string {
    if (card.zone !== ZoneType.Deck) return card.zone;
    if (topOf(g.me) === card) return 'top';
    return g.me.deck[0] === card ? 'bottom' : 'inside the deck';
}

type Run = (g: Game) => Promise<unknown>;

/** Put `name` on top of the deck, do `run`, and report where the card went. */
async function reveal(name: string, run: Run, setup?: (g: Game) => void) {
    const g = await Game.start();
    const card = top(g, name);
    setup?.(g);
    await run(g);
    await settle();
    return { g, card, place: whereIs(g, card) };
}
const declineReveal = (g: Game) => { g.prefer.add('no'); };
const declineToPlay = (g: Game) => { answer(g, /for free\?$/, () => ['no']); };

describe('Mulan - Reflecting: "If it\'s a song card, you may play it for free. Otherwise, … top"', () => {
    const quest: Run = g => g.quest(g.board('Mulan - Reflecting'));

    it('plays a song for free', async () => {
        const { g, place } = await reveal(SONG, quest);
        expect(place).toBe(ZoneType.Discard);
        expect(g.me.hand).toHaveLength(2); // the song's own effect
        expect(g.me.inkwell.every((c: any) => c.ready)).toBe(true);
    });

    it('leaves anything else on top, an action that is not a song included', async () => {
        for (const name of [ACTION, CHEAP, ITEM]) {
            const { g, place } = await reveal(name, quest);
            expect(place, name).toBe('top');
            expect(g.me.hand).toHaveLength(0);
        }
    });

    it('leaves a song on top if you decline to reveal or to play it', async () => {
        for (const decline of [declineReveal, declineToPlay]) {
            const { g, place } = await reveal(SONG, quest, decline);
            expect(place).toBe('top');
            expect(g.me.hand).toHaveLength(0);
        }
    });
});

describe('Mufasa - Betrayed Leader: "When this character is banished, …"', () => {
    const banish: Run = async g => {
        const mufasa = g.board('Mufasa - Betrayed Leader');
        await g.play(ACTION, mufasa);
        expect(mufasa.zone).toBe(ZoneType.Discard);
    };

    it('plays a character for free, exerted', async () => {
        const { card, place } = await reveal(CHEAP, banish);
        expect(place).toBe(ZoneType.Play);
        expect(card.ready).toBe(false);
    });

    it('leaves anything else on top', async () => {
        for (const name of [ITEM, SONG, LOCATION]) expect((await reveal(name, banish)).place, name).toBe('top');
        expect((await reveal(CHEAP, banish, declineToPlay)).place).toBe('top');
    });

    it('does nothing when another character is banished', async () => {
        const { place } = await reveal(CHEAP, async g => {
            g.board('Mufasa - Betrayed Leader');
            await g.play(ACTION, g.board(VANILLA));
        });
        expect(place).toBe('top');
    });
});

describe('Oswald - The Lucky Rabbit: "During your turn, whenever a card is put into your inkwell, …"', () => {
    const ink = async (g: Game, player: any) => {
        const card = g.hand(CHEAP, player);
        await g.h.turnManager.resolveAction({ type: ActionType.InkCard, playerId: player.id, cardId: card.instanceId } as any);
        expect(card.zone).toBe(ZoneType.Inkwell);
    };
    const inkMine: Run = async g => {
        g.board('Oswald - The Lucky Rabbit');
        await ink(g, g.me);
    };

    it('plays an item for free, exerted', async () => {
        const { card, place } = await reveal(ITEM, inkMine);
        expect(place).toBe(ZoneType.Play);
        expect(card.ready).toBe(false);
    });

    it('puts anything else on the bottom', async () => {
        for (const name of [CHEAP, SONG, LOCATION]) expect((await reveal(name, inkMine)).place, name).toBe('bottom');
        expect((await reveal(ITEM, inkMine, declineToPlay)).place).toBe('bottom');
    });

    it('leaves the card alone if you decline to reveal it', async () => {
        for (const name of [ITEM, CHEAP]) expect((await reveal(name, inkMine, declineReveal)).place).toBe('top');
    });

    it("does nothing on an opponent's turn", async () => {
        const { place } = await reveal(ITEM, async g => {
            g.board('Oswald - The Lucky Rabbit');
            await g.pass();
            await ink(g, g.opp);
        });
        expect(place).toBe('top');
    });
});

describe('Simba - King in the Making: "Whenever you put a card under this character, …"', () => {
    /** Boost takes the top card, so the revealed one is the second. */
    const boost: Run = async g => {
        const under = top(g, VANILLA);
        const simba = g.board('Simba - King in the Making');
        await g.use(simba);
        await settle();
        expect(simba.meta!.cardsUnder).toEqual([under]);
    };

    it('plays a character for free, exerted', async () => {
        const { card, place } = await reveal(CHEAP, boost);
        expect(place).toBe(ZoneType.Play);
        expect(card.ready).toBe(false);
    });

    it('puts anything else on the bottom', async () => {
        for (const name of [ITEM, SONG]) expect((await reveal(name, boost)).place, name).toBe('bottom');
        expect((await reveal(CHEAP, boost, declineToPlay)).place).toBe('bottom');
        expect((await reveal(ITEM, boost, declineReveal)).place).toBe('top');
    });

    it('does nothing for a card put under another character', async () => {
        const { place } = await reveal(CHEAP, async g => {
            g.board('Simba - King in the Making');
            top(g, VANILLA);
            await g.use(g.board('Flynn Rider - Spectral Scoundrel'));
        });
        expect(place).toBe('top');
    });
});

describe("Chief Bogo - Commanding Officer: \"During an opponent's turn, whenever one of your characters with Bodyguard is banished, …\"", () => {
    /** The opponent's attacker banishes `victim` on their turn. */
    const loseOnTheirTurn = (victim: string): Run => async g => {
        g.board('Chief Bogo - Commanding Officer');
        const card = g.board(victim, g.me, { exerted: true });
        const attacker = g.board(DRAGON, g.opp); // 6/6
        await g.pass();
        await g.challenge(attacker, card);
        expect(card.zone).toBe(ZoneType.Discard);
    };

    it('plays a character with cost 5 or less for free', async () => {
        for (const name of [CHEAP, COST_5]) {
            const { card, place } = await reveal(name, loseOnTheirTurn(BODYGUARD));
            expect(place, name).toBe(ZoneType.Play);
            expect(card.ready).toBe(true);
        }
    });

    it('leaves a more expensive character, or any other card, on top', async () => {
        for (const name of [COST_6, ITEM, SONG]) {
            expect((await reveal(name, loseOnTheirTurn(BODYGUARD))).place, name).toBe('top');
        }
        expect((await reveal(CHEAP, loseOnTheirTurn(BODYGUARD), declineToPlay)).place).toBe('top');
    });

    it('needs a Bodyguard', async () => {
        expect((await reveal(CHEAP, loseOnTheirTurn(CHEAP))).place).toBe('top');
    });

    it('does nothing on your own turn', async () => {
        const { place } = await reveal(CHEAP, async g => {
            g.board('Chief Bogo - Commanding Officer');
            const cub = g.board(BODYGUARD);
            await g.play(ACTION, cub);
            expect(cub.zone).toBe(ZoneType.Discard);
        });
        expect(place).toBe('top');
    });
});

describe('Sisu - Uniting Dragon: "… put it into your hand and repeat this effect"', () => {
    const quest: Run = g => g.quest(g.board('Sisu - Uniting Dragon'));

    it('takes Dragons until it reveals something else, which goes on the top or the bottom', async () => {
        for (const place of ['top', 'bottom']) {
            const g = await Game.start();
            const other = top(g, CHEAP);
            const dragons = [top(g, DRAGON), top(g, DRAGON)];
            const asked = answer(g, /top or bottom/, () => [place]);
            await quest(g);
            await settle();
            expect(new Set(g.me.hand)).toEqual(new Set(dragons));
            expect(whereIs(g, other)).toBe(place);
            expect(asked).toHaveLength(1);
        }
    });

    it('takes nothing when the first card is not a Dragon character', async () => {
        const { g, place } = await reveal('Dragon Fire', quest, g => answer(g, /top or bottom/, () => ['bottom']));
        expect(g.me.hand).toHaveLength(0);
        expect(place).toBe('bottom');
    });

    it('stops when the deck runs out', async () => {
        const { g } = await reveal(DRAGON, quest, g => { g.me.deck.splice(0, g.me.deck.length - 1); });
        expect(g.me.deck).toHaveLength(0);
        expect(g.me.hand).toHaveLength(1);
    });
});

describe('The Sensor Cores: "⟳, 2 ⬡ — Reveal the top card of your deck. …"', () => {
    const declineToTake = (g: Game) => { answer(g, /into your hand\?$/, () => ['no']); };

    it.each([
        ["Queen's Sensor Core", [CHEAP, COST_5], [COST_6, ITEM]], // Princess, Queen / King
        ["King's Sensor Core", ['Hercules - Hero in Training', COST_6], [CHEAP, ITEM]], // Prince, King / Princess
    ])('%s', async (core, matching, other) => {
        const use: Run = async g => {
            const item = g.board(core);
            await g.use(item);
            expect(item.ready).toBe(false);
            expect(g.me.inkwell.filter((c: any) => !c.ready)).toHaveLength(2);
        };
        for (const name of matching) {
            const taken = await reveal(name, use);
            expect(taken.place, name).toBe(ZoneType.Hand);
            expect(taken.g.me.hand).toEqual([taken.card]);
            expect((await reveal(name, use, declineToTake)).place, name).toBe('top');
        }
        for (const name of other) {
            const { g, place } = await reveal(name, use);
            expect(place, name).toBe('top');
            expect(g.me.hand).toHaveLength(0);
        }
    });
});

describe('Pongo - Determined Father: "Once per turn, you may pay 2 ⬡ to reveal …"', () => {
    const use: Run = g => g.use(g.board('Pongo - Determined Father'));

    it('takes a character and puts anything else on the bottom, for 2 ink', async () => {
        for (const [name, expected] of [[CHEAP, ZoneType.Hand], [ITEM, 'bottom']]) {
            const { g, place } = await reveal(name, use);
            expect(place, name).toBe(expected);
            expect(g.me.inkwell.filter((c: any) => !c.ready)).toHaveLength(2);
        }
    });

    it('works once per turn', async () => {
        const g = await Game.start();
        const pongo = g.board('Pongo - Determined Father');
        await g.use(pongo);
        await expect(g.use(pongo)).rejects.toThrow('Could not use');
        expect(g.me.hand).toHaveLength(1);
    });
});

describe('"Draw cards until you have the same number" as chosen opponent', () => {
    /** Hand sizes afterwards. */
    async function hands(mine: number, theirs: number, run: Run, setup?: (g: Game) => void) {
        const g = await Game.start();
        for (let i = 0; i < mine; i++) g.hand(VANILLA);
        for (let i = 0; i < theirs; i++) g.hand(VANILLA, g.opp);
        setup?.(g);
        await run(g);
        await settle();
        return [g.me.hand.length, g.opp.hand.length];
    }

    it.each(['Remember Who You Are', 'Woody & Buzz Lightyear - Best Buddies'])('%s', async name => {
        const play: Run = g => g.play(name);
        expect(await hands(1, 4, play)).toEqual([4, 4]);
        expect(await hands(3, 3, play)).toEqual([3, 3]);
        expect(await hands(5, 2, play)).toEqual([5, 2]);
    });

    it('Clarabelle - Light on Her Hooves, at the end of your turn, if you want to', async () => {
        const pass: Run = async g => {
            g.board('Clarabelle - Light on Her Hooves');
            await g.pass();
        };
        // The opponent has drawn for their turn by the time we look.
        expect(await hands(1, 4, pass)).toEqual([4, 5]);
        expect(await hands(5, 2, pass)).toEqual([5, 3]);
        expect(await hands(1, 4, pass, declineReveal)).toEqual([1, 5]);
    });
});

describe('Desperate Plan', () => {
    it('draws until you have 3 when your hand is empty', async () => {
        const g = await Game.start();
        await g.play('Desperate Plan');
        expect(g.me.hand).toHaveLength(3);
        expect(g.me.discard).toHaveLength(1);
    });

    it('otherwise discards what you choose and draws that many', async () => {
        for (const count of [0, 1, 3]) {
            const g = await Game.start();
            const before = [g.hand(ITEM), g.hand(ITEM), g.hand(ITEM), g.hand(ITEM)];
            const chosen = before.slice(0, count);
            const deck = g.me.deck.length;
            const asked = answer(g, /any number of cards/, () => chosen.map(c => c.instanceId));
            await g.play('Desperate Plan');
            expect(asked.map(c => [c.min, c.max, c.options.length])).toEqual([[0, 4, 4]]);
            expect(chosen.every(c => c.zone === ZoneType.Discard)).toBe(true);
            expect(before.slice(count).every(c => c.zone === ZoneType.Hand)).toBe(true);
            expect(g.me.hand).toHaveLength(4);
            expect(deck - g.me.deck.length).toBe(count);
        }
    });
});

describe('Dinner Bell: "Draw cards equal to the damage on chosen character of yours, then banish them"', () => {
    it('draws the damage, not more, and banishes only the chosen character', async () => {
        for (const damage of [0, 3]) {
            const g = await Game.start();
            const [chosen, other] = [g.board(VANILLA, g.me, { damage }), g.board(VANILLA, g.me, { damage: 1 })];
            await g.use(g.board('Dinner Bell'), chosen);
            await settle();
            expect(g.me.hand).toHaveLength(damage);
            expect(chosen.zone).toBe(ZoneType.Discard);
            expect(other.zone).toBe(ZoneType.Play);
        }
    });

    it("cannot choose an opponent's character", async () => {
        const g = await Game.start();
        const theirs = g.board(VANILLA, g.opp, { damage: 3 });
        await g.use(g.board('Dinner Bell'), theirs);
        await settle();
        expect(g.me.hand).toHaveLength(0);
        expect(theirs.zone).toBe(ZoneType.Play);
    });
});
