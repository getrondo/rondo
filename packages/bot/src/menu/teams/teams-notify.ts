import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    formatSessionLabel,
    localTimeOf,
    instantToLocalDate,
    badgeOfColour,
    SessionService,
    PersonService,
    CommunityService,
    minimumPlayers,
    rebalanced,
    TeamDraftService,
    TeamInputService,
    TeamPreferenceService,
    afterStartMs,
    TeamScheduleService
} from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Option from 'effect/Option';

import { sendPrivate } from '../../context/private-chat';

import { teamsData } from './teams-callback';
import { stackRows } from './teams-editor.screen';
import { overviewScreen } from './teams-publish';
import { teamsText } from './teams-text';
import { loadView } from './teams-view';

import type { MenuUser, Screen } from '../screen.interface';

const hourMinutes = 60;
const hourMs = hourMinutes * 60_000;

interface Game {
    readonly id: string;
    readonly communityId: string;
    readonly startsAt: Date;
}

const adminUsers = Effect.fn('Bot.teamsAdminUsers')(function* (communityId: string, now: Date) {
    const teamScheduleService = yield* TeamScheduleService;
    const communityService = yield* CommunityService;

    const profile = yield* communityService.profile(communityId);
    const timezone = Option.match(profile, { onNone: () => 'Europe/Vienna', onSome: value => value.timezone });
    const admins = yield* teamScheduleService.communityAdmins(communityId);

    return admins.map((admin): MenuUser => ({
        tgUserId: admin.tgUserId,
        chatId: Number(admin.tgUserId),
        communityId,
        locale: admin.locale,
        now,
        today: instantToLocalDate(now, timezone),
        nowTime: localTimeOf(now, timezone),
        timezone
    }));
});

const sendScreen = Effect.fn('Bot.sendTeamsScreen')(function* (user: MenuUser, screen: Screen) {
    return yield* sendPrivate(user.chatId, screen.text, {
        parse_mode: 'HTML',
        disable_notification: true,
        link_preview_options: { is_disabled: true },
        reply_markup: { inline_keyboard: stackRows(screen.keyboard) }
    }).pipe(
        Effect.as(true),
        Effect.catchTag('TelegramApiError', error =>
            Effect.logWarning('[teams] admin not reached', { isUncertain: error.isUncertain }).pipe(Effect.as(error.isUncertain))
        )
    );
});

const labelOf = (locale: MenuUser['locale'], game: Parameters<typeof formatSessionLabel>[1]) =>
    escapeHtml(formatSessionLabel(locale, game));

export const proposeTeamsFor = Effect.fn('Bot.proposeTeamsFor')(function* (game: Game, now: Date) {
    const teamPreferenceService = yield* TeamPreferenceService;
    const teamDraftService = yield* TeamDraftService;
    const teamScheduleService = yield* TeamScheduleService;
    const teamInputService = yield* TeamInputService;

    const settings = yield* teamPreferenceService.settings(game.communityId);
    const hour = Math.floor(now.getTime() / hourMs) * hourMs;
    const isDue = game.startsAt.getTime() - hour < (settings.leadMinutes + hourMinutes) * 60_000 && now < game.startsAt;
    const existing = yield* teamDraftService.load(game.id);

    if (
        !isDue ||
        (yield* teamScheduleService.hasStoredTeams(game.id)) ||
        (Option.isSome(existing) && !(yield* teamScheduleService.canPropose(game.id, now)))
    ) {
        return 'skipped';
    }

    const inputs = yield* teamInputService.load(game.communityId, game.id);
    const admins = yield* adminUsers(game.communityId, now);

    if (!isNotEmptyArray(admins)) {
        return 'skipped';
    }

    if (inputs.players.length < minimumPlayers) {
        if (yield* teamScheduleService.claimFewNotice(game.communityId, game.id)) {
            for (const admin of admins) {
                yield* sendScreen(admin, {
                    text: teamsText(admin.locale, 'few', { label: labelOf(admin.locale, inputs.game), count: inputs.players.length }),
                    keyboard: []
                });
            }
        }

        return 'few';
    }

    yield* Option.isNone(existing) ? teamDraftService.create(inputs, null) : teamDraftService.prepareProposal(inputs, existing.value);

    if (!(yield* teamScheduleService.claimProposal(game.id, now))) {
        return 'skipped';
    }

    let isReached = false;
    const noteDelivery = Effect.onExit((exit: Exit.Exit<boolean>) => {
        const heard = Exit.isSuccess(exit) ? exit.value : Exit.hasInterrupts(exit);
        if (isReached || !heard) {
            return Effect.void;
        }

        isReached = true;
        return teamScheduleService
            .recordProposalReached(game.communityId, game.id, now)
            .pipe(Effect.catchCause(cause => Effect.logError('[teams] reached proposal not noted', cause)));
    });
    const send = Effect.gen(function* () {
        for (const admin of admins) {
            yield* loadView(admin, game.id, { offerLevels: true }).pipe(
                Effect.flatMap(view => overviewScreen(admin, view)),
                Effect.flatMap(screen => sendScreen(admin, screen).pipe(noteDelivery)),
                Effect.catchCause(cause => Effect.logError('[teams] proposal screen failed', cause))
            );
        }

        return isReached ? 'proposed' : 'skipped';
    });

    return yield* send.pipe(
        Effect.onExit(() => (isReached ? Effect.void : teamScheduleService.releaseProposal(game.id).pipe(Effect.orDie)))
    );
});

const changesText = (names: (personId: string) => string, joined: readonly string[], left: readonly string[]): string =>
    [
        ...(isNotEmptyArray(joined) ? [`+${joined.length}: ${joined.map(personId => names(personId)).join(', ')}`] : []),
        ...(isNotEmptyArray(left) ? [`−${left.length}: ${left.map(personId => names(personId)).join(', ')}`] : [])
    ].join('. ');

export const notifyRosterChange = Effect.fn('Bot.notifyRosterChange')(function* (sessionId: string, now: Date) {
    const teamDraftService = yield* TeamDraftService;
    const teamScheduleService = yield* TeamScheduleService;
    const personService = yield* PersonService;
    const sessionService = yield* SessionService;

    const game = yield* sessionService.get(sessionId);
    const before = yield* teamDraftService.load(sessionId);
    const previous = Option.match(before, { onNone: () => null, onSome: row => row.notifiedAt });

    if (
        Option.isNone(game) ||
        now.getTime() > game.value.startsAt.getTime() + afterStartMs ||
        !(yield* teamScheduleService.claimNotice(sessionId, now, game.value.startsAt))
    ) {
        return false;
    }

    const opened = yield* teamDraftService.open(game.value.communityId, sessionId, null);
    const { joined, left } = opened.row.state;

    if (!isNotEmptyArray(joined) && !isNotEmptyArray(left)) {
        yield* teamScheduleService.releaseNotice(sessionId, now, previous);

        return false;
    }

    const cleared = yield* teamDraftService.change(
        { sessionId, version: opened.row.version, key: `notice:${now.getTime()}`, actorPersonId: null },
        state => Effect.succeed({ ...state, joined: [], left: [] })
    );

    if (cleared._tag !== 'changed') {
        yield* teamScheduleService.releaseNotice(sessionId, now, previous);

        return false;
    }

    const proposal = rebalanced(opened.inputs, cleared.row.state);
    const known = yield* personService.namesOf([...joined, ...left, ...opened.inputs.members.map(member => member.personId)]);
    const names = (personId: string) => escapeHtml(known.get(personId) ?? '?');
    const base = { sessionId, version: cleared.row.version, page: 0 };
    const reached: boolean[] = [];

    for (const admin of yield* adminUsers(game.value.communityId, now)) {
        const teams = proposal.teams.map(
            (members, team) =>
                `${badgeOfColour(proposal.colours[team])?.badge ?? `${team + 1}.`} ${members.map(personId => names(personId)).join(', ')}`
        );

        const isReached = yield* sendScreen(admin, {
            text: [
                teamsText(admin.locale, 'title', { label: labelOf(admin.locale, opened.inputs.game) }),
                teamsText(admin.locale, 'readapt', { changes: changesText(names, joined, left) }),
                teamsText(admin.locale, 'readaptReady'),
                ...teams
            ].join('\n'),
            keyboard: [
                [
                    {
                        text: teamsText(admin.locale, isDefined(opened.row.publishedAt) ? 'acceptSend' : 'accept'),
                        callback_data: teamsData(base, 'A')
                    }
                ],
                [
                    { text: teamsText(admin.locale, 'rebalanceScratch'), callback_data: teamsData(base, 'f') },
                    { text: teamsText(admin.locale, 'edit'), callback_data: teamsData(base, 'e') }
                ]
            ]
        });
        reached.push(isReached);
    }

    if (!reached.includes(true)) {
        yield* teamDraftService.change(
            { sessionId, version: cleared.row.version, key: `unheard:${now.getTime()}`, actorPersonId: null },
            state => Effect.succeed({ ...state, joined: [...joined, ...state.joined], left: [...left, ...state.left] })
        );
        yield* teamScheduleService.releaseNotice(sessionId, now, previous);

        return false;
    }

    return true;
});

export const rosterChanged = Effect.fn('Bot.teamsRosterChanged')(function* (sessionId: string, now: Date) {
    const teamDraftService = yield* TeamDraftService;

    const draft = yield* teamDraftService.load(sessionId);

    if (Option.isNone(draft)) {
        return;
    }

    yield* teamDraftService.markRosterChanged(sessionId, now);
    yield* notifyRosterChange(sessionId, now);
});
