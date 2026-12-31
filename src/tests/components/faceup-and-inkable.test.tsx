// @vitest-environment jsdom
import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { expect, it } from 'vitest';
import CardActionMenu from '../../components/CardActionMenu';
import { GameStatePanel } from '../../components/GameStatePanel';

const card: any = { instanceId: 'c', name: 'Stitch', fullName: 'Stitch - New Dog', type: 'Character', cost: 1, inkwell: false, zone: 'Hand' };
const nothing = () => {};

it.each([[undefined, false], [true, true]])('a card without ◉ that counts as having it (%s) can be inked: %s', (inkable, offered) => {
    render(<CardActionMenu card={card} inkable={inkable} hasInkedThisTurn={false} isYourTurn payable={{ ink: 1, drops: 0 }}
        onInk={nothing} onPlay={nothing} onCancel={nothing} />);
    expect(!!screen.queryByText(/Inkable/)).toBe(offered);
    expect(!!screen.queryByRole('button', { name: /ink/i })).toBe(offered);
});

it('the top card of the deck is only named where it is faceup', () => {
    const panel = (topCard?: any) => <GameStatePanel playerName="Bot" lore={0} loreGoal={20} deckSize={9} handSize={0} isActive hasPriority={false} topCard={topCard} />;
    const { rerender } = render(panel());
    expect(screen.queryByTestId('top-card')).toBeNull();
    rerender(panel(card));
    expect(screen.getByTestId('top-card')).toHaveTextContent('Stitch - New Dog');
});
