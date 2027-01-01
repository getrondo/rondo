import * as Effect from 'effect/Effect';

import { handleGameTap } from '../../game/handler/handle-game-tap.handler.ts';
import { newGameTap } from '../../game/handler/new-game-tap.handler.ts';
import { offerTap } from '../../game/handler/offer-tap.handler.ts';
import { handleGroupTap } from '../../group/handler/handle-group-tap.handler.ts';
import { handleTeamsTap } from '../../team/handler/handle-teams-tap.handler.ts';

import { navigate } from './navigate.handler.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { parseMenuTap } from '../../@generic/util/parse-menu-tap.util.ts';

export const handleMenuTap = Effect.fn('Bot.handleMenuTap')(function* (
    user: MenuUserInterface,
    tap: NonNullable<ReturnType<typeof parseMenuTap>>,
    messageId: number
) {
    switch (tap.family) {
        case 't': {
            return yield* handleTeamsTap(user, tap.tap, messageId);
        }
        case 'm': {
            return yield* navigate(user, tap, messageId);
        }
        case 'o': {
            return yield* offerTap(user, tap, messageId);
        }
        case 'n': {
            return yield* newGameTap(user, tap, messageId);
        }
        case 'c': {
            return yield* handleGameTap(user, tap, messageId);
        }
        case 'g': {
            return yield* handleGroupTap(user, tap, messageId);
        }
        default: {
            return tap satisfies never;
        }
    }
});
