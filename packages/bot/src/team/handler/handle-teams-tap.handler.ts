import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { playersOf, SessionService, syncByAdmin } from '@rondo/core';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { editorScreen } from '../screen/editor.screen.ts';
import { TeamNoticeService } from '../service/team-notice.service.ts';
import { TeamPublishService } from '../service/team-publish.service.ts';
import { TeamViewService } from '../service/team-view.service.ts';
import { teamsText } from '../util/teams-text.util.ts';

import { changeScreen } from './change-screen.handler.ts';
import { fullScreen } from './full-screen.handler.ts';
import { handlePasteTap } from './handle-paste-tap.handler.ts';
import { resultTap } from './result-tap.handler.ts';
import { tapScreen } from './tap-screen.handler.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { TeamsTapInterface } from '../../@generic/interface/teams-tap.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

const changingOps = new Set(['w', 'm', 'l', 'k', 'u', 'h', 'V', 'b', 'A', 'f', 'n', 'C', 'P', 'R', 'o', 'J']);

const isDirectRemoval = (user: MenuUserInterface, view: EditorViewInterface, tap: TeamsTapInterface): boolean => {
    const selected = playersOf(view.row.state)[Number(tap.args[0])];

    return (
        tap.op === 'r' &&
        !isDefined(view.noShows) &&
        tap.version === view.row.version &&
        !view.inputs.members.some(member => member.isGuest && member.hostId === selected) &&
        !isNotEmptyArray(view.waiting) &&
        user.now.getTime() < view.inputs.game.startsAt.getTime()
    );
};

const routedTap = Effect.fn('Bot.teamsRoutedTap')(function* (user: MenuUserInterface, tap: TeamsTapInterface, messageId: number) {
    const { publishAndShow } = yield* TeamPublishService;

    if (tap.op === 'W') {
        return yield* resultTap(user, tap, messageId);
    }

    if (tap.op === 'Q' || tap.op === 'U') {
        yield* handlePasteTap(user, tap, messageId);

        return Option.none<string>();
    }

    if (tap.op === 'X') {
        yield* publishAndShow(user, tap, messageId);

        return Option.none<string>();
    }

    return null;
});

const teamsTap = Effect.fn('Bot.teamsTap')(function* (user: MenuUserInterface, tap: TeamsTapInterface | null, messageId: number) {
    const { loadView, showTeams } = yield* TeamViewService;

    const sessionService = yield* SessionService;

    const game = isDefined(tap) ? yield* sessionService.findInCommunity(user.communityId, tap.sessionId) : Option.none();

    if (!isDefined(tap) || Option.isNone(game)) {
        return Option.some(menuText(user.locale, isDefined(tap) ? 'unknownGame' : 'stale'));
    }

    const routed = yield* routedTap(user, tap, messageId);

    if (isDefined(routed)) {
        return routed;
    }

    const view = yield* loadView(user, tap.sessionId, {
        page: tap.page,
        undo: tap.op === 'u',
        offerLevels: tap.op === 'O',
        place: tap.op === 'O',
        ...(tap.op === 'RB' ? { rebuildVersion: tap.version } : {})
    });
    const asked =
        (tap.op === 'J' && tap.args.length === 1) || (tap.op === 'P' && tap.args.length === 2) ? yield* fullScreen(user, view, tap) : null;

    if (isDefined(asked)) {
        yield* showTeams(user, messageId, { sessionId: tap.sessionId, screen: asked });

        return Option.none<string>();
    }

    const direct = isDirectRemoval(user, view, tap) ? { ...tap, op: 'R', args: [tap.args[0] ?? '', '0'] } : tap;

    if (changingOps.has(direct.op)) {
        const screen = yield* changeScreen(user, view, direct);
        if (!isDefined(screen)) {
            const state = syncByAdmin(
                view.row.state,
                view.inputs.members.map(member => member.personId)
            );
            const stale = editorScreen(user, { ...view, row: { ...view.row, state }, notes: [teamsText(user.locale, 'undoChanged')] });
            yield* showTeams(user, messageId, { sessionId: tap.sessionId, screen: stale });
            return null;
        }
        yield* showTeams(user, messageId, { sessionId: tap.sessionId, screen });

        return Option.none<string>();
    }

    const isStale = tap.version !== view.row.version && !['e', 'O', 'RB', 'Y'].includes(tap.op);
    const isGuestStep = tap.op === 'g' && !isStale;
    const shown = isStale ? { ...view, notes: [teamsText(user.locale, 'changedByOther')] } : view;
    const screen = yield* tapScreen(user, shown, isStale ? { ...tap, op: 'e' } : tap);
    yield* showTeams(user, messageId, {
        sessionId: tap.sessionId,
        screen,
        draft: isGuestStep ? { step: 'guest', host: playersOf(view.row.state)[Number(tap.args[0])] ?? 'n' } : { step: 'editor', host: null }
    });

    return Option.none<string>();
});

export const handleTeamsTap = Effect.fn('Bot.handleTeamsTap')(function* (
    user: MenuUserInterface,
    tap: TeamsTapInterface | null,
    messageId: number
) {
    const { notifyRosterChange } = yield* TeamNoticeService;

    const { offerRebuild } = yield* TeamViewService;
    const toast = yield* teamsTap(user, tap, messageId).pipe(
        Effect.catchTag('ActionFailedError', error => offerRebuild(user, messageId, error).pipe(Effect.as(null)))
    );
    if (!isDefined(toast)) {
        return Option.none<string>();
    }

    if (isDefined(tap)) {
        yield* notifyRosterChange(tap.sessionId, user.now).pipe(
            Effect.catchCause(cause =>
                Effect.logWarning('team_change_delivery_failed', failureDetails(cause), { sessionId: tap.sessionId })
            )
        );
    }

    return toast;
});
