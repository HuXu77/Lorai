// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { vi } from 'vitest';
import PlayAreaActionMenu from '../../components/PlayAreaActionMenu';

const card: any = {
    instanceId: 'c', name: 'Gadget', fullName: 'Gadget', type: 'Character', ready: true, lore: 1, strength: 1, willpower: 1,
    cost: 1, damage: 0, turnPlayed: 0, keywords: [], subtypes: [], abilities: [],
    parsedEffects: [
        { type: 'activated', keyword: 'boost', cost: { ink: 2 }, costs: [{ type: 'ink', amount: 2 }], effects: [{ type: 'boost', cost: 2 }] },
        { type: 'activated', abilityName: 'TINKER', costs: [{ type: 'exert' }, { type: 'ink', amount: 3 }], effects: [], rawText: '⟳, 3 ⬡ — Draw a card.' },
    ],
};
const menu = (props: any = {}) => render(<PlayAreaActionMenu card={card} isYourTurn challengeTargets={[]}
    onQuest={() => {}} onChallenge={() => {}} onCancel={() => {}} onBoost={() => {}} {...props} />);

it('shows the cost of an ability from its `costs`, and uses it by its own index', () => {
    const onUseAbility = vi.fn();
    menu({ onUseAbility });
    fireEvent.click(screen.getByRole('button', { name: /TINKER\s*\(⟳, 3◆\)/ }));
    expect(onUseAbility).toHaveBeenCalledWith(1);
});

it("disables an ability the engine won't allow and says why", () => {
    menu({ abilityProblem: (i: number) => i === 1 ? 'not enough ink (need 3, have 1)' : null });
    const button = screen.getByRole('button', { name: /TINKER/ });
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('⟳, 3◆');
    expect(button).toHaveTextContent('not enough ink (need 3, have 1)');
    expect(screen.getByRole('button', { name: /Boost \(2◆\)/ })).toBeEnabled();
});

it('shows Boost once, disabled when it was used', () => {
    menu({ abilityProblem: (i: number) => i === 0 ? 'already used this turn' : null });
    expect(screen.getAllByRole('button', { name: /Boost/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Boost \(2◆\): already used this turn/ })).toBeDisabled();
});
