// @vitest-environment jsdom
import React from 'react';
import { render } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import ZoomableCard from '../../components/ZoomableCard';
import { CardInstance } from '../../engine/models';
import { Game } from '../engine/conditions/turn-history-game';

let g: Game;
beforeEach(async () => { g = await Game.start(); });

/** The screen gets a copy of the card. */
const badges = (card: CardInstance) => [...render(<ZoomableCard card={structuredClone(card)} showAbilities />).container
    .querySelectorAll('span[title]')].map(badge => badge.getAttribute('title'));

it('shows Adventurous while a character has it, printed or given', async () => {
    const given = g.board('Magic Broom - Lively Sweeper', g.opp);
    const nick = g.board('Nick Wilde - Inquisitive Harbormaster');
    expect(badges(given)).toEqual([]);
    g.prefer.add(given.instanceId);
    await g.quest(nick);
    expect(badges(given)).toEqual(['Adventurous']);
    await g.pass();
    await g.quest(given);
    await g.pass();
    expect(badges(given)).toEqual([]);

    expect(badges(g.board('Mickey Mouse - Best in Town'))).toContain('Adventurous');
});

it('shows a printed keyword once, and not one that is lost', () => {
    const peter = g.board('Peter Pan - Never Landing');
    expect(badges(peter)).toEqual(['Evasive']);
    g.board('Captain Hook - Master Swordsman', g.opp);
    expect(badges(peter)).toEqual([]);
});
