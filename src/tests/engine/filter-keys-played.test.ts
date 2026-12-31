import { beforeEach, describe, expect, it } from 'vitest';
import { ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Cards whose filter held a key nothing read, so it matched every card (or none). */
let g: Game;
beforeEach(async () => { g = await Game.start(); });

const OLAF = 'Olaf - Friendly Snowman'; // cost 1, 1/3
const TRITON = 'Triton - The Sea King'; // cost 7, 5/9

/** The cards the last choice let its player pick. */
const offered = () => (g.asked.at(-1)?.options ?? []).filter((o: any) => o.valid !== false).map((o: any) => o.id);
const inPlay = (card: any) => card.zone === ZoneType.Play;

describe('who can be chosen', () => {
    it("I'm Stuck!: only an exerted character", async () => {
        const tired = g.board(OLAF, g.opp, { exerted: true });
        const tired2 = g.board(TRITON, g.opp, { exerted: true });
        g.board(VANILLA, g.opp);
        await g.play("I'm Stuck!");
        expect(offered().sort()).toEqual([tired.instanceId, tired2.instanceId].sort());
    });

    it('Elsa - The Fifth Spirit: only an opposing character', async () => {
        const mine = g.board(OLAF);
        const theirs = g.board(OLAF, g.opp);
        await g.play('Elsa - The Fifth Spirit');
        expect(offered()).not.toContain(mine.instanceId);
        expect(theirs.ready).toBe(false);
        expect(mine.ready).toBe(true);
    });

    it.each([
        ['Brawl', TRITON, OLAF],
        ['Last Stand', OLAF, undefined],
    ])('%s: no other character', async (action, safe, legal) => {
        const spared = g.board(safe, g.opp);
        const hit = legal && g.board(legal, g.opp);
        await g.play(action, spared).catch(() => undefined);
        expect(inPlay(spared)).toBe(true);
        if (hit) {
            await g.play(action);
            expect(inPlay(hit)).toBe(false);
        }
    });

    it('Last Stand: a character who was challenged this turn', async () => {
        const target = g.board(TRITON, g.opp, { exerted: true });
        g.board(OLAF, g.opp);
        await g.challenge(g.board(TRITON), target);
        await g.play('Last Stand');
        expect(inPlay(target)).toBe(false);
    });

    it('Kuzco - Bored Royal: an item or location too, but nothing that costs more than 2', async () => {
        const item = g.board('Dinglehopper', g.opp);
        const location = g.board('Never Land - Mermaid Lagoon', g.opp);
        const big = g.board(TRITON, g.opp);
        await g.play('Kuzco - Bored Royal');
        const ids = g.asked.flatMap(c => (c.options ?? []).filter((o: any) => o.valid !== false).map((o: any) => o.id));
        expect(ids).toEqual(expect.arrayContaining([item.instanceId, location.instanceId]));
        expect(ids).not.toContain(big.instanceId);
    });

    it('The Leviathan: any number of opposing characters while their ¤ adds up to 10 or less', async () => {
        const [a, b] = [g.board(TRITON, g.opp), g.board(TRITON, g.opp)];
        const small = g.board(OLAF, g.opp);
        const mine = g.board(OLAF);
        await g.play('Brawl', small);
        await g.play('Brawl', mine);
        const third = g.board(OLAF, g.opp);
        g.answer = c => c.options?.some((o: any) => o.id === a.instanceId) ? [a.instanceId]
            : c.options?.some((o: any) => o.id === b.instanceId) ? [b.instanceId] : undefined;
        await g.play('The Leviathan - Guardian of Atlantis');
        expect([a, b, third].map(inPlay)).toEqual([false, false, true]); // 5 + 5, so 1 more is too much
    });

    it('Wreck-It Ralph - Big Lug: a Racer character card', async () => {
        const racer = g.add(g.me, 'Vanellope von Schweetz - Sugar Rush Champ', ZoneType.Discard);
        const other = g.add(g.me, OLAF, ZoneType.Discard);
        await g.play('Wreck-It Ralph - Big Lug');
        expect(racer.zone).toBe(ZoneType.Hand);
        expect(other.zone).toBe(ZoneType.Discard);
        expect(g.me.lore).toBe(1);
    });
});

describe('who is affected', () => {
    it('Sand Wave: exerted characters only', async () => {
        const tired = g.board(OLAF, g.opp, { exerted: true });
        const ready = g.board(OLAF, g.opp);
        await g.play('Sand Wave');
        expect([tired.zone, ready.zone]).toEqual([ZoneType.Hand, ZoneType.Play]);
    });

    it('Hakuna Matata: your characters only', async () => {
        const mine = g.board(TRITON, g.me, { damage: 3 });
        const theirs = g.board(TRITON, g.opp, { damage: 3 });
        await g.play('Hakuna Matata');
        expect([mine.damage, theirs.damage]).toEqual([0, 3]);
    });

    it('Riptide: opposing characters, items and locations with cost 2 or less', async () => {
        const gone = [OLAF, 'Dinglehopper', 'Never Land - Mermaid Lagoon'].map(n => g.board(n, g.opp));
        const stays = [g.board(TRITON, g.opp), g.board(OLAF)];
        await g.play('Riptide');
        expect(gone.map(inPlay)).toEqual([false, false, false]);
        expect(stays.map(inPlay)).toEqual([true, true]);
    });

    it('Windstorm: locations too', async () => {
        const location = g.board('Never Land - Mermaid Lagoon', g.opp);
        const character = g.board(TRITON, g.opp);
        await g.play('Windstorm');
        expect([location.damage, character.damage]).toEqual([1, 1]);
    });

    it('Simba - Pride Protector readies the others at the end of the turn', async () => {
        g.board('Simba - Pride Protector', g.me, { exerted: true });
        const other = g.board(OLAF, g.me, { exerted: true });
        await g.pass();
        expect(other.ready).toBe(true);
    });

    it('Sardine Can: exerted characters gain Ward', () => {
        const [tired, ready] = [g.board(OLAF, g.me, { exerted: true }), g.board(OLAF)];
        g.board('Sardine Can');
        const ward = (c: any) => g.h.turnManager.abilitySystem.hasKeyword(c, 'Ward');
        expect([ward(tired), ward(ready)]).toEqual([true, false]);
    });

    it("Peter Pan's Dagger: the character with Evasive, even the only one", () => {
        const evasive = g.board('Elsa - The Fifth Spirit');
        const plain = g.board(OLAF);
        g.board("Peter Pan's Dagger");
        const strength = (c: any) => g.h.turnManager.abilitySystem.getModifiedStat(c, 'strength');
        expect([strength(evasive), strength(plain)]).toEqual([3, 1]);
    });
});

describe('what a trigger listens for', () => {
    it('The Bayou: characters who quest there, not elsewhere', async () => {
        const bayou = g.board('The Bayou - Mysterious Swamp');
        const [here, elsewhere] = [g.board(OLAF), g.board(OLAF)];
        await g.move(here, bayou);
        const deck = g.me.deck.length;
        await g.quest(elsewhere);
        expect(g.me.deck.length).toBe(deck);
        await g.quest(here);
        expect(g.me.deck.length).toBe(deck - 1);
    });

    it('Pete - Pirate Scoundrel: your action that is not a song', async () => {
        g.board('Pete - Pirate Scoundrel');
        const item = g.board('Dinglehopper', g.opp);
        await g.play('Hakuna Matata');
        expect(inPlay(item)).toBe(true);
        await g.play('Sand Wave');
        expect(inPlay(item)).toBe(false);
    });

    it('Weight Set: a character with 4 ¤ or more', async () => {
        g.board('Weight Set');
        const deck = g.me.deck.length;
        await g.play(OLAF);
        expect(g.me.deck.length).toBe(deck);
        await g.play(TRITON);
        expect(g.me.deck.length).toBe(deck - 1);
    });

    it('Minnie Mouse - Wide-Eyed Diver: the second action, not the first or the third', async () => {
        const minnie = g.board('Minnie Mouse - Wide-Eyed Diver');
        const lore = () => g.h.turnManager.abilitySystem.getModifiedStat(minnie, 'lore');
        const seen = [lore()];
        for (let i = 0; i < 3; i++) {
            await g.play('Hakuna Matata');
            seen.push(lore());
        }
        expect(seen.map(n => n - seen[0])).toEqual([0, 0, 2, 2]);
    });

    it('Genie - Wonderful Trickster: every card you play', async () => {
        g.board('Genie - Wonderful Trickster');
        const deck = g.me.deck.length;
        await g.play('Dinglehopper');
        expect(g.me.deck.length).toBe(deck - 1);
    });

    it('Sneezy - Very Allergic: Seven Dwarfs characters only', async () => {
        g.board('Sneezy - Very Allergic');
        await g.play(OLAF);
        expect(g.asked).toHaveLength(0);
        await g.play('Doc - Leader of the Seven Dwarfs');
        expect(g.asked.length).toBeGreaterThan(0);
    });

    it('Hiro Hamada - Future Champion: a Floodborn played on this card', async () => {
        const hiro = g.board('Hiro Hamada - Future Champion');
        const deck = g.me.deck.length;
        await g.play('Simba - Pride Protector'); // Floodborn, but not on Hiro
        expect(g.me.deck.length).toBe(deck);
        await g.play('Hiro Hamada - Armor Designer', undefined, { shiftOnto: hiro });
        expect(g.me.deck.length).toBe(deck - 1);
    });
});

describe('what gets cheaper', () => {
    it('Doc: the next character, not the next item', async () => {
        await g.quest(g.board('Doc - Leader of the Seven Dwarfs'));
        const [item, character] = [g.hand('Dinglehopper'), g.hand(TRITON)];
        expect([g.cost(item), g.cost(character)]).toEqual([1, 6]);
        await g.play(OLAF);
        expect(g.cost(character)).toBe(7);
    });

    it('Winnie the Pooh - Hunny Pirate: the next Pirate', async () => {
        await g.quest(g.board('Winnie the Pooh - Hunny Pirate'));
        expect([g.cost(g.hand(TRITON)), g.cost(g.hand('Mr. Smee - Loyal First Mate'))]).toEqual([7, 2]);
    });

    it('Gaston - Pure Paragon: 2 less for each damaged character', () => {
        g.board(OLAF, g.me, { damage: 1 });
        g.board(OLAF);
        expect(g.cost(g.hand('Gaston - Pure Paragon'))).toBe(7);
    });

    it('LeFou - Bumbler: only himself', () => {
        g.board('Gaston - Pure Paragon');
        g.board('LeFou - Bumbler');
        expect([g.cost(g.hand('LeFou - Bumbler')), g.cost(g.hand(OLAF))]).toEqual([1, 1]);
    });

    it('Belle - Always Reading: only a shift onto her', async () => {
        const belle = g.board('Belle - Always Reading');
        const card = g.hand('Belle - Strange but Special');
        expect(g.cost(g.hand(TRITON))).toBe(7);
        const shift = (onto?: any) => g.h.turnManager.abilitySystem.getModifiedShiftCost(card, g.me, 3, onto);
        expect([shift(belle), shift(g.board('Belle - Always Reading'))]).toEqual([2, 2]);
        expect(shift(g.board('Belle - Inventive Engineer'))).toBe(3);
    });

    it('Yokai - Intellectual Schemer: Shift, not an ordinary play', () => {
        g.board('Yokai - Intellectual Schemer');
        const card = g.hand('Simba - Pride Protector');
        expect(g.cost(card)).toBe(5);
        expect(g.h.turnManager.abilitySystem.getModifiedShiftCost(card, g.me, 3)).toBe(2);
    });
});
