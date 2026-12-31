'use client';

import React, { useState } from 'react';
import { CardInstance } from '../engine/models';
import { describePayment, type Payment } from '../engine/game-actions/pay-ink';
import ZoomableCard from './ZoomableCard';
import { getBoostCost, getActivatedAbilities, hasAbilityKeyword } from '../utils/ability-helpers';

interface PlayAreaActionMenuProps {
    card: CardInstance;
    /** Whether it's the player's turn */
    isYourTurn: boolean;
    /** Card was just played and can't act (drying) */
    isDrying?: boolean;
    /** Why this character can't quest right now (TurnManager.questProblem). */
    questProblem?: string;
    /** The ink it costs this character to quest or challenge: "unless you pay 1 ⬡". */
    priceOf?: (action: 'quest' | 'challenge') => number;
    /** Opponent's exerted characters that can be challenged */
    challengeTargets: CardInstance[];
    /** The ink and the ink drops the player can pay with (payableNow) */
    payable?: Payment;
    /** Why this ability (an index into parsedEffects) can't be used right now (use-ability.ts). */
    abilityProblem?: (abilityIndex: number) => string | null;
    /** All locations in play (for showing current location info) */
    allLocations?: CardInstance[];
    /** Callbacks */
    onQuest: () => void;
    onChallenge: (targetId: string) => void;
    onBoost?: () => void;
    onUseAbility?: (abilityIndex: number) => void;
    onMove?: (locationId: string) => void;
    moveTargets?: Array<{ card: CardInstance, cost: number }>;
    onCancel: () => void;
}

export default function PlayAreaActionMenu({
    card,
    isYourTurn,
    isDrying = false,
    questProblem,
    priceOf = () => 0,
    challengeTargets,
    payable = { ink: 0, drops: 0 },
    abilityProblem = () => null,
    allLocations = [],
    onQuest,
    onChallenge,
    onBoost,
    onUseAbility,
    onMove,
    moveTargets = [],
    onCancel,
}: PlayAreaActionMenuProps) {
    const price = (action: 'quest' | 'challenge') => priceOf(action) > 0 ? ` – pay ${priceOf(action)} ⬡` : '';
    const [showTargetSelection, setShowTargetSelection] = useState(false);
    const [showMoveSelection, setShowMoveSelection] = useState(false);

    const isCharacter = card.type === 'Character';
    const isReady = card.ready;

    // Check keywords
    const hasRush = hasAbilityKeyword(card, 'rush');
    const hasReckless = hasAbilityKeyword(card, 'reckless');

    // What the engine refuses comes in as `questProblem` and `challengeTargets`. Nothing more may be
    // held back here: a 0-lore or 0-strength character can still be one that must quest or challenge.
    const canQuest = isCharacter && isReady && isYourTurn && !isDrying && !questProblem;
    const canChallenge = isCharacter && isReady && isYourTurn && challengeTargets.length > 0;

    const boostCost = getBoostCost(card);
    const abilities = getActivatedAbilities(card).map(ability => ({
        ...ability, problem: !isYourTurn ? 'not your turn' : abilityProblem(ability.index),
    }));
    const boostProblem = abilities.find(ability => ability.keyword === 'boost')?.problem;
    const canBoost = boostCost !== null && isYourTurn && !boostProblem && onBoost;

    if (showMoveSelection) {
        return (
            <div className="fixed inset-0 z-[50] flex items-center justify-center bg-black/60 backdrop-blur-sm"
                onClick={() => setShowMoveSelection(false)}
            >
                <div
                    className="bg-slate-900 border border-slate-600 rounded-xl p-6 shadow-2xl max-w-2xl w-full animate-in fade-in zoom-in duration-150"
                    onClick={(e) => e.stopPropagation()}
                >
                    <h3 className="text-xl font-bold text-white mb-4">
                        Move {card.name} to...
                    </h3>
                    {payable.drops > 0 && (
                        <p data-testid="payable" className="mb-4 text-sm text-gray-300">You can pay with {describePayment(payable)}</p>
                    )}

                    <div className="flex flex-wrap gap-8 justify-center mb-4">
                        {moveTargets.map(({ card: location, cost }) => {
                            const canAfford = payable.ink + payable.drops >= cost;
                            return (
                                <button
                                    key={location.instanceId}
                                    className={`
                                    cursor-pointer transition-transform hover:scale-105 flex flex-col items-center p-2
                                    ${canAfford ? '' : 'opacity-50 grayscale'}
                                `}
                                    onClick={() => {
                                        if (canAfford) {
                                            onMove && onMove(location.instanceId);
                                            setShowMoveSelection(false);
                                        }
                                    }}
                                >
                                    {/* Wrapper for rotated location card - rotate 90deg for horizontal display */}
                                    <div className={`rotate-90 origin-center my-8 rounded-lg ${canAfford ? 'hover:ring-2 hover:ring-cyan-500' : ''}`}>
                                        <ZoomableCard
                                            card={location}
                                            size="md"
                                            zoomTrigger="hover"
                                        />
                                    </div>
                                    <div className={`text-center text-sm font-bold ${canAfford ? 'text-cyan-400' : 'text-red-500'}`}>
                                        Move Cost: {cost}⬡
                                    </div>
                                </button>
                            )
                        })}
                    </div>

                    <button
                        onClick={() => setShowMoveSelection(false)}
                        className="w-full px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg transition-colors"
                    >
                        Cancel
                    </button>
                </div>
            </div>
        );
    }

    // Challenge Target Selection Modal
    if (showTargetSelection) {
        return (
            <div className="fixed inset-0 z-[50] flex items-center justify-center bg-black/60 backdrop-blur-sm"
                onClick={() => setShowTargetSelection(false)}
            >
                <div
                    data-testid="choice-modal"
                    className="bg-slate-900 border border-slate-600 rounded-xl p-6 shadow-2xl max-w-2xl w-full animate-in fade-in zoom-in duration-150"
                    onClick={(e) => e.stopPropagation()}
                >
                    <h3 className="text-xl font-bold text-white mb-4">
                        Challenge with {card.name}{price('challenge')}...
                    </h3>

                    <div className="flex flex-wrap gap-4 justify-center mb-4">
                        {challengeTargets.map((target) => (
                            <button
                                key={target.instanceId}
                                className="cursor-pointer transition-transform hover:scale-105 rounded-lg hover:ring-2 hover:ring-red-500"
                                aria-label={target.fullName || target.name}
                                onClick={() => {
                                    onChallenge(target.instanceId);
                                    setShowTargetSelection(false);
                                }}
                            >
                                <span className="sr-only">{target.fullName || target.name}</span>
                                <ZoomableCard
                                    card={target}
                                    size="md"
                                    zoomTrigger="none"
                                />
                                <div className="text-center text-sm mt-1 text-red-400 font-bold">
                                    {target.strength}⚔️ / {target.willpower}❤️
                                    {target.damage > 0 && <span className="ml-1 text-orange-400">({target.damage} dmg)</span>}
                                </div>
                            </button>
                        ))}
                    </div>

                    <button
                        onClick={() => setShowTargetSelection(false)}
                        className="w-full px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg transition-colors"
                    >
                        Cancel
                    </button>
                </div>
            </div >
        );
    }

    return (
        <div className="fixed inset-0 z-[50] flex items-center justify-center bg-black/60 backdrop-blur-sm"
            onClick={onCancel}
        >
            <div
                role="dialog"
                aria-modal="true"
                data-testid="card-action-menu"
                className="bg-slate-900 border border-slate-600 rounded-xl p-6 shadow-2xl max-w-md w-full animate-in fade-in zoom-in duration-150"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Card Preview */}
                <div className="flex gap-6">
                    <div className="flex-shrink-0">
                        <ZoomableCard
                            card={card}
                            size="lg"
                            zoomTrigger="none"
                        />
                    </div>

                    {/* Card Info & Actions */}
                    <div className="flex-1 flex flex-col">
                        <h3 className="text-xl font-bold text-white mb-1">{card.fullName || card.name}</h3>
                        <div className="text-sm text-gray-400 mb-2">
                            {isCharacter && (
                                <>
                                    <span className="text-orange-400">{card.strength}⚔️</span>
                                    <span className="mx-1">/</span>
                                    <span className="text-red-400">{card.willpower}❤️</span>
                                    <span className="mx-1">|</span>
                                    <span className="text-yellow-400">{card.lore}◆ Lore</span>
                                </>
                            )}
                        </div>
                        <div className="text-xs text-gray-500 mb-4">
                            Status: {isReady ? (
                                <span className="text-green-400">Ready</span>
                            ) : (
                                <span className="text-orange-400">Exerted</span>
                            )}
                            {card.damage > 0 && (
                                <span className="ml-2 text-red-400">{card.damage} damage</span>
                            )}
                            {/* Location Info */}
                            {card.locationId && (() => {
                                const location = allLocations.find(l => l.instanceId === card.locationId);
                                if (!location) return null;
                                // Check for duplicates
                                const sameNameLocs = allLocations.filter(l => l.name === location.name);
                                const index = sameNameLocs.length > 1
                                    ? sameNameLocs.findIndex(l => l.instanceId === card.locationId) + 1
                                    : null;
                                return (
                                    <div className="mt-1 text-cyan-400 flex items-center gap-1">
                                        <span>🏰</span>
                                        <span>At: {location.fullName || location.name}{index ? ` #${index}` : ''}</span>
                                    </div>
                                );
                            })()}
                        </div>

                        {/* Action Buttons */}
                        <div className="space-y-2 mt-auto">
                            {/* Quest Action */}
                            {isCharacter && (
                                canQuest ? (
                                    <button
                                        onClick={onQuest}
                                        className="w-full px-4 py-3 bg-yellow-600 hover:bg-yellow-500 text-white rounded-lg font-semibold transition-colors flex items-center justify-center gap-2"
                                    >
                                        <span className="text-xl">◆</span>
                                        Quest for {card.lore} Lore{price('quest')}
                                    </button>
                                ) : (
                                    <button
                                        disabled
                                        className="w-full px-4 py-3 bg-gray-700 text-gray-400 rounded-lg font-semibold cursor-not-allowed flex items-center justify-center gap-2"
                                    >
                                        <span className="text-xl">◆</span>
                                        {isDrying
                                            ? '💧 Drying - Cannot Act'
                                            : hasReckless
                                                ? '🚫 Reckless - Cannot Quest'
                                                : !isReady
                                                    ? 'Must be Ready to Quest'
                                                    : !isYourTurn
                                                        ? 'Not Your Turn'
                                                        : questProblem ? `🚫 ${questProblem}` : 'Cannot Quest'}
                                    </button>
                                )
                            )}

                            {/* Challenge Action */}
                            {isCharacter && (
                                canChallenge ? (
                                    <button
                                        onClick={() => setShowTargetSelection(true)}
                                        className="w-full px-4 py-3 bg-red-600 hover:bg-red-500 text-white rounded-lg font-semibold transition-colors flex items-center justify-center gap-2"
                                    >
                                        <span className="text-xl">⚔️</span>
                                        Challenge ({challengeTargets.length} targets){price('challenge')}
                                    </button>
                                ) : (
                                    <button
                                        disabled
                                        className="w-full px-4 py-3 bg-gray-700 text-gray-400 rounded-lg font-semibold cursor-not-allowed flex items-center justify-center gap-2"
                                    >
                                        <span className="text-xl">⚔️</span>
                                        {(!isDrying || hasRush)
                                            ? (!isReady ? 'Must be Ready' : challengeTargets.length === 0 ? 'No Targets' : 'Cannot Challenge')
                                            : '💧 Drying - Cannot Act'}
                                    </button>
                                )
                            )}

                            {/* Boost Action - for characters with Boost keyword */}
                            {boostCost !== null && (
                                canBoost ? (
                                    <button
                                        onClick={() => onBoost && onBoost()}
                                        className="w-full px-4 py-3 bg-teal-600 hover:bg-teal-500 text-white rounded-lg font-semibold transition-colors flex items-center justify-center gap-2"
                                    >
                                        <span className="text-xl">📚</span>
                                        Boost ({boostCost}◆) - Place card under
                                    </button>
                                ) : (
                                    <button
                                        disabled
                                        className="w-full px-4 py-3 bg-gray-700 text-gray-400 rounded-lg font-semibold cursor-not-allowed flex items-center justify-center gap-2"
                                    >
                                        <span className="text-xl">📚</span>
                                        Boost ({boostCost}◆){boostProblem && `: ${boostProblem}`}
                                    </button>
                                )
                            )}

                            {/* Generic Activated Abilities */}
                            {abilities.filter(ability => ability.keyword !== 'boost').map(ability => (
                                <button
                                    key={`ability-${ability.index}`}
                                    // The ability's own index into parsedEffects, which the engine looks up,
                                    // not its place in this list.
                                    onClick={() => onUseAbility && onUseAbility(ability.index)}
                                    disabled={!!ability.problem}
                                    className={`w-full px-4 py-3 rounded-lg font-semibold transition-colors flex items-start gap-3 ${ability.problem
                                        ? 'bg-gray-700 text-gray-400 cursor-not-allowed'
                                        : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                                        }`}
                                >
                                    <span className="text-xl mt-0.5">✨</span>
                                    <div className="flex flex-col items-start text-left">
                                        <div className="flex flex-wrap gap-1 items-center">
                                            <span>{ability.name || 'Ability'}</span>
                                            {ability.cost && <span className="text-sm font-normal opacity-80">({ability.cost})</span>}
                                        </div>
                                        {ability.problem && <div className="text-xs mt-0.5">🚫 Can&apos;t use: {ability.problem}</div>}
                                        {ability.text && (
                                            <div className="text-xs font-normal mt-0.5 opacity-90">
                                                &quot;{ability.text}&quot;
                                            </div>
                                        )}
                                    </div>
                                </button>
                            ))}

                            {/* Move Action */}
                            {isCharacter && moveTargets.length > 0 && (
                                <button
                                    onClick={() => setShowMoveSelection(true)}
                                    className="w-full px-4 py-3 bg-cyan-700 hover:bg-cyan-600 text-white rounded-lg font-semibold transition-colors flex items-center justify-center gap-2"
                                >
                                    <span className="text-xl">🏰</span>
                                    Move to Location
                                </button>
                            )}

                            {/* Cancel */}
                            <button
                                onClick={onCancel}
                                className="w-full px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg transition-colors"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                </div>

                {/* Not Your Turn Warning */}
                {!isYourTurn && (
                    <div className="mt-4 p-3 bg-yellow-900/30 border border-yellow-600 rounded-lg text-yellow-300 text-sm text-center">
                        ⚠️ Wait for your turn
                    </div>
                )}

                {/* Exerted Warning */}
                {isYourTurn && !isReady && (
                    <div className="mt-4 p-3 bg-orange-900/30 border border-orange-600 rounded-lg text-orange-300 text-sm text-center">
                        This character is exerted and cannot act until your next turn
                    </div>
                )}
            </div>
        </div>
    );
}
