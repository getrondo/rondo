import { isDefined } from '@rnw-community/shared';

import { heldStatuses } from '../constant/held-statuses.constant.ts';

import type { PastGameInterface } from '../interface/past-game.interface.ts';

export const minimumAt = (games: readonly PastGameInterface[], venueId: string | null) =>
    games.find(game => game.venueId === venueId && isDefined(game.capacityMin) && heldStatuses.has(game.status))?.capacityMin;
