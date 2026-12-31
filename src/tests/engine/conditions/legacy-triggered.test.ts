import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TestHarness } from '../../engine-test-utils';
import { ActionType } from '../../../engine/models';
import { banishCard } from '../../../engine/combat/banishment';
import { evaluateLegacyCondition } from '../../../engine/conditions/legacy';

/**
 * Triggered abilities whose condition used to be ignored (so they always fired) or refused (so
 * they never did). Each runs the real card through the real engine, unmet and met.
 */
const FILLER = 'Mickey Mouse - Brave Little Tailor';
const PIRATE = 'Captain Hook - Forceful Duelist';

describe('legacy conditions on triggered abilities', () => {
    let h: TestHarness;
    let p1: any;
    let p2: any;

    beforeEach(async () => { await reset(); });

    /** Turn-scoped facts accumulate, so each half of a met/unmet pair gets its own game. */
    async function reset() {
        h = new TestHarness();
        await h.initialize();
        p1 = h.getPlayer(h.p1Id);
        p2 = h.getPlayer(h.p2Id);
        h.setInk(h.p1Id, 20);
        h.setInk(h.p2Id, 20);
        h.setDeck(h.p1Id, Array(10).fill(FILLER));
        h.setDeck(h.p2Id, Array(10).fill(FILLER));
        h.setHand(h.p1Id, []);
        h.setHand(h.p2Id, []);
        await h.setTurn(h.p1Id);
        p1.hand = [];
    }

    const settle = () => new Promise(resolve => setTimeout(resolve, 5));
    const act = async (player: any, type: ActionType, extra: object = {}) => {
        await h.turnManager.resolveAction({ type, playerId: player.id, ...extra } as any);
        await settle();
    };
    const quest = (card: any) => act(p1, ActionType.Quest, { cardId: card.instanceId });
    const passTurn = (player: any) => act(player, ActionType.PassTurn);
    const banish = async (player: any, card: any) => { await banishCard(h.turnManager, player, card); await settle(); };
    const placeAt = (character: any, location: any) => { character.locationId = location.instanceId; };
    const play = async (name: string) => {
        h.setHand(h.p1Id, [...p1.hand, name]);
        const card = p1.hand[p1.hand.length - 1];
        await h.playCard(p1, card);
        await settle();
        return card;
    };

    describe('at the end of your turn', () => {
        // "At the end of your turn, if this character is exerted, choose and discard a card or banish him."
        const MEEKO = 'Meeko - Skittish Scrounger';

        it('self_exerted: only while exerted, and only on your own turn', async () => {
            for (const [exerted, discarded] of [[false, 0], [true, 1]] as const) {
                await reset();
                h.setPlay(h.p1Id, [MEEKO], !exerted);
                h.setHand(h.p1Id, [FILLER, FILLER, FILLER]);
                await passTurn(p1);
                expect(p1.hand.length).toBe(3 - discarded);
            }
            // Meeko is still exerted when the opponent's turn ends; p1 then draws for the turn.
            p1.play[0].ready = false;
            const before = p1.hand.length;
            await passTurn(p2);
            expect(p1.hand.length).toBe(before + 1);
        });

        it('resolves every ability, not just the first', async () => {
            h.setPlay(h.p1Id, [MEEKO, MEEKO], false);
            h.setHand(h.p1Id, [FILLER, FILLER, FILLER]);
            await passTurn(p1);
            expect(p1.hand.length).toBe(1);
        });

        // "if this character is exerted and you don't have a Captain character in play, deal 1 damage to this character"
        it('conditions (plural): Mr. Smee needs both halves', async () => {
            const damage = async (exerted: boolean, withCaptain: boolean) => {
                await reset();
                h.setPlay(h.p1Id, ['Mr. Smee - Bumbling Mate', ...(withCaptain ? [PIRATE] : [])], !exerted);
                await passTurn(p1);
                return p1.play[0].damage;
            };
            expect(h.getCard(PIRATE)!.subtypes).toContain('Captain');
            expect(await damage(false, false)).toBe(0);
            expect(await damage(true, true)).toBe(0);
            expect(await damage(true, false)).toBe(1);
        });

        // "if you didn't put any cards into your inkwell this turn, banish this character"
        it('no_ink_this_turn: Ratigan survives when you inked', async () => {
            for (const inked of [true, false]) {
                await reset();
                h.setPlay(h.p1Id, ['Ratigan - Greedy Genius']);
                h.setHand(h.p1Id, [{ name: FILLER, inkwell: true }]);
                if (inked) await act(p1, ActionType.InkCard, { cardId: p1.hand[0].instanceId });
                await passTurn(p1);
                expect(p1.play.length).toBe(inked ? 1 : 0);
                if (inked) {
                    await passTurn(p2);
                    expect(p1.play.length, 'not on the opponent\'s turn').toBe(1);
                }
            }
        });

        // "if you didn't play a song this turn, banish this character"
        it('not_played_song_this_turn: Golden Harp survives when you played a song', async () => {
            for (const song of [true, false]) {
                await reset();
                h.setPlay(h.p1Id, ['Golden Harp - Enchanter of the Land']);
                if (song) await play('Friends on the Other Side');
                await passTurn(p1);
                expect(p1.play.length).toBe(song ? 1 : 0);
            }
        });

        // "if a character of yours challenged this turn, banish this item"
        it('event_occurred: John Smith\'s Compass is banished only after a challenge', async () => {
            for (const challenged of [false, true]) {
                await reset();
                h.setPlay(h.p1Id, ["John Smith's Compass", FILLER]);
                h.setPlay(h.p2Id, [FILLER], false);
                if (challenged) {
                    await act(p1, ActionType.Challenge, { cardId: p1.play[1].instanceId, targetId: p2.play[0].instanceId });
                }
                await passTurn(p1);
                expect(p1.play.some((c: any) => c.type === 'Item')).toBe(!challenged);
            }
        });
    });

    describe('at the start of your turn', () => {
        const loreFromNextTurn = async (setup: () => void) => {
            await reset();
            setup();
            await passTurn(p1);
            const before = p1.lore;
            await passTurn(p2);
            return p1.lore - before;
        };

        // "if you have a Pirate character here, gain 1 lore" / "if you have a character here, gain 1 lore"
        it('control_character_at_location: needs the right character at that location', async () => {
            const lore = (location: string, character: string, here: boolean) => loreFromNextTurn(() => {
                h.setPlay(h.p1Id, [location, character]);
                if (here) placeAt(p1.play[1], p1.play[0]);
            });
            const rock = 'Skull Rock - Isolated Fortress';
            const away = await lore(rock, PIRATE, false);
            expect(await lore(rock, FILLER, true)).toBe(away);
            expect(await lore(rock, PIRATE, true)).toBe(away + 1);

            const institute = 'Institute of Technology - Prestigious University';
            expect(await lore(institute, FILLER, true)).toBe(await lore(institute, FILLER, false) + 1);
        });

        // "if an opposing character has damage, gain 1 lore"
        it('opposing_character_has_damage: Vision Slab', async () => {
            const lore = (mine: number, theirs: number) => loreFromNextTurn(() => {
                h.setPlay(h.p1Id, ['Vision Slab', { name: FILLER, damage: mine }]);
                h.setPlay(h.p2Id, [{ name: FILLER, damage: theirs }]);
            });
            expect(await lore(1, 0)).toBe(0);
            expect(await lore(0, 1)).toBe(1);
        });

        // "At the start of your turn, if you have a Princess or Queen character in play, gain 1 lore."
        it('does not fire at the start of the opponent\'s turn', async () => {
            h.setPlay(h.p1Id, ["Queen's Sensor Core", 'Ariel - On Human Legs']);
            const before = p1.lore;
            await passTurn(p1);
            expect(p1.lore).toBe(before);
            await passTurn(p2);
            expect(p1.lore).toBe(before + 1);
        });
    });

    describe('whenever a character is banished', () => {
        // "Whenever one of your other characters is banished, each opponent loses 1 lore."
        it('event_occurred with a filter: Lyle ignores items and opposing characters', async () => {
            p2.lore = 5;
            h.setPlay(h.p1Id, ['Lyle Tiberius Rourke - Cunning Mercenary', 'Vision Slab', FILLER]);
            h.setPlay(h.p2Id, [FILLER]);
            await banish(p2, p2.play[0]);
            await banish(p1, p1.play[1]);
            expect(p2.lore).toBe(5);
            await banish(p1, p1.play[1]);
            expect(p2.lore).toBe(4);
        });

        // "Whenever one of your characters with Bodyguard is banished, you may draw a card."
        it('character_with_keyword_banished: Musketeer Tabard', async () => {
            const bodyguard = 'Goofy - Musketeer';
            h.setPlay(h.p1Id, ['Musketeer Tabard', FILLER, bodyguard]);
            h.setPlay(h.p2Id, [bodyguard]);
            h.turnManager.recalculateEffects();
            await banish(p2, p2.play[0]);
            await banish(p1, p1.play[1]);
            expect(p1.hand.length).toBe(0);
            await banish(p1, p1.play[1]);
            expect(p1.hand.length).toBe(1);
        });

        // "Whenever a character is banished while here, you may draw a card."
        it('while_here: The Library sees only characters at it', async () => {
            h.setPlay(h.p1Id, ['The Library - A Gift for Belle', FILLER, FILLER]);
            placeAt(p1.play[2], p1.play[0]);
            await banish(p1, p1.play[1]);
            expect(p1.hand.length).toBe(0);
            await banish(p1, p1.play[1]);
            expect(p1.hand.length).toBe(1);
        });

        // "When this location is banished, if there was an exerted character here, return this card … to your hand."
        it('presence at the location: The Frozen Vine', async () => {
            for (const exerted of [false, true]) {
                await reset();
                h.setPlay(h.p1Id, ['The Frozen Vine - Monstrous Plant', FILLER], !exerted);
                placeAt(p1.play[1], p1.play[0]);
                await banish(p1, p1.play[0]);
                expect(p1.hand.length).toBe(exerted ? 1 : 0);
            }
        });

        // "Whenever one of your characters is banished, you may put that card from your discard into your inkwell"
        it('target_has_subtype "character": Belle - Snowfield Strategist', async () => {
            h.setPlay(h.p1Id, ['Belle - Snowfield Strategist', 'Vision Slab', FILLER]);
            const ink = p1.inkwell.length;
            await banish(p1, p1.play[1]);
            expect(p1.inkwell.length).toBe(ink);
            await banish(p1, p1.play[1]);
            expect(p1.inkwell.length).toBe(ink + 1);
        });
    });

    describe('challenges', () => {
        const challenge = (attacker: any, target: any) =>
            act(p1, ActionType.Challenge, { cardId: attacker.instanceId, targetId: target.instanceId });

        // "Whenever a character here challenges another character, gain 1 lore."
        it('at_location on a location: Beast\'s Castle sees only characters at it', async () => {
            for (const here of [false, true]) {
                await reset();
                h.setPlay(h.p1Id, ["Beast's Castle - Winter Gardens", FILLER]);
                h.setPlay(h.p2Id, [FILLER], false);
                if (here) placeAt(p1.play[1], p1.play[0]);
                await challenge(p1.play[1], p2.play[0]);
                expect(p1.lore).toBe(here ? 1 : 0);
            }
        });

        // "Whenever a character is challenged while here, each opponent loses 1 lore."
        it('while_here: Pizza Planet, from the defending side', async () => {
            for (const here of [false, true]) {
                await reset();
                p1.lore = 5;
                h.setPlay(h.p1Id, [FILLER]);
                h.setPlay(h.p2Id, ['Pizza Planet - Spaceport', FILLER], false);
                if (here) placeAt(p2.play[1], p2.play[0]);
                await challenge(p1.play[0], p2.play[1]);
                expect(p1.lore).toBe(here ? 4 : 5);
            }
        });
    });

    describe('whenever a character quests', () => {
        // "Whenever one of your characters quests, you may look at the top card of your deck."
        it('bare filter { mine }: Aurelian Gyrosensor ignores the opponent\'s quests', () => {
            const condition = { mine: true };
            const questBy = (ownerId: string) => evaluateLegacyCondition(condition, {
                turnManager: h.turnManager, player: p1, card: { ownerId: p1.id },
                eventContext: { card: { type: 'Character', ownerId } },
            });
            expect(questBy(p2.id)).toBe(false);
            expect(questBy(p1.id)).toBe(true);
        });

        // "Whenever this character quests, if you have 2 or more other Toy characters in play, you may draw a card."
        it('a condition on the effect itself: Jessie', async () => {
            for (const others of [1, 2]) {
                await reset();
                h.setPlay(h.p1Id, ['Jessie - Lively Cowgirl', FILLER, ...Array(others).fill({ name: FILLER, subtypes: ['Toy'] })]);
                await quest(p1.play[0]);
                expect(p1.hand.length).toBe(others === 2 ? 1 : 0);
            }
        });
    });

    describe('when you play a card', () => {
        // "if you have another Detective character in play, you may put chosen item into its player's inkwell"
        it('have_character_in_play: Judy Hopps needs ANOTHER Detective', async () => {
            for (const partner of [false, true]) {
                await reset();
                h.setPlay(h.p2Id, ['Vision Slab']);
                h.setPlay(h.p1Id, [{ name: FILLER, subtypes: partner ? ['Detective'] : [] }]);
                await play('Judy Hopps - On the Case');
                expect(p2.play.length).toBe(partner ? 0 : 1);
            }
        });

        // "if each Illumineer has an exerted character in play, he gains 3 lore"
        it('each_opponent_has: Genie - Towering Phantasm', async () => {
            for (const exerted of [false, true]) {
                await reset();
                h.setPlay(h.p2Id, [FILLER], !exerted);
                await play('Genie - Towering Phantasm');
                expect(p1.lore).toBe(exerted ? 3 : 0);
            }
        });

        // "Whenever you play an action while this character is exerted, gain 1 lore."
        it('self_status in a trigger filter: Ratigan - Nefarious Criminal', async () => {
            for (const exerted of [false, true]) {
                await reset();
                h.setPlay(h.p1Id, ['Ratigan - Nefarious Criminal'], !exerted);
                await play('Friends on the Other Side');
                expect(p1.lore).toBe(exerted ? 1 : 0);
            }
        });
    });

    describe('whenever a card is drawn', () => {
        // "During each opponent's turn, whenever they draw a card while this character is exerted, you may draw a card."
        it('self_exerted in a trigger filter: Diablo, and never on your own draws', async () => {
            for (const exerted of [false, true]) {
                await reset();
                h.setPlay(h.p1Id, ['Diablo - Devoted Herald'], !exerted);
                await h.turnManager.drawCards(p1.id, 1);
                expect(p1.hand.length).toBe(1);
                await passTurn(p1); // the opponent draws for their turn
                expect(p1.hand.length).toBe(exerted ? 2 : 1);
            }
        });

        // "Whenever an opponent draws a card during their turn, if it's the second card they've drawn this turn, …"
        it('drawn_cards_count_check: Ink Amplifier answers only the second draw', async () => {
            h.setPlay(h.p1Id, ['Ink Amplifier']);
            const ink = p1.inkwell.length;
            await passTurn(p1);
            expect(p1.inkwell.length).toBe(ink);
            await h.turnManager.drawCards(p2.id, 1);
            await settle();
            expect(p1.inkwell.length).toBe(ink + 1);
            await h.turnManager.drawCards(p2.id, 1);
            await settle();
            expect(p1.inkwell.length).toBe(ink + 1);
        });
    });

    /**
     * These conditions are right but the executor has no working handler for the effect behind them
     * (draw_until_equal_hand_size, ramp, an attribute_of_target amount), so assert only that the
     * ability gets as far as resolving. Replace with outcome assertions once the effects work.
     */
    describe('conditions guarding an effect the executor cannot perform yet', () => {
        const count = async (type: string, setup: () => void, trigger: () => Promise<unknown>) => {
            await reset();
            setup();
            const executor = (h.turnManager.abilitySystem as any).executor;
            const spy = vi.spyOn(executor, 'execute');
            await trigger();
            return spy.mock.calls.filter(([effect]: any) => effect.type === type).length;
        };

        // "if chosen opponent has more cards in their hand than you, …"
        it('opponent_has_more_cards: Clarabelle', async () => {
            const resolved = (theirs: number) => count('draw_until_equal_hand_size', () => {
                h.setPlay(h.p1Id, ['Clarabelle - Light on Her Hooves']);
                h.setHand(h.p1Id, [FILLER, FILLER]);
                h.setHand(h.p2Id, Array(theirs).fill(FILLER));
            }, () => passTurn(p1));
            expect(await resolved(2)).toBe(0);
            expect(await resolved(3)).toBe(1);
        });

        // "Whenever this character quests while at a location, draw cards equal to that location's ◊."
        it('at_any_location: Carl Fredricksen', async () => {
            const resolved = (there: boolean) => count('draw', () => {
                h.setPlay(h.p1Id, ['Carl Fredricksen - On the Move', 'Pride Lands - Pride Rock']);
                if (there) placeAt(p1.play[0], p1.play[1]);
            }, () => quest(p1.play[0]));
            expect(await resolved(false)).toBe(0);
            expect(await resolved(true)).toBe(1);
        });

        // "if an opponent has more cards in their inkwell than you, …"
        it('opponent_has_more_ink: HeiHei', async () => {
            const resolved = (theirs: number) => count('put_into_inkwell', () => {
                h.setInk(h.p1Id, 10);
                h.setInk(h.p2Id, theirs);
            }, () => play('HeiHei - Bumbling Rooster'));
            expect(await resolved(10)).toBe(0);
            expect(await resolved(11)).toBe(1);
        });
    });

    it('fails closed on a condition nothing evaluates', () => {
        expect(evaluateLegacyCondition({ type: 'moon_is_full' }, { turnManager: h.turnManager, player: p1, card: {} })).toBe(false);
    });
});
