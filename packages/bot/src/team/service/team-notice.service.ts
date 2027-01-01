import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import {
    TeamScheduleService,
    CommunityService,
    instantToLocalDate,
    localTimeOf,
    formatSessionLabel,
    TeamDraftService,
    PersonService,
    SessionService,
    afterStartMs,
    rebalanced,
    badgeOfColour
} from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { stackRows } from '../util/stack-rows.util.ts';
import { teamsText } from '../util/teams-text.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { SessionIdType, CommunityIdType, PersonIdType } from '@rondo/contracts';

const changesText = (names: (personId: PersonIdType) => string, joined: readonly PersonIdType[], left: readonly PersonIdType[]): string =>
    [
        ...(isNotEmptyArray(joined) ? [`+${joined.length}: ${joined.map(personId => names(personId)).join(', ')}`] : []),
        ...(isNotEmptyArray(left) ? [`−${left.length}: ${left.map(personId => names(personId)).join(', ')}`] : [])
    ].join('. ');

export class TeamNoticeService extends Context.Service<TeamNoticeService>()('@rondo/bot/TeamNoticeService', {
    make: Effect.gen(function* () {
        const teamScheduleService = yield* TeamScheduleService;
        const communityService = yield* CommunityService;

        const teamDraftService = yield* TeamDraftService;
        const personService = yield* PersonService;
        const sessionService = yield* SessionService;
        const { sendPrivate } = yield* PrivateChatService;

        const adminUsers = Effect.fn('TeamNoticeService.adminUsers')(function* (communityId: CommunityIdType, now: Date) {
            const profile = yield* communityService.profile(communityId);
            const timezone = Option.match(profile, { onNone: () => 'Europe/Vienna', onSome: value => value.timezone });
            const admins = yield* teamScheduleService.communityAdmins(communityId);

            return admins.map((admin): MenuUserInterface => ({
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

        const sendScreen = Effect.fn('TeamNoticeService.sendScreen')(function* (user: MenuUserInterface, screen: ScreenInterface) {
            return yield* sendPrivate(user.chatId, screen.text, {
                parse_mode: 'HTML',
                disable_notification: true,
                link_preview_options: { is_disabled: true },
                reply_markup: { inline_keyboard: stackRows(screen.keyboard) }
            }).pipe(
                Effect.as(true),
                Effect.catchTag('TelegramApiError', error =>
                    Effect.logWarning('team_admin_unreachable', failureDetails(error), { communityId: user.communityId }).pipe(
                        Effect.as(error.isUncertain)
                    )
                )
            );
        });

        const notifyRosterChange = Effect.fn('TeamNoticeService.notifyRosterChange')(function* (sessionId: SessionIdType, now: Date) {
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
            const names = (personId: PersonIdType) => escapeHtml(known.get(personId) ?? '?');
            const base = { sessionId, version: cleared.row.version, page: 0 };

            const admins = yield* adminUsers(game.value.communityId, now);
            const reached = yield* Effect.all(
                Array.from(admins, admin => {
                    const teams = proposal.teams.map(
                        (members, team) =>
                            `${badgeOfColour(proposal.colours[team])?.badge ?? `${team + 1}.`} ${members.map(personId => names(personId)).join(', ')}`
                    );

                    return sendScreen(admin, {
                        text: [
                            teamsText(admin.locale, 'title', { label: escapeHtml(formatSessionLabel(admin.locale, opened.inputs.game)) }),
                            teamsText(admin.locale, 'readapt', { changes: changesText(names, joined, left) }),
                            teamsText(admin.locale, 'readaptReady'),
                            ...teams
                        ].join('\n'),
                        keyboard: [
                            [
                                {
                                    text: teamsText(admin.locale, isDefined(opened.row.publishedAt) ? 'acceptSend' : 'accept'),
                                    callback_data: teamsCallback.build(base, 'A')
                                }
                            ],
                            [
                                { text: teamsText(admin.locale, 'rebalanceScratch'), callback_data: teamsCallback.build(base, 'f') },
                                { text: teamsText(admin.locale, 'edit'), callback_data: teamsCallback.build(base, 'e') }
                            ]
                        ]
                    });
                }),
                { concurrency: 1 }
            );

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

        const rosterChanged = Effect.fn('TeamNoticeService.rosterChanged')(function* (sessionId: SessionIdType, now: Date) {
            const draft = yield* teamDraftService.load(sessionId);

            if (Option.isNone(draft)) {
                return;
            }

            yield* teamDraftService.markRosterChanged(sessionId, now);
            yield* notifyRosterChange(sessionId, now);
        });

        return { adminUsers, sendScreen, notifyRosterChange, rosterChanged };
    })
}) {
    static readonly layer = Layer.effect(TeamNoticeService, TeamNoticeService.make);
}
