import { describe, it, expect } from 'vitest';
import { Game } from './turn-history-game';

/** "While being challenged", "while challenging a …", "unless they're being challenged". */

const PLAIN = 'Triton - The Sea King'; // 5 ¤ / 9 ⛉, no abilities
const NO_STRENGTH = 'Dale - Ready for His Shot'; // 0 ¤ / 4 ⛉

describe('Conditions about the current challenge', () => {
    it.each(['Enchantress - Unexpected Judge', 'Flora - Good Fairy'])('%s gets +2 ¤ only while being challenged', async name => {
        const g = await Game.start();
        const defender = g.board(name, g.opp, { exerted: true });
        const attacker = g.board(PLAIN);
        const printed = defender.strength!;
        await g.challenge(attacker, defender);
        expect(attacker.damage).toBe(printed + 2);

        const own = g.board(name);
        const target = g.board(PLAIN, g.opp, { exerted: true });
        expect(own.strength).toBe(printed);
        await g.challenge(own, target);
        expect(target.damage).toBe(printed);
        expect(own.strength).toBe(printed);
    });

    it('Shenzi gets +2 ¤ only while challenging a damaged character', async () => {
        const g = await Game.start();
        const target = g.board('Hercules - Mighty Leader', g.opp, { exerted: true, damage: 1 });
        await g.challenge(g.board("Shenzi - Scar's Accomplice"), target);
        expect(g.opp.discard).toContain(target);

        const healthy = g.board(PLAIN, g.opp, { exerted: true });
        await g.challenge(g.board("Shenzi - Scar's Accomplice"), healthy);
        expect(healthy.damage).toBe(2);
    });

    it('Captain Amelia protects the others with Resist +1 while she is challenged', async () => {
        const g = await Game.start();
        const amelia = g.board('Captain Amelia - Commander of the Legacy', g.opp, { exerted: true });
        const other = g.board(PLAIN, g.opp);
        const system = g.h.turnManager.abilitySystem;
        expect(system.getModifiedResist(other, g.opp)).toBe(0);
        let during: number | undefined;
        const emit = system.emitEvent.bind(system);
        (system as any).emitEvent = (event: any, context: any) => {
            if (event === 'card_challenged') during = system.getModifiedResist(other, g.opp);
            return emit(event, context);
        };
        await g.challenge(g.board(PLAIN), amelia);
        expect(during).toBe(1);
        expect(system.getModifiedResist(other, g.opp)).toBe(0);
    });

    it('Louie weakens the challenging character, and nobody when he is the one challenging', async () => {
        const g = await Game.start();
        const louie = g.board('Louie - One Cool Duck', g.opp, { exerted: true });
        const attacker = g.board("Shenzi - Scar's Accomplice"); // 2 ¤
        await g.challenge(attacker, louie);
        expect(louie.damage).toBe(1);
        expect(attacker.strength).toBe(2);

        const mine = g.board('Louie - One Cool Duck');
        await g.challenge(mine, g.board(NO_STRENGTH, g.opp, { exerted: true }));
        expect(g.opp.play.find((c: any) => c.fullName === NO_STRENGTH).damage).toBe(2);
    });

    it('Hercules takes no damage from effects, only when he is challenged', async () => {
        const g = await Game.start();
        const hercules = g.board('Hercules - Mighty Leader', g.opp, { exerted: true });
        const hero = g.board('Hercules - Hero in Training', g.opp, { exerted: true });
        const deal = () => g.h.turnManager.applyDamage(g.opp, hercules, 1);
        expect(deal()).toBe(0);
        await g.pass();
        expect(deal()).toBe(0); // On his own player's turn too
        await g.pass();
        hercules.ready = hero.ready = false;

        // Challenged, he takes damage; the other Hero doesn't, unless he is the one challenged
        await g.challenge(g.board("Shenzi - Scar's Accomplice"), hercules);
        expect(hercules.damage).toBe(2);
        expect(g.h.turnManager.applyDamage(g.opp, hero, 1)).toBe(0);
        await g.challenge(g.board('Enchantress - Unexpected Judge'), hero);
        expect(hero.damage).toBe(1);
        hercules.ready = true;
        expect(g.h.turnManager.applyDamage(g.opp, hero, 1)).toBe(1);
    });

    it('Hercules takes no damage while he is the one challenging', async () => {
        const g = await Game.start();
        const hercules = g.board('Hercules - Mighty Leader');
        await g.challenge(hercules, g.board(PLAIN, g.opp, { exerted: true }));
        expect(hercules.damage).toBe(0);
    });

    it('Dale lets his side deal damage with ⛉, without Challenger, on attack and defence', async () => {
        const g = await Game.start();
        g.board(NO_STRENGTH);
        const attacker = g.board('Louie - One Cool Duck'); // 2 ¤, 3 ⛉
        const target = g.board(PLAIN, g.opp, { exerted: true });
        await g.challenge(attacker, target);
        expect(target.damage).toBe(3);

        const defender = g.board("Shenzi - Scar's Accomplice", g.me, { exerted: true }); // 2 ¤, 3 ⛉, Evasive
        const flyer = g.board("Shenzi - Scar's Accomplice", g.opp);
        await g.pass();
        flyer.ready = true;
        defender.ready = false;
        await g.challenge(flyer, defender);
        expect(defender.damage).toBe(2); // The opponent's side still uses ¤
        expect(g.opp.discard).toContain(flyer); // 3 ⛉
    });

    it('Olympus Would Be That Way adds ¤ against a location only, and only this turn', async () => {
        const g = await Game.start();
        const [first, second] = [g.board('Louie - One Cool Duck'), g.board('Louie - One Cool Duck')];
        const location = g.board('Never Land - Mermaid Lagoon', g.opp); // 4 ⛉
        const character = g.board('Tamatoa - Drab Little Crab', g.opp, { exerted: true });
        await g.play('Olympus Would Be That Way');
        expect(first.strength).toBe(2);
        await g.challenge(first, character);
        expect(character.damage).toBe(2);
        await g.challenge(second, location);
        expect(g.opp.discard).toContain(location);

        const next = g.board('Never Land - Mermaid Lagoon', g.opp);
        await g.pass();
        await g.pass();
        await g.challenge(first, next);
        expect(next.damage).toBe(2);
    });
});
