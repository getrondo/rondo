import { isDefined } from '@rnw-community/shared';
import {
    isClosed,
    TelegramAccountService,
    TeamService,
    GroupSettingsService,
    CommunityService,
    LineupPublishService,
    type DeliveryOutcomeInterface
} from '@rondo/core';
import { LineupDeliveryStatusEnum } from '@rondo/db';
import { escapeHtml } from '@rondo/telegram';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { menuText } from '../../@generic/util/menu-text.util.ts';
import { teamsCallback } from '../../@generic/util/teams-callback.util.ts';
import { DecisionOutcomeService } from '../../approval/service/decision-outcome.service.ts';
import { asNewMessage } from '../constant/as-new-message.constant.ts';
import { overviewScreen } from '../screen/overview.screen.ts';
import { isUnsure } from '../util/is-unsure.util.ts';
import { teamsText } from '../util/teams-text.util.ts';
import { whereOf } from '../util/where-of.util.ts';

import { TeamViewService } from './team-view.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { TeamsTapInterface } from '../../@generic/interface/teams-tap.interface.ts';
import type { EditorViewInterface } from '../interface/editor-view.interface.ts';

const ticketOf = (delivery: EditorViewInterface['plan']['deliveries'][number]): string => (delivery.token ?? '').slice(0, 8);

const refusedKey = (outcome: DeliveryOutcomeInterface) => {
    if (outcome.failure?.code === 'message_gone') {
        return 'refusedGone' as const;
    }

    return outcome.isEdit ? ('refusedEdit' as const) : ('refusedSend' as const);
};

const outcomeNote = (user: MenuUserInterface, outcome: DeliveryOutcomeInterface): string | null => {
    const where = escapeHtml(whereOf(user.locale, [outcome], 'at'));
    const notes: Readonly<Record<DeliveryOutcomeInterface['status'], () => string | null>> = {
        sent: () => (outcome.chatId > 0n ? teamsText(user.locale, 'hint') : teamsText(user.locale, 'doneGroup', { where })),
        edited: () => teamsText(user.locale, 'editedGroup', { where }),
        refused: () => teamsText(user.locale, refusedKey(outcome), { where }),
        uncertain: () => null,
        busy: () => null,
        unchanged: () => null
    };

    return notes[outcome.status]();
};

export class TeamPublishService extends Context.Service<TeamPublishService>()('@rondo/bot/TeamPublishService', {
    make: Effect.gen(function* () {
        const { runConfirmed } = yield* DecisionOutcomeService;
        const teamService = yield* TeamService;
        const groupSettingsService = yield* GroupSettingsService;
        const communityService = yield* CommunityService;
        const lineupPublishService = yield* LineupPublishService;
        const telegramAccountService = yield* TelegramAccountService;
        const { planOf, loadView, showTeams } = yield* TeamViewService;

        const loadOverview = Effect.fn('TeamPublishService.loadOverview')(function* (user: MenuUserInterface, view: EditorViewInterface) {
            const { plan, row } = view;

            const base = { sessionId: row.sessionId, version: row.version, page: 0 };
            const uncertain = isClosed(view.inputs.game.status) ? [] : plan.deliveries.filter(entry => !entry.isDue && isUnsure(entry));
            const retries = yield* Effect.all(
                Array.from(uncertain, delivery =>
                    planOf(user, view, ticketOf(delivery)).pipe(
                        Effect.map(retry => [
                            {
                                text: teamsText(user.locale, 'retryTo', { where: whereOf(user.locale, [delivery], 'to') }),
                                callback_data: teamsCallback.build(base, 'X', [retry.fingerprint, ticketOf(delivery)])
                            }
                        ])
                    )
                ),
                { concurrency: 1 }
            );
            return overviewScreen(user, view, retries);
        });

        // Another admin's line-up for a group goes to the approver as a proposal of exactly this post
        const askForTeams = Effect.fn('TeamPublishService.askForTeams')(function* (
            user: MenuUserInterface,
            view: EditorViewInterface,
            isRepeat: boolean
        ) {
            const approver = yield* groupSettingsService.approverOf(user.communityId);
            const name = Option.match(approver, { onNone: () => '', onSome: found => found.name });

            if (isRepeat) {
                return { text: menuText(user.locale, 'onlyApprover', { name: escapeHtml(name) }), rows: [] };
            }

            const { row, inputs } = view;
            const nameOf = new Map(inputs.members.map(member => [member.personId, member.displayName]));
            const action = yield* teamService.propose({
                communityId: user.communityId,
                sessionId: row.sessionId,
                teams: row.state.teams.map((members, index) => ({
                    ordinal: index + 1,
                    players: members.map(personId => ({
                        personId,
                        displayName: nameOf.get(personId) ?? '',
                        isGk: row.state.keepers.includes(personId)
                    }))
                })),
                teamCount: null,
                locale: yield* communityService.groupLocaleOf(user.communityId),
                privateChatId: user.chatId,
                fallback: yield* communityService.mainGroupOf(user.communityId),
                actorPersonId: yield* telegramAccountService.personIdOf(user.tgUserId)
            });
            const outcome = yield* runConfirmed(user, action, { approver: name, summary: null, target: { where: '', isPrivate: false } });

            return { text: outcome._tag === 'done' ? '' : outcome.text, rows: outcome._tag === 'asked' ? outcome.rows : [] };
        });

        const publishAndShow = Effect.fn('TeamPublishService.publishAndShow')(function* (
            user: MenuUserInterface,
            tap: TeamsTapInterface,
            messageId: number
        ) {
            const [fingerprint, ticket] = tap.args;
            const isNew = ticket === asNewMessage;
            const view = yield* loadView(user, tap.sessionId);
            const isToGroup = view.plan.deliveries.some(delivery => delivery.chatId < 0n && (delivery.isDue || isDefined(ticket)));

            if (
                isToGroup &&
                view.plan.fingerprint === fingerprint &&
                !(yield* groupSettingsService.isApproverOf(user.tgUserId, user.communityId))
            ) {
                const { text, rows } = yield* askForTeams(user, view, isDefined(ticket));
                const asked = yield* loadView(user, tap.sessionId, { notes: [text] });
                const screen = yield* loadOverview(user, asked);

                return yield* showTeams(user, messageId, {
                    sessionId: tap.sessionId,
                    screen: { ...screen, keyboard: [...rows, ...screen.keyboard] }
                });
            }

            const published = yield* lineupPublishService
                .publish({
                    communityId: user.communityId,
                    sessionId: tap.sessionId,
                    version: tap.version,
                    fingerprint: fingerprint ?? '',
                    retryToken: isNew ? null : (ticket ?? null),
                    asNewMessage: isNew,
                    locale: yield* communityService.groupLocaleOf(user.communityId),
                    actorPersonId: yield* telegramAccountService.personIdOf(user.tgUserId),
                    approval: { _tag: 'approver', tgUserId: user.tgUserId },
                    privateChatId: user.chatId,
                    fallback: yield* communityService.mainGroupOf(user.communityId)
                })
                .pipe(
                    Effect.catchTag('ActionFailedError', failure =>
                        failure.failure.code === 'lineup_changed' ? Effect.succeed(null) : Effect.fail(failure)
                    )
                );

            if (!isDefined(published)) {
                const fresh = yield* loadView(user, tap.sessionId, { place: true });
                const changes = fresh.joinedNames.length + fresh.leftNames.length > 0;
                const isDone = !fresh.plan.deliveries.some(delivery => delivery.isDue);
                const note = changes
                    ? teamsText(user.locale, 'rosterChanged', {
                          changes: escapeHtml(
                              [...fresh.joinedNames.map(name => `+ ${name}`), ...fresh.leftNames.map(name => `− ${name}`)].join(', ')
                          )
                      })
                    : teamsText(user.locale, 'changedPreview');

                return yield* showTeams(user, messageId, {
                    sessionId: tap.sessionId,
                    screen: yield* loadOverview(user, {
                        ...fresh,
                        notes: isDone && !changes ? [] : [note],
                        after: { receipts: [], refused: [], isRefresh: !isDone || changes }
                    })
                });
            }

            const notes = published.deliveries.flatMap(outcome => outcomeNote(user, outcome) ?? []);
            const receipts = published.deliveries.flatMap(outcome =>
                outcome.status === LineupDeliveryStatusEnum.SENT || outcome.status === 'edited' ? [outcome.chatId] : []
            );
            const refused = published.deliveries.flatMap(outcome =>
                outcome.status === LineupDeliveryStatusEnum.REFUSED && refusedKey(outcome) === 'refusedEdit' ? [outcome.chatId] : []
            );
            const fresh = yield* loadView(user, tap.sessionId, { notes, after: { receipts, refused, isRefresh: false } });

            return yield* showTeams(user, messageId, { sessionId: tap.sessionId, screen: yield* loadOverview(user, fresh) });
        });

        return { loadOverview, publishAndShow };
    })
}) {
    static readonly layer = Layer.effect(TeamPublishService, TeamPublishService.make);
}
