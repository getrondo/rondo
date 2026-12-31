import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { PostDeliveryService, changedCapacity, type SessionViewInterface, PollPostService } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { menuText, type MenuKey } from '../menu-text';

import type { MenuUser } from '../screen.interface';
import type { ActionSchema } from '@rondo/contracts';

export const changeNotes = Effect.fn('Bot.changeNotes')(function* (
    user: MenuUser,
    game: SessionViewInterface,
    action: typeof ActionSchema.cases.update_session.Type
) {
    const postDeliveryService = yield* PostDeliveryService;
    const pollPostService = yield* PollPostService;

    const changedPlaces = changedCapacity(game, action).capacityMax !== game.capacityMax;
    const changes: [boolean, MenuKey][] = [
        [isDefined(action.localTime) && action.localTime !== game.localTime, 'oldTime'],
        [isDefined(action.localDate) && action.localDate !== game.localDate, 'oldDate'],
        [isDefined(action.venueId) && action.venueId !== game.venueId, 'oldPlace'],
        [changedPlaces, 'oldPlaces']
    ];
    const stale = changes.filter(([changed]) => changed).map(([, key]) => menuText(user.locale, key));
    const hasPoll = yield* pollPostService.hasOpenPoll(game.id);

    const list = yield* postDeliveryService.rowOf(game.id, 'list');
    const follows = list?.status === 'sent' ? [menuText(user.locale, 'listFollows')] : [];

    const isStale = hasPoll && isNotEmptyArray(stale);

    return isStale ? [[menuText(user.locale, 'staleIn', { what: stale.join(', ') }), ...follows].join(' ')] : follows;
});
