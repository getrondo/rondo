import { isDefined } from '@rnw-community/shared';
import { SignupStatusEnum } from '@rondo/contracts';
import { countOf, TelegramAccountService, playersOf } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Effect from 'effect/Effect';

import { editorScreen } from '../screen/editor.screen.ts';
import { moveScreen } from '../screen/move.screen.ts';
import { TeamPublishService } from '../service/team-publish.service.ts';
import { TeamRosterService } from '../service/team-roster.service.ts';
import { TeamViewService } from '../service/team-view.service.ts';
import { hostGuestsInTeam } from '../util/host-guests-in-team.util.ts';
import { playerName } from '../util/player-name.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { TeamsTapInterface } from '../../@generic/interface/teams-tap.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

const swapReceipt = (before: EditorViewInterface, tap: TeamsTapInterface): string[] => {
    const players = playersOf(before.row.state);
    const first = players[Number(tap.args[0])];
    const second = players[Number(tap.args[1])];
    if (!isDefined(first) || !isDefined(second) || before.row.state.pending.includes(first) || before.row.state.pending.includes(second)) {
        return [];
    }
    return [`${escapeHtml(playerName(before, first))} ↔ ${escapeHtml(playerName(before, second))}`];
};

const rosterReceipt = (
    user: MenuUserInterface,
    tap: TeamsTapInterface,
    { before, after }: { readonly before: EditorViewInterface; readonly after: EditorViewInterface }
): string[] => {
    const { op } = tap;
    if (op === 'n' && before.row.state.teams.length !== after.row.state.teams.length) {
        return [teamsText(user.locale, 'teamCountSaved', { count: countOf(user.locale, 'team', after.row.state.teams.length) })];
    }
    if (op === 'w') {
        return swapReceipt(before, tap);
    }
    const undo = op === 'u';
    const action = (undo ? before : after).row.state.history[0]?.roster;
    if (!isDefined(action) || !['P', 'o', 'u'].includes(op)) {
        return [];
    }
    const seat = after.roster.find(entry => entry.personId === action.personId);
    const name = escapeHtml(seat?.displayName ?? playerName(before, action.personId));
    if (action._tag === 'guest') {
        return [undo ? teamsText(user.locale, 'guestUndone', { name }) : `➕ ${name}`];
    }
    if (action._tag === 'attendance') {
        return [teamsText(user.locale, after.noShows?.has(action.personId) === true ? 'noShowSaved' : 'nowPlaying', { name })];
    }

    const promoted = after.roster.find(entry => entry.personId === action.promoted && entry.status === SignupStatusEnum.IN);
    if (undo && seat?.status !== SignupStatusEnum.WAITLISTED) {
        return seat?.status === SignupStatusEnum.IN ? [teamsText(user.locale, 'nowPlaying', { name })] : [];
    }
    if (!isDefined(promoted)) {
        return [teamsText(user.locale, undo ? 'nowWaiting' : 'noShowSaved', { name })];
    }
    return [teamsText(user.locale, undo ? 'returnedToQueue' : 'promoted', { name, next: escapeHtml(promoted.displayName) })];
};

const rosterOps = new Set(['P', 'R', 'o', 'J', 'u']);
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

    if (tap.op === 'u' && view.plan.isRosterProtected && isDefined(view.row.state.history[0]?.roster)) {
        return null;
    }
    const mover = playersOf(view.row.state)[Number(tap.args[0])];
    const guests = isDefined(mover) ? hostGuestsInTeam(view.row.state, view.inputs, mover).length : 0;

    if (tap.op === 'm' && isDefined(mover) && guests > 0 && !isDefined(tap.args[2]) && tap.version === view.row.version) {
        return moveScreen(user, view, { personId: mover, team: Number(tap.args[1]), guests });
    }

    const change = yield* applyChange({
        user,
        tap,
        inputs: view.inputs,
        actorPersonId: yield* telegramAccountService.personIdOf(user.tgUserId)
    }).pipe(
        Effect.catchTag('ActionFailedError', error =>
            tap.op === 'u' && ['game_over', 'lineup_changed'].includes(error.failure.code) ? Effect.succeed(null) : Effect.fail(error)
        )
    );
    if (!isDefined(change) || (tap.op === 'u' && change._tag === 'stale')) {
        return null;
    }
    const notes = change._tag === 'stale' ? [teamsText(user.locale, 'changedByOther')] : [];
    const options = { page: tap.page, notes };
    const fresh =
        change._tag === 'changed' && !rosterOps.has(tap.op)
            ? yield* viewOf(user, { row: change.row, inputs: view.inputs }, options)
            : yield* loadView(user, tap.sessionId, options);

    const receipt = change._tag === 'changed' ? rosterReceipt(user, tap, { before: view, after: fresh }) : notes;
    return overviewOps.has(tap.op) ? yield* loadOverview(user, fresh) : editorScreen(user, { ...fresh, notes: receipt });
});
