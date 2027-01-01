import { isDefined } from '@rnw-community/shared';
import { TelegramAccountService, playersOf } from '@rondo/core';
import * as Effect from 'effect/Effect';

import { editorScreen } from '../screen/editor.screen.ts';
import { moveScreen } from '../screen/move.screen.ts';
import { TeamPublishService } from '../service/team-publish.service.ts';
import { TeamRosterService } from '../service/team-roster.service.ts';
import { TeamViewService } from '../service/team-view.service.ts';
import { hostGuestsInTeam } from '../util/host-guests-in-team.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { TeamsTapInterface } from '../../@generic/interface/teams-tap.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

const rosterOps = new Set(['P', 'R', 'o', 'J']);
const overviewOps = new Set(['A', 'V']);

export const changeScreen = Effect.fn('Bot.teamsChange')(function* (
    user: MenuUserInterface,
    view: EditorViewInterface,
    tap: TeamsTapInterface
) {
    const telegramAccountService = yield* TelegramAccountService;
    const { loadView, viewOf } = yield* TeamViewService;
    const { applyChange } = yield* TeamRosterService;
    const { loadOverview } = yield* TeamPublishService;

    const mover = playersOf(view.row.state)[Number(tap.args[0])];
    const guests = isDefined(mover) ? hostGuestsInTeam(view.row.state, view.inputs, mover).length : 0;

    if (tap.op === 'm' && isDefined(mover) && guests > 0 && !isDefined(tap.args[2]) && tap.version === view.row.version) {
        return { screen: moveScreen(user, view, { personId: mover, team: Number(tap.args[1]), guests }), toast: null };
    }

    const change = yield* applyChange({
        user,
        tap,
        inputs: view.inputs,
        actorPersonId: yield* telegramAccountService.personIdOf(user.tgUserId)
    });
    const notes = change._tag === 'stale' ? [teamsText(user.locale, 'changedByOther')] : [];
    const options = { page: tap.page, notes };
    const fresh =
        change._tag === 'changed' && !rosterOps.has(tap.op)
            ? yield* viewOf(user, { row: change.row, inputs: view.inputs }, options)
            : yield* loadView(user, tap.sessionId, options);

    return {
        screen: overviewOps.has(tap.op) ? yield* loadOverview(user, fresh) : editorScreen(user, fresh),
        toast: change._tag === 'stale' ? teamsText(user.locale, 'changedByOther') : null
    };
});
