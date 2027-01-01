import { isDefined } from '@rnw-community/shared';
import { PersonIdSchema } from '@rondo/contracts';
import { SeatService, playersOf, PersonService } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { fullAsk } from '../screen/full-ask.screen.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { TeamsTapInterface } from '../../@generic/interface/teams-tap.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

export const fullScreen = Effect.fn('Bot.fullScreen')(function* (
    user: MenuUserInterface,
    view: EditorViewInterface,
    tap: TeamsTapInterface
) {
    const seatService = yield* SeatService;
    const personService = yield* PersonService;

    const taken = yield* seatService.taken(tap.sessionId);
    const limit = view.inputs.game.capacityMax;
    const isGuests = tap.op === 'P';
    const coming = isGuests ? Number(tap.args[1]) : 1;

    if (!isDefined(limit) || taken + coming <= limit || tap.version !== view.row.version) {
        return null;
    }

    const personId = isGuests ? playersOf(view.row.state)[Number(tap.args[0])] : fromShortId(tap.args[0] ?? '', PersonIdSchema);
    const name = isDefined(personId) ? (yield* personService.namesOf([personId])).get(personId) : null;

    return fullAsk(user, view, {
        who: isGuests
            ? teamsText(user.locale, 'guestsOf', {
                  name: name ?? '?',
                  count: coming > 1 ? coming : view.roster.filter(entry => entry.hostId === personId).length + 1
              })
            : (name ?? '?'),
        taken,
        limit,
        op: tap.op,
        args: tap.args
    });
});
