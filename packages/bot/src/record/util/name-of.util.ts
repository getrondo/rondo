import type { PersonIdType } from '@rondo/contracts';
import type { GameViewInterface } from '@rondo/core';

export const nameOf = (view: GameViewInterface, personId: PersonIdType): string =>
    view.players.find(player => player.personId === personId)?.name ?? '…';
