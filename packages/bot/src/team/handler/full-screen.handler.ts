import { isDefined } from '@rnw-community/shared';
import { SeatService, playersOf, PersonService } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { fullAsk } from '../screen/full-ask.screen.ts';
import { TeamViewService } from '../service/team-view.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { TeamsTapInterface } from '../../@generic/interface/teams-tap.interface.ts';

export const fullScreen = Effect.fn('Bot.fullScreen')(function* (user: MenuUserInterface, tap: TeamsTapInterface) {
    const { loadView } = yield* TeamViewService;
    const seatService = yield* SeatService;
    const personService = yield* PersonService;

    const view = yield* loadView(user, tap.sessionId, { page: tap.page });
    const taken = yield* seatService.taken(tap.sessionId);
    const limit = view.inputs.game.capacityMax;
    const isGuests = tap.op === 'P';
    const coming = isGuests ? Number(tap.args[1]) : 1;

    if (!isDefined(limit) || taken + coming <= limit || tap.version !== view.row.version) {
        return null;
    }

    const personId = isGuests ? (playersOf(view.row.state)[Number(tap.args[0])] ?? '') : (fromShortId(tap.args[0] ?? '') ?? '');
    const names = yield* personService.namesOf([personId]);
    const name = names.get(personId) ?? '?';

    return fullAsk(user, view, {
        who: name,
        taken,
        limit,
        op: tap.op,
        args: tap.args
    });
});
