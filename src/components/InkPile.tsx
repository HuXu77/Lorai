'use client';

import { CardInstance } from '../engine/models';
import { readyInk } from '../engine/game-actions/pay-ink';

interface InkPileProps {
    cards: CardInstance[];
    label?: string;
    /** Ink drops the player has. Not set until they get their first, and nothing is shown until then. */
    drops?: number;
}

export default function InkPile({ cards, label = 'Ink', drops }: InkPileProps) {
    const totalInk = cards.length;
    const availableInk = readyInk({ inkwell: cards });
    const usedInk = totalInk - availableInk;

    return (
        <div className="p-3 bg-black bg-opacity-30 rounded-lg">
            <div className="text-xs text-gray-400 mb-2 text-center">{label}</div>

            {/* Ink Counter Display */}
            <div className="flex items-center justify-center gap-2 mb-2">
                <span className="text-2xl font-bold text-blue-400">{availableInk}</span>
                <span className="text-gray-500">/</span>
                <span className="text-lg text-gray-400">{totalInk}</span>
                <span className="text-blue-400">◆</span>
            </div>

            {/* Visual Ink Dots */}
            <div className="flex flex-wrap justify-center gap-1.5 px-2">
                {/* Available ink (glowing) */}
                {Array.from({ length: availableInk }).map((_, i) => (
                    <div
                        key={`available-${i}`}
                        className="w-4 h-4 rounded-full bg-gradient-to-br from-cyan-400 to-blue-600 shadow-[0_0_8px_rgba(56,189,248,0.6)] border border-cyan-300 transform hover:scale-110 transition-transform"
                        title="Available ink"
                    />
                ))}
                {/* Used ink (dimmed) */}
                {Array.from({ length: usedInk }).map((_, i) => (
                    <div
                        key={`used-${i}`}
                        className="w-4 h-4 rounded-full bg-slate-800 border border-slate-600 shadow-inner"
                        title="Used ink"
                    />
                ))}
            </div>

            {drops !== undefined && (
                <div
                    data-testid="ink-drops"
                    className="mt-2 flex items-center justify-center gap-2 text-sm text-gray-300"
                    title="You may remove an ink drop to pay 1 ⬡"
                >
                    <span aria-hidden>💧</span>
                    <span className="text-lg font-bold text-cyan-300">{drops}</span>
                    <span>ink drop{drops === 1 ? '' : 's'}</span>
                </div>
            )}
        </div>
    );
}
