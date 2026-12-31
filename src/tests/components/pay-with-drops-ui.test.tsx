// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { expect, it, vi } from 'vitest';
import CardActionMenu from '../../components/CardActionMenu';
import PlayAreaActionMenu from '../../components/PlayAreaActionMenu';

/** What a card or a move costs can be paid with ink drops too, and the menus say what is ink and what are drops. */

const card: any = {
    instanceId: 'c', name: 'Stitch', fullName: 'Stitch - New Dog', type: 'Character', ready: true, lore: 1, strength: 1,
    willpower: 1, cost: 6, damage: 0, turnPlayed: 0, parsedEffects: [], keywords: [], subtypes: [], abilities: [],
};
const nothing = () => {};
const cardMenu = (ink: number, drops: number, props: any = {}) => render(<CardActionMenu card={card} hasInkedThisTurn isYourTurn
    payable={{ ink, drops }} onInk={nothing} onPlay={nothing} onCancel={nothing} {...props} />);

it('a card can be played with ink and drops together', () => {
    const { unmount } = cardMenu(4, 2);
    expect(screen.getByRole('button', { name: /Play Card \(6◆\)/ })).toBeEnabled();
    expect(screen.getByTestId('payable')).toHaveTextContent('You can pay with 4 ink and 2 ink drops');
    unmount();
    cardMenu(4, 1);
    expect(screen.getByRole('button', { name: /Need 1 More/ })).toBeDisabled();
});

it('without drops it says nothing about them', () => {
    cardMenu(6, 0);
    expect(screen.getByRole('button', { name: /Play Card/ })).toBeEnabled();
    expect(screen.queryByTestId('payable')).toBeNull();
});

it('a card can be shifted with ink and drops together', () => {
    const shift = { cost: 4, costOnto: () => 4, discard: null, targets: [{ ...card, instanceId: 't' }] };
    const { unmount } = cardMenu(1, 3, { shift, onShift: nothing });
    expect(screen.getByRole('button', { name: /Shift \(4◆\)/ })).toBeEnabled();
    unmount();
    cardMenu(1, 2, { shift, onShift: nothing });
    expect(screen.getByRole('button', { name: /Need 1 more ◆ to shift/ })).toBeDisabled();
});

it('a Shift that removes ink drops says so, and ink does not pay for it', () => {
    const shift = { cost: 0, costOnto: () => 0, discard: null, drops: 2, targets: [{ ...card, instanceId: 't' }] };
    const { unmount } = cardMenu(0, 2, { shift, onShift: nothing });
    expect(screen.getByRole('button', { name: /Shift \(remove 2 ink drops\)/ })).toBeEnabled();
    unmount();
    cardMenu(9, 1, { shift, onShift: nothing });
    expect(screen.getByRole('button', { name: /Need 1 ink drop more to shift/ })).toBeDisabled();
});

it('a character can move with drops', () => {
    const onMove = vi.fn();
    render(<PlayAreaActionMenu card={card} isYourTurn challengeTargets={[]} payable={{ ink: 0, drops: 2 }} onMove={onMove}
        moveTargets={[{ card: { ...card, instanceId: 'wall', type: 'Location', name: 'The Wall' }, cost: 2 }]}
        onQuest={nothing} onChallenge={nothing} onCancel={nothing} />);
    fireEvent.click(screen.getByRole('button', { name: /Move/ }));
    expect(screen.getByTestId('payable')).toHaveTextContent('You can pay with 2 ink drops');
    fireEvent.click(screen.getByText(/Move Cost: 2/));
    expect(onMove).toHaveBeenCalledWith('wall');
});
