import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { hasOpenPoll } from '@rondo/core/menu/game-history.repository';
import { postRowOf } from '@rondo/core/record/deliver-post';
import { changedCapacity } from '@rondo/core/sessions/capacity';
import * as Effect from 'effect/Effect';

import { menuText, type MenuKey } from '../menu-text';

import type { MenuUser } from '../screen.interface';
import type { Action } from '@rondo/core/actions/action.model';
import type { SessionView } from '@rondo/core/sessions/session.model';

export const changeNotes = Effect.fn('Bot.changeNotes')(function* (
    user: MenuUser,
    game: SessionView,
    action: Extract<Action, { _tag: 'update_session' }>
) {
    const changedPlaces = changedCapacity(game, action).capacityMax !== game.capacityMax;
    const changes: [boolean, MenuKey][] = [
        [isDefined(action.localTime) && action.localTime !== game.localTime, 'oldTime'],
        [isDefined(action.localDate) && action.localDate !== game.localDate, 'oldDate'],
        [isDefined(action.venueId) && action.venueId !== game.venueId, 'oldPlace'],
        [changedPlaces, 'oldPlaces']
    ];
    const stale = changes.filter(([changed]) => changed).map(([, key]) => menuText(user.locale, key));
    const hasPoll = yield* hasOpenPoll(game.id);

    const list = yield* postRowOf(game.id, 'list');
    const follows = list?.status === 'sent' ? [menuText(user.locale, 'listFollows')] : [];

    const isStale = hasPoll && isNotEmptyArray(stale);

    return isStale ? [[menuText(user.locale, 'staleIn', { what: stale.join(', ') }), ...follows].join(' ')] : follows;
});
