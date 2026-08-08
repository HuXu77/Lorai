/**
 * Typed constructors for AST fragments (APP-620, architecture-review §8).
 *
 * WHY THIS EXISTS
 * ---------------
 * Parsers build ~1,200 target/effect fragments as bare object literals. A typo in one is a
 * SILENT no-op, not an error: a stray space in `` `chosen_${cardType} ` `` broke 12 cards, and
 * an `amount` placed on the effect instead of the target broke "All Is Found". Nothing failed
 * loudly — the card just did nothing, looking healthy to every test and metric.
 *
 * Each constructor here is annotated to return `TargetAST` / `EffectAST`, so TypeScript checks
 * the `type` string and the field shape at COMPILE time. `targets.chosenCharacter()` cannot be
 * misspelled and `effects.mill(amount, target)` cannot put `amount` in the wrong place — a
 * mistake is a red build, not a quiet dead card.
 *
 * ADOPTION IS INCREMENTAL BY DESIGN (per the review): new and edited construction sites use
 * these; the existing literal sites are migrated opportunistically. Add a constructor here when
 * you first need it rather than hand-rolling the literal again.
 */
import type { TargetAST, EffectAST, Expression } from './effect-ast';

/** A card-matching filter. Intentionally loose — the AST itself types `filter` as `any`. */
type Filter = any;

/** Spread a `filter` onto a fragment only when one was supplied (keeps outputs minimal). */
function withFilter(filter?: Filter): { filter?: Filter } {
    return filter === undefined ? {} : { filter };
}

/**
 * Target constructors. Each returns a concrete `TargetAST` union member, so the compiler
 * rejects an unknown target type or a malformed field.
 */
export const targets = {
    // Players / self
    self: (): TargetAST => ({ type: 'self' }),
    selfPlayer: (): TargetAST => ({ type: 'self_player' }),
    player: (): TargetAST => ({ type: 'player' }),
    chosenPlayer: (): TargetAST => ({ type: 'chosen_player' }),
    opponent: (): TargetAST => ({ type: 'opponent' }),
    allOpponents: (): TargetAST => ({ type: 'all_opponents' }),
    allPlayers: (): TargetAST => ({ type: 'all_players' }),

    // Single chosen permanents
    chosen: (filter?: Filter): TargetAST => ({ type: 'chosen', ...withFilter(filter) }),
    chosenCard: (filter?: Filter): TargetAST => ({ type: 'chosen_card', ...withFilter(filter) }),
    chosenCharacter: (opts: { filter?: Filter; count?: number; upTo?: boolean } = {}): TargetAST =>
        ({ type: 'chosen_character', ...opts }),
    chosenOpposingCharacter: (opts: { filter?: Filter; count?: number; upTo?: boolean } = {}): TargetAST =>
        ({ type: 'chosen_opposing_character', ...opts }),
    chosenItem: (filter?: Filter): TargetAST => ({ type: 'chosen_item', ...withFilter(filter) }),
    chosenLocation: (filter?: Filter): TargetAST => ({ type: 'chosen_location', ...withFilter(filter) }),

    // Groups
    allCharacters: (filter?: Filter): TargetAST => ({ type: 'all_characters', ...withFilter(filter) }),
    allOpposingCharacters: (): TargetAST => ({ type: 'all_opposing_characters' }),
    yourCharacters: (filter?: Filter): TargetAST => ({ type: 'your_characters', ...withFilter(filter) }),
    otherCharacters: (filter?: Filter): TargetAST => ({ type: 'other_characters', ...withFilter(filter) }),

    // Event / context
    triggerCard: (): TargetAST => ({ type: 'trigger_card' }),
    triggerTarget: (): TargetAST => ({ type: 'trigger_target' }),
    eventTarget: (): TargetAST => ({ type: 'event_target' }),
    topCardOfDeck: (): TargetAST => ({ type: 'top_card_of_deck' }),
};

/**
 * Effect constructors. Each returns a concrete `EffectAST` union member — so `amount`,
 * `target` and friends land where the type demands, checked at compile time.
 */
export const effects = {
    // Card movement
    banish: (target: TargetAST): EffectAST => ({ type: 'banish', target }),
    returnToHand: (target: TargetAST): EffectAST => ({ type: 'return_to_hand', target }),
    shuffleIntoDeck: (target: TargetAST): EffectAST => ({ type: 'shuffle_into_deck', target }),
    putIntoInkwell: (opts: { target?: TargetAST; source?: string } = {}): EffectAST =>
        ({ type: 'put_into_inkwell', ...opts }),

    // Damage & healing
    damage: (target: TargetAST, amount: number | Expression): EffectAST => ({ type: 'damage', target, amount }),
    heal: (target: TargetAST, amount: number | Expression): EffectAST => ({ type: 'heal', target, amount }),

    // Cards & lore
    draw: (amount: number | Expression, opts: { optional?: boolean; target?: TargetAST } = {}): EffectAST =>
        ({ type: 'draw', amount, ...opts }),
    discard: (amount: number, opts: { optional?: boolean; target?: TargetAST } = {}): EffectAST =>
        ({ type: 'discard', amount, ...opts }),
    mill: (amount: number, target: TargetAST): EffectAST => ({ type: 'mill', amount, target }),
    gainLore: (amount: number | Expression): EffectAST => ({ type: 'gain_lore', amount }),
    loseLore: (target: TargetAST, amount: number): EffectAST => ({ type: 'lose_lore', target, amount }),

    // Ready / exert
    ready: (target: TargetAST): EffectAST => ({ type: 'ready', target }),
    exert: (target: TargetAST): EffectAST => ({ type: 'exert', target }),

    // Stats & keywords
    modifyStats: (opts: {
        target?: TargetAST; stat?: string; amount?: number;
        modifiers?: { [key: string]: number }; duration?: string;
    } = {}): EffectAST => ({ type: 'modify_stats', ...opts }),
    grantKeyword: (keyword: string, opts: { target?: TargetAST; amount?: number; duration?: string } = {}): EffectAST =>
        ({ type: 'grant_keyword', keyword, ...opts }),
};
