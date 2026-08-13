import { TestHarness } from '../engine-test-utils';
import { ActionType } from '../../engine/models';

/**
 * `card_enters_play` — the last dead event (APP-614).
 *
 * Lord Macintosh - Wiry and High-Strung ("This character may enter play exerted to give chosen
 * character Resist +2") and Lord Dingwall - Bullheaded (Challenger +3) listen for
 * `CARD_ENTERS_PLAY`, which nothing emitted. ⚠️ This is NOT an alias of `card_played`: the
 * exertion is a player CHOICE, so it must prompt — the override put `optional` at the ability
 * level, which the executor does not read, so a naive emit would have exerted + buffed
 * unconditionally. The fix moves the choice onto the `exert_self` effect (executor prompts) and
 * emits a self-gated `CARD_ENTERS_PLAY` as each permanent enters play.
 *
 * Accept and decline are both asserted — declining must leave the character READY and grant nothing.
 */
describe('card_enters_play (may enter play exerted) triggers', () => {
    let h: TestHarness;

    beforeEach(async () => {
        h = new TestHarness();
        await h.initGame([], []);
        h.turnManager.game.state.phase = 'Main';
    });

    const MAC = 'Lord Macintosh - Wiry and High-Strung';
    const hasResist = (c: any) =>
        (c.keywords || []).some((k: string) => /resist/i.test(k)) || (c.meta?.resist || 0) > 0;

    function playMacintosh(accept: boolean) {
        const p1 = h.getPlayer(h.p1Id);
        h.setPlay(h.p1Id, [{ name: 'Mickey Mouse - True Friend', ready: true, turnPlayed: 0 } as any]);
        h.setHand(h.p1Id, [MAC]);
        h.setInk(h.p1Id, 8);
        const mickey = p1.play[0];
        const macInHand = p1.hand.find(c => c.name.startsWith('Lord Macintosh'))!;

        h.turnManager.registerChoiceHandler(h.p1Id, (req: any) => {
            const isYesNo = req.type === 'yes_no' || (req.options || []).some((o: any) => o.id === 'yes');
            if (isYesNo) {
                return {
                    requestId: req.id, playerId: req.playerId,
                    selectedIds: [accept ? 'yes' : 'no'], declined: !accept, timestamp: Date.now(),
                };
            }
            // chosen_character target picker → pick Mickey (fall back to first option).
            const pick = (req.options || []).find((o: any) => o.id === mickey.instanceId)?.id
                ?? (req.options || [])[0]?.id;
            return { requestId: req.id, playerId: req.playerId, selectedIds: [pick], declined: false, timestamp: Date.now() };
        });

        return { p1, mickey, macId: macInHand.instanceId };
    }

    it('accept: Lord Macintosh enters exerted and gives the chosen character Resist +2', async () => {
        const { p1, mickey, macId } = playMacintosh(true);

        await h.turnManager.resolveAction({ type: ActionType.PlayCard, playerId: h.p1Id, cardId: macId });
        h.turnManager.recalculateEffects();

        const mac = p1.play.find(c => c.name.startsWith('Lord Macintosh'))!;
        expect(mac, 'Macintosh entered play').toBeDefined();
        expect(mac.ready, 'accepting means Macintosh enters EXERTED').toBe(false);
        expect(hasResist(mickey), 'the chosen character should gain Resist +2').toBe(true);
    });

    it('decline: Macintosh enters ready and grants nothing', async () => {
        const { p1, mickey, macId } = playMacintosh(false);

        await h.turnManager.resolveAction({ type: ActionType.PlayCard, playerId: h.p1Id, cardId: macId });
        h.turnManager.recalculateEffects();

        const mac = p1.play.find(c => c.name.startsWith('Lord Macintosh'))!;
        expect(mac.ready, 'declining means Macintosh enters READY').toBe(true);
        expect(hasResist(mickey), 'declining grants no Resist').toBe(false);
    });
});
