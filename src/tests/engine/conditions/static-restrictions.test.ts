import { describe, it, expect, beforeEach } from 'vitest';
import { ZoneType, ActionType } from '../../../engine/models';
import { Game, VANILLA } from './turn-history-game';

/** Roadmap 2.11: static restrictions apply while their condition holds, and only then. */

/** No abilities at all (VANILLA has Evasive, so only some characters may challenge it). */
const PLAIN = 'Maui - Demigod';
const VILLAIN = 'Maleficent - Sorceress';
const PIRATE = 'Captain Hook - Forceful Duelist';
let g: Game;
beforeEach(async () => { g = await Game.start(); });

const succeeds = (action: Promise<unknown>) => action.then(() => true, () => false);
const offered = (type: ActionType, player: any) =>
    g.h.turnManager.getValidActions(player.id).filter((a: any) => a.type === type);

/** Try it for real, and check the bot/UI's list of legal actions gives the same answer. */
async function canQuest(card: any) {
    const listed = offered(ActionType.Quest, g.active).some((a: any) => a.cardId === card.instanceId);
    const did = await succeeds(g.quest(card));
    expect(listed).toBe(did);
    return did;
}
async function canChallenge(attacker: any, target: any) {
    const allowed = g.h.turnManager.canChallenge(attacker, target);
    const did = await succeeds(g.challenge(attacker, target));
    if (target.type === 'Character') expect(allowed).toBe(did); // canChallenge refuses every ready location
    return did;
}

describe("can't quest", () => {
    it.each([[true, false], [false, true]])('Mother Gothel - Selfish Manipulator exerted: %s', async (exerted, quests) => {
        g.board('Mother Gothel - Selfish Manipulator', g.opp, { exerted });
        expect(await canQuest(g.board(VANILLA))).toBe(quests);
    });

    it('Mother Gothel does not stop her own side', async () => {
        g.board('Mother Gothel - Selfish Manipulator', g.me, { exerted: true });
        expect(await canQuest(g.board(VANILLA))).toBe(true);
    });

    it.each([[true, PIRATE, false], [false, PIRATE, true], [true, VANILLA, true]])(
        'Captain Hook - Underhanded exerted: %s, against %s', async (exerted, name, quests) => {
            g.board('Captain Hook - Underhanded', g.opp, { exerted });
            expect(await canQuest(g.board(name))).toBe(quests);
        });

    it.each([[false, false], [true, true]])('Bashful - Hopeless Romantic with another Seven Dwarfs: %s', async (dwarf, quests) => {
        const bashful = g.board('Bashful - Hopeless Romantic');
        if (dwarf) g.board('Doc - Leader of the Seven Dwarfs');
        expect(await canQuest(bashful)).toBe(quests);
    });

    it.each([[false, false], [true, true]])('Monterey Jack - Hypnotized by Cheese with a 4 willpower character: %s', async (tough, quests) => {
        const jack = g.board('Monterey Jack - Hypnotized by Cheese');
        if (tough) g.board(VANILLA);
        expect(await canQuest(jack)).toBe(quests);
    });

    it.each([[false, false], [true, true]])('Willie the Giant with a card put under him this turn: %s', async (boosted, quests) => {
        const willie = g.board('Willie the Giant - Ghost of Christmas Present');
        const target = g.board(PLAIN, g.opp, { exerted: true });
        if (boosted) await g.use(willie);
        else expect(await canChallenge(willie, target)).toBe(false);
        expect(await canQuest(willie)).toBe(quests);
    });

    it('RC - Remote-Controlled Car: an "unless you pay" we cannot offer does not lock him', async () => {
        expect(await canQuest(g.board('RC - Remote-Controlled Car'))).toBe(true);
    });

    it('Hans - Brazen Manipulator: only Kings and Queens', async () => {
        g.board('Hans - Brazen Manipulator', g.opp);
        expect(await canQuest(g.board('King Louie - Jungle VIP'))).toBe(false);
        expect(await canQuest(g.board(VANILLA))).toBe(true);
    });
});

describe("can't challenge", () => {
    it.each([[false, false], [true, true]])('Moana - Self-Taught Sailor with a Captain: %s', async (captain, challenges) => {
        const moana = g.board('Moana - Self-Taught Sailor');
        const target = g.board(PLAIN, g.opp, { exerted: true });
        if (captain) g.board(PIRATE);
        expect(await canChallenge(moana, target)).toBe(challenges);
    });

    it.each([[false, false], [true, true]])('Treasure Guardian - Protector of the Cave at a location: %s', async (there, acts) => {
        const guardian = g.board('Treasure Guardian - Protector of the Cave');
        const target = g.board(PLAIN, g.opp, { exerted: true });
        if (there) guardian.locationId = g.board('Never Land - Mermaid Lagoon').instanceId;
        expect(await canQuest(guardian)).toBe(acts);
        guardian.ready = true;
        expect(await canChallenge(guardian, target)).toBe(acts);
    });
});

describe("can't be challenged", () => {
    const attack = async (target: any) => canChallenge(g.board(VANILLA), target);
    const mine = (name: string, state = { exerted: true }) => g.board(name, g.opp, state);

    it.each([[false, true], [true, false]])('Nick Wilde - Sly Fox with an item: %s', async (item, challenged) => {
        const nick = mine('Nick Wilde - Sly Fox');
        if (item) g.board('Dinglehopper', g.opp);
        expect(await attack(nick)).toBe(challenged);
    });

    it.each([[false, true], [true, false]])('Iago - Out of Reach with another character exerted: %s', async (exerted, challenged) => {
        const iago = mine('Iago - Out of Reach');
        mine(VANILLA, { exerted });
        expect(await attack(iago)).toBe(challenged);
    });

    it.each([[false, true], [true, false]])('Boo - In Disguise with Sulley exerted: %s', async (exerted, challenged) => {
        const boo = mine('Boo - In Disguise');
        const sulley = mine(VANILLA, { exerted });
        sulley.name = 'Sulley';
        expect(await attack(boo)).toBe(challenged);
    });

    it.each([[false, true], [true, false]])('Diablo - Stone Servant exerted: %s, protects a Villain', async (exerted, challenged) => {
        mine('Diablo - Stone Servant', { exerted });
        expect(await attack(mine(VANILLA))).toBe(true);
        expect(await attack(mine(VILLAIN))).toBe(challenged);
    });

    it.each([[false, true], [true, false]])('Kenai - Big Brother exerted: %s, protects Koda', async (exerted, challenged) => {
        mine('Kenai - Big Brother', { exerted });
        expect(await attack(mine('Koda - Talkative Cub'))).toBe(challenged);
    });

    it.each([[true, true, false], [true, false, true], [false, true, true]])(
        'Panic - Immortal Sidekick exerted: %s, with Pain: %s', async (exerted, pain, challenged) => {
            mine('Panic - Immortal Sidekick', { exerted });
            if (pain) mine('Pain - Underworld Imp', { exerted: false });
            expect(await attack(mine(VILLAIN))).toBe(challenged);
        });

    it.each([[0, 'small', false], [0, 'big', true], [1, 'small', true]])(
        'Rajah - Royal Protector, %i cards in hand, %s challenger', async (cards, size, challenged) => {
            const rajah = mine('Rajah - Royal Protector');
            g.opp.hand.length = 0;
            if (cards) g.hand(VANILLA, g.opp);
            const attacker = g.board(size === 'small' ? PIRATE : 'Maui - Demigod');
            expect(attacker.cost <= 4).toBe(size === 'small');
            expect(await canChallenge(attacker, rajah)).toBe(challenged);
        });

    it.each([[false, true], [true, false]])("Tiana's Palace: the character is there: %s", async (there, challenged) => {
        const palace = g.board("Tiana's Palace - Jazz Restaurant", g.opp);
        const target = mine(VANILLA);
        if (there) target.locationId = palace.instanceId;
        expect(await attack(target)).toBe(challenged);
        expect(await attack(palace)).toBe(true); // the location itself is not protected
    });

    it.each([[false, true], [true, false]])('Galactic Council Chamber with an Alien here: %s', async (there, challenged) => {
        const chamber = g.board('Galactic Council Chamber - Courtroom', g.opp);
        const alien = g.board('Stitch - New Dog', g.opp);
        if (there) alien.locationId = chamber.instanceId;
        expect(await attack(chamber)).toBe(challenged);
    });

    it.each([[false, true], [true, false]])('The Wall - Border Fortress with an exerted character here: %s', async (exerted, challenged) => {
        const wall = g.board('The Wall - Border Fortress', g.opp);
        const other = g.board('Never Land - Mermaid Lagoon', g.opp);
        mine(VANILLA, { exerted }).locationId = wall.instanceId;
        expect(await attack(other)).toBe(challenged);
        expect(await attack(wall)).toBe(true); // "your OTHER locations"
    });

    it.each([[false, true], [true, false]])("Iago - Raucous Lookout exerted: %s, protects his side's locations", async (exerted, challenged) => {
        const iago = mine('Iago - Raucous Lookout', { exerted });
        iago.parsedEffects = iago.parsedEffects!.filter((e: any) => e.keyword !== 'bodyguard');
        expect(await attack(g.board('Never Land - Mermaid Lagoon', g.opp))).toBe(challenged);
    });

    it.each(['Ed - Hysterical Partygoer', 'King of Hearts - Picky Ruler'])('%s: only damaged challengers are stopped', async name => {
        const target = mine(name);
        expect(await canChallenge(g.board(VANILLA, g.me, { damage: 1 }), target)).toBe(false);
        expect(await attack(target)).toBe(true);
    });
});

describe('can challenge ready characters', () => {
    it.each([[0, true], [1, false]])('Piglet - Sturdy Swordsman with %i cards in hand', async (cards, challenges) => {
        const piglet = g.board('Piglet - Sturdy Swordsman');
        const target = g.board(PLAIN, g.opp);
        g.me.hand.length = 0;
        if (cards) g.hand(VANILLA);
        expect(offered(ActionType.Challenge, g.me).length).toBe(challenges ? 1 : 0);
        expect(await canChallenge(piglet, target)).toBe(challenges);
    });
});

describe('playing cards', () => {
    const plays = (name: string) => succeeds(g.play(name));

    it.each([[4, false], [5, true]])('Mirabel Madrigal - Family Gatherer with %i characters', async (count, played) => {
        for (let i = 0; i < count; i++) g.board(VANILLA);
        expect(await plays('Mirabel Madrigal - Family Gatherer')).toBe(played);
    });

    it.each([[false, false], [true, true]])('Nathaniel Flint after an opposing character took damage: %s', async (damaged, played) => {
        const target = g.board(VANILLA, g.opp);
        if (damaged) g.h.turnManager.applyDamage(g.opp, target, 1);
        expect(await plays('Nathaniel Flint - Notorious Pirate')).toBe(played);
    });

    const CHEAP = 'Friends on the Other Side'; // cost 3
    const DEAR = 'Be Prepared'; // cost 7
    it.each([[true, 0, CHEAP, false], [false, 0, CHEAP, true], [true, 1, CHEAP, true], [true, 0, VANILLA, true]])(
        'Tiana - Celebrating Princess exerted: %s, %i cards in hand, playing %s', async (exerted, cards, name, played) => {
            g.board('Tiana - Celebrating Princess', g.opp, { exerted });
            g.opp.hand.length = 0;
            if (cards) g.hand(VANILLA, g.opp);
            expect(await plays(name)).toBe(played);
        });

    it.each([[0, DEAR, false], [0, CHEAP, true], [1, DEAR, true]])(
        'Gizmoduck - Duckburg Defender, %i cards in hand, playing %s', async (cards, name, played) => {
            g.board('Gizmoduck - Duckburg Defender', g.opp);
            g.opp.hand.length = 0;
            if (cards) g.hand(VANILLA, g.opp);
            expect(await plays(name)).toBe(played);
        });

    it.each([[true, false], [false, true]])('Pete - Space Pirate exerted: %s, stops singing', async (exerted, sang) => {
        g.board('Pete - Space Pirate', g.opp, { exerted });
        const singer = g.board(VANILLA);
        expect(await succeeds(g.play(CHEAP, undefined, { singer }))).toBe(sang);
        expect(singer.ready).toBe(!sang);
    });

    it('Ursula - Sea Witch Queen stops everyone but herself', async () => {
        const ursula = g.board('Ursula - Sea Witch Queen');
        expect(await succeeds(g.play(CHEAP, undefined, { singer: g.board(VANILLA) }))).toBe(false);
        expect(await succeeds(g.play(CHEAP, undefined, { singer: ursula }))).toBe(true);
    });

    it.each([[true, false], [false, true]])('Jiminy Cricket exerted: %s, opposing Rush characters', async (exerted, ready) => {
        g.board('Jiminy Cricket - Level-Headed and Wise', g.opp, { exerted });
        expect((await g.play(PLAIN)).ready).toBe(true);
        expect((await g.play('Zeus - God of Lightning')).ready).toBe(ready); // has Rush
    });
});

describe('ready phase and inkwell', () => {
    it.each([[true, false], [false, true]])('Genie - Main Attraction exerted: %s', async (exerted, readies) => {
        const genie = g.board('Genie - Main Attraction', g.me, { exerted });
        const theirs = g.board(VANILLA, g.opp, { exerted: true });
        await g.pass();
        expect(genie.ready).toBe(!exerted);
        expect(theirs.ready).toBe(readies);
    });

    it("Mor'du - Savage Cursed Prince holds everyone not named Mor'du", async () => {
        const mordu = g.board("Mor'du - Savage Cursed Prince", g.opp, { exerted: true });
        const other = g.board(VANILLA, g.opp, { exerted: true });
        await g.pass();
        expect([mordu.ready, other.ready]).toEqual([true, false]);
    });

    it.each([[true, false], [false, true]])('Daisy Duck - Paranormal Investigator exerted: %s', async (exerted, ready) => {
        g.board('Daisy Duck - Paranormal Investigator', g.opp, { exerted });
        const card = g.hand(VANILLA);
        card.inkwell = true;
        await g.h.turnManager.resolveAction({ type: ActionType.InkCard, playerId: g.me.id, cardId: card.instanceId } as any);
        expect(card.zone).toBe(ZoneType.Inkwell);
        expect(card.ready).toBe(ready);
    });
});

describe('damage and lore', () => {
    it('Chief Bogo - Calling the Shots takes no damage on his own turn only', async () => {
        const bogo = g.board('Chief Bogo - Calling the Shots');
        g.h.turnManager.applyDamage(g.me, bogo, 1);
        expect(bogo.damage).toBe(0);
        await g.pass();
        g.h.turnManager.applyDamage(g.me, bogo, 1);
        expect(bogo.damage).toBe(1);
    });

    it("Hercules - Mighty Leader takes no damage on his own turn", async () => {
        const hercules = g.board('Hercules - Mighty Leader');
        const target = g.board(PLAIN, g.opp, { exerted: true });
        await g.challenge(hercules, target);
        expect([hercules.zone, hercules.damage]).toEqual([ZoneType.Play, 0]);
    });

    it.each([[true, false, 0], [false, false, 2], [true, true, 2]])(
        'Peter Pan - Never Land Prankster exerted: %s, opponent challenged: %s', async (exerted, challenged, lore) => {
            g.board('Peter Pan - Never Land Prankster', g.opp, { exerted });
            const quester = g.board(VANILLA);
            quester.baseLore = quester.lore = 2;
            if (challenged) await g.challenge(g.board(VANILLA), g.board(VANILLA, g.opp, { exerted: true }));
            g.me.lore = 0;
            await g.quest(quester);
            expect(g.me.lore).toBe(lore);
        });

    it('Koda - Talkative Cub: you lose no lore on the opponent’s turn, but do on your own', async () => {
        g.board('Koda - Talkative Cub', g.opp);
        g.opp.lore = 5;
        await g.play("A Pirate's Life");
        expect(g.opp.lore).toBe(5);
        await g.pass();
        g.board('Koda - Talkative Cub', g.opp);
        g.me.lore = 5;
        await g.play("A Pirate's Life");
        expect(g.me.lore).toBe(3);
    });
});
