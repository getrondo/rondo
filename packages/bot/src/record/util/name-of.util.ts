import type { GameViewInterface } from '@rondo/core';

export const nameOf = (view: GameViewInterface, personId: string): string =>
    view.players.find(player => player.personId === personId)?.name ?? '…';
