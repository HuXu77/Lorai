// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import CardSelectionChoice from '../../components/CardSelectionChoice';

const open = (extra: any) => {
    const onResponse = vi.fn();
    render(<CardSelectionChoice onResponse={onResponse} choice={{
        id: 'c', type: 'target_character', playerId: 'p1', prompt: 'Choose', source: {},
        options: [{ id: 'a', display: 'Mickey', valid: true }], ...extra,
    } as any} />);
    return onResponse;
};
const button = (name: RegExp) => screen.queryByRole('button', { name });

describe('a picker that accepts no card', () => {
    afterEach(cleanup);

    it('says it is optional, and Cancel answers with no card', () => {
        const onResponse = open({ min: 0, max: 1 });
        expect(screen.getByText('Optional')).toBeTruthy();
        fireEvent.click(button(/Cancel/)!);
        expect(onResponse.mock.calls[0][0]).toMatchObject({ selectedIds: [], declined: false });
    });

    it('lets the player unpick the one card', () => {
        const onResponse = open({ min: 0, max: 1 });
        fireEvent.click(button(/Mickey/)!);
        fireEvent.click(button(/Mickey/)!);
        fireEvent.click(button(/Confirm/)!);
        expect(onResponse.mock.calls[0][0].selectedIds).toEqual([]);
    });

    it('is required, with no Cancel, when a card must be chosen', () => {
        open({ min: 1, max: 1 });
        expect(screen.getByText('Required')).toBeTruthy();
        expect(button(/Cancel/)).toBeNull();
        fireEvent.click(button(/Mickey/)!);
        fireEvent.click(button(/Mickey/)!);
        expect(button(/Confirm \(1\)/)).toBeTruthy();
    });
});
