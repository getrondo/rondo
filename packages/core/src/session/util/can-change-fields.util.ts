import { isClosed } from './is-closed.util.ts';

import type { SessionViewInterface } from '../interface/session-view.interface.ts';

export const canChangeFields = (game: SessionViewInterface, now: Date) => !isClosed(game.status) && game.startsAt.getTime() > now.getTime();
