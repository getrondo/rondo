import type { GameViewInterface } from '@rondo/core';

export const badgeOf = (view: GameViewInterface, ordinal: number): string => view.teams.find(team => team.ordinal === ordinal)?.badge ?? '';
