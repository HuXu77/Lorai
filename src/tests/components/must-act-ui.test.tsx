// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { vi } from 'vitest';
import TurnFlow from '../../components/TurnFlow';
import PlayAreaActionMenu from '../../components/PlayAreaActionMenu';
import { TurnPhase } from '../../types/turn';

/** The menu offers all the engine allows: a character that must act may have no lore or no strength. */

const card: any = {
    instanceId: 'c', name: 'Weakling', fullName: 'Weakling - Of None', type: 'Character', ready: true, lore: 0, strength: 0,
    willpower: 1, cost: 1, damage: 0, turnPlayed: 0, parsedEffects: [], keywords: [], subtypes: [], abilities: [],
};
const menu = (props: any = {}) => render(<PlayAreaActionMenu card={card} isYourTurn challengeTargets={[{ ...card, instanceId: 't' }]}
    onQuest={() => {}} onChallenge={() => {}} onCancel={() => {}} {...props} />);

it('offers quest and challenge to a character with no lore and no strength', () => {
    menu();
    expect(screen.getByRole('button', { name: /Quest for 0 Lore/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Challenge \(1 targets\)/ })).toBeEnabled();
});

it('says why a character can\'t quest', () => {
    menu({ questProblem: 'Weakling cannot quest due to an effect.' });
    expect(screen.getByRole('button', { name: /Weakling cannot quest due to an effect/ })).toBeDisabled();
});

it('says what it costs to quest and to challenge, only if it costs something', () => {
    const { unmount } = menu({ priceOf: () => 1 });
    expect(screen.getByRole('button', { name: /Quest for 0 Lore – pay 1 ⬡/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Challenge \(1 targets\) – pay 1 ⬡/ })).toBeEnabled();
    unmount();
    menu();
    expect(screen.queryByText(/pay/)).toBeNull();
});

it('shows why the turn can\'t end, and End Turn can be tried again', () => {
    const onEndTurn = vi.fn();
    render(<TurnFlow currentTurn={1} currentPhase={TurnPhase.MAIN} activePlayer="player"
        onEndTurn={onEndTurn} endTurnProblem="Weakling must quest before you can end your turn." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Weakling must quest');
    fireEvent.click(screen.getByRole('button', { name: /End Turn/ }));
    expect(onEndTurn).toHaveBeenCalled();
});
