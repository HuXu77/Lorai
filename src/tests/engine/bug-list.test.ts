import { beforeEach, expect, it } from 'vitest';
import { CardInstance, ZoneType } from '../../engine/models';
import { Game, VANILLA } from './conditions/turn-history-game';

/** Roadmap 2.10: cards that did something else than what is printed on them when played. */

const PLAIN = 'Kashekim - Ancient Ruler'; // 4/3, cost 3
const SMALL = 'Lumiere - Nimble Candelabra'; // 1/1
const LAGOON = 'Never Land - Mermaid Lagoon'; // location, 1 lore
const ITEM = 'Lantern';
const SONG = 'Hakuna Matata';
const DONALD = 'Donald Duck - Perfect Gentleman';

let g: Game;
beforeEach(async () => { g = await Game.start(); g.me.lore = 0; g.opp.lore = 5; });

const decline = () => { g.answer = c => c.options?.some((o: any) => o.id === 'no') ? ['no'] : []; };
/** Take the "yes", and these cards wherever they are offered. */
const accept = (...cards: CardInstance[]) => {
    const ids = ['yes', ...cards.map(c => c.instanceId)];
    g.answer = c => (c.options ?? []).map((o: any) => o.id).filter((id: string) => ids.includes(id));
};
const offered = () => g.asked.flatMap(c => (c.options ?? []).filter((o: any) => o.valid !== false).map((o: any) => o.id));
const lore = () => [g.me.lore, g.opp.lore];
const discard = (name: string) => g.add(g.me, name, ZoneType.Discard);
const at = async (name: string, location: CardInstance) => { const c = g.board(name); await g.move(c, location); return c; };

/** What happens, and what is expected of it. */
const does: [string, () => Promise<unknown>, unknown][] = [
    ['Carl Fredricksen - On the Move draws as many cards as his location has lore', async () => {
        const carl = await at('Carl Fredricksen - On the Move', g.board(LAGOON));
        const before = g.me.hand.length;
        await g.quest(carl);
        return g.me.hand.length - before;
    }, 1],
    ["Most Everyone's Mad Here gains the damage, then banishes", async () => {
        const target = g.board(PLAIN, g.opp); target.damage = 2;
        accept(target);
        await g.play("Most Everyone's Mad Here");
        return [target.zone, g.me.lore];
    }, ['Discard', 2]],
    ['Pocahontas gains the lore of the other exerted character', async () => {
        const other = g.board('Stitch - Rock Star'); other.ready = false;
        const pocahontas = g.board('Pocahontas - Following the Wind');
        accept(other);
        await g.quest(pocahontas);
        return g.me.lore - pocahontas.lore - other.lore;
    }, 0],
    ['Anna gains the lore of a character in the discard, who goes under the deck', async () => {
        const old = discard('Stitch - Rock Star'), anna = g.board('Anna - Soothing Sister');
        accept(old);
        await g.quest(anna);
        return [g.me.lore - anna.lore - old.lore, g.me.deck.indexOf(old)];
    }, [0, 0]],
    ['Red Alert takes a lore if you have a Monster', async () => {
        g.board('Roz - Always Watching');
        const target = g.board(SMALL, g.opp);
        await g.play('Red Alert', target);
        return [target.zone, ...lore()];
    }, ['Discard', 0, 4]],
    ['Red Alert takes no lore without a Monster', async () => {
        const target = g.board(SMALL, g.opp);
        await g.play('Red Alert', target);
        return [target.zone, ...lore()];
    }, ['Discard', 0, 5]],
    ['Thievery', async () => { await g.play('Thievery'); return lore(); }, [1, 4]],
    ['LeFou - Cake Thief', async () => {
        const [lefou, item] = [g.board('LeFou - Cake Thief'), g.board(ITEM)];
        await g.use(lefou, undefined, {});
        return [item.zone, ...lore()];
    }, ['Discard', 1, 4]],
    ['The Thunderquack makes only opposing characters Villains', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        g.board('The Thunderquack');
        return [mine, theirs].map(c => (c.subtypes ?? []).includes('Villain'));
    }, [false, true]],
    ['Chief Bogo - Calling the Shots makes only your other characters Detectives', async () => {
        const [mine, theirs] = [g.board(PLAIN), g.board(PLAIN, g.opp)];
        const bogo = g.board('Chief Bogo - Calling the Shots');
        const own = [...(g.h.getCard('Chief Bogo - Calling the Shots')!.subtypes ?? [])];
        return [[mine, theirs].map(c => (c.subtypes ?? []).includes('Detective')), (bogo.subtypes ?? []).length === own.length];
    }, [[true, false], true]],
    ['Donald Duck - Perfect Gentleman lets each player draw', async () => {
        g.board(DONALD);
        await g.pass();
        accept();
        const before = [g.me.hand.length, g.opp.hand.length];
        await g.pass();
        return [g.me.hand.length - before[0], g.opp.hand.length - before[1]];
    }, [2, 1]],
    ['Donald Duck - Perfect Gentleman: each player may decline', async () => {
        g.board(DONALD);
        await g.pass();
        decline();
        const before = [g.me.hand.length, g.opp.hand.length];
        await g.pass();
        return [g.me.hand.length - before[0], g.opp.hand.length - before[1]];
    }, [1, 0]],
    ['Amethyst Chromicon: each player decides for themselves', async () => {
        const item = g.board('Amethyst Chromicon');
        const before = [g.me.hand.length, g.opp.hand.length];
        g.answer = c => [c.playerId === g.opp.id ? 'yes' : 'no'];
        await g.use(item);
        return [g.me.hand.length - before[0], g.opp.hand.length - before[1]];
    }, [0, 1]],
    ['Support can be given to an opposing character', async () => {
        const support = g.board('Philoctetes - Trainer of Heroes');
        const theirs = g.board(PLAIN, g.opp);
        accept(theirs);
        await g.quest(support);
        return [offered().includes(support.instanceId), theirs.strength];
    }, [false, 7]],
    ['Support cannot be given to an opposing character with Ward', async () => {
        const warded = g.board('Aladdin - Prince Ali', g.opp);
        await g.quest(g.board('Philoctetes - Trainer of Heroes'));
        return offered().includes(warded.instanceId);
    }, false],
    ['Ursula - Deal Maker cannot choose herself', async () => {
        const other = g.board(PLAIN);
        accept(other);
        const ursula = await g.play('Ursula - Deal Maker');
        return [offered().includes(ursula.instanceId), offered().includes(other.instanceId)];
    }, [false, true]],
    ['Goofy - Set for Adventure does not offer a character who is already there', async () => {
        const location = g.board(LAGOON);
        const [there, away] = [await at(PLAIN, location), g.board(SMALL)];
        accept(away);
        const goofy = await at('Goofy - Set for Adventure', location);
        return [there, away, goofy].map(c => offered().includes(c.instanceId)).concat((away as any).locationId === location.instanceId);
    }, [false, true, false, true]],
    ['Dash Parr - Lava Runner can quest the turn he is played', async () => {
        const dash = await g.play('Dash Parr - Lava Runner');
        await g.quest(dash);
        return g.me.lore > 0;
    }, true],
    ['Mirabel Madrigal - Curious Child gains no lore without a song', async () => {
        g.hand(PLAIN);
        accept();
        await g.play('Mirabel Madrigal - Curious Child');
        return g.me.lore;
    }, 0],
    ['Mirabel Madrigal - Curious Child reveals a song, which stays in hand', async () => {
        const song = g.hand(SONG);
        accept(song);
        await g.play('Mirabel Madrigal - Curious Child');
        return [g.me.lore, song.zone];
    }, [1, 'Hand']],
];
it.each(does)('%s', async (_, play, expected) => expect(await play()).toEqual(expected));

/** "You may": the same play once accepted and once declined. */
const may: [string, () => Promise<() => unknown>, unknown, unknown][] = [
    ["Robin's Bow", async () => {
        const [bow, robin] = [g.board("Robin's Bow", g.me, { exerted: true }), g.board('Robin Hood - Unrivaled Archer')];
        await g.quest(robin);
        return () => bow.ready;
    }, true, false],
    ['Motunui - Island Paradise', async () => {
        const target = await at(SMALL, g.board('Motunui - Island Paradise'));
        const answer = g.answer; g.answer = c => c.options?.some((o: any) => o.id === target.instanceId) ? [target.instanceId] : answer!(c);
        await g.play('Dragon Fire', target);
        return () => target.zone;
    }, 'Inkwell', 'Discard'],
    ['Magic Broom - Swift Cleaner', async () => {
        const broom = discard('Magic Broom - Bucket Brigade');
        await g.play('Magic Broom - Swift Cleaner');
        return () => broom.zone;
    }, 'Deck', 'Discard'],
    ['Camilo Madrigal - Family Copycat', async () => {
        const [camilo, other] = [g.board('Camilo Madrigal - Family Copycat'), g.board(PLAIN)];
        if (g.answer!({ options: [{ id: 'yes' }, { id: 'no' }] })![0] === 'yes') accept(other);
        await g.quest(camilo);
        return () => [other.zone, g.me.lore - camilo.lore!];
    }, ['Hand', 1], ['Play', 0]],
    ['Razoul - Menacing Guard', async () => {
        const item = g.board(ITEM, g.opp);
        g.board('Jafar - Keeper of Secrets');
        if (g.answer!({ options: [{ id: 'yes' }, { id: 'no' }] })![0] === 'yes') accept(item);
        await g.play('Razoul - Menacing Guard');
        return () => item.zone;
    }, 'Discard', 'Play'],
    ['The Leviathan - Guardian of Atlantis', async () => {
        const theirs = [g.board(PLAIN, g.opp), g.board(PLAIN, g.opp)];
        const yes = g.answer!({ options: [{ id: 'yes' }, { id: 'no' }] })![0] === 'yes';
        for (let i = 0; i < 2; i++) {
            const mine = g.board(SMALL);
            const answer = g.answer; g.answer = undefined;
            await g.play('Dragon Fire', mine);
            g.answer = answer;
        }
        if (yes) accept(...theirs);
        await g.play('The Leviathan - Guardian of Atlantis');
        return () => theirs.map(c => c.zone);
    }, ['Discard', 'Discard'], ['Play', 'Play']],
];
it.each(may)('%s: you may', async (_, play, yes, no) => {
    accept();
    expect((await play())()).toEqual(yes);
    g = await Game.start(); g.me.lore = 0;
    decline();
    expect((await play())()).toEqual(no);
});
