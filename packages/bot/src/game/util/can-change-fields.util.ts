import { isClosed, type SessionViewInterface } from '@rondo/core';

export const canChangeFields = (game: SessionViewInterface, now: Date) => !isClosed(game.status) && game.startsAt.getTime() > now.getTime();
