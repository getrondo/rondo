import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { DbService } from '@rondo/db';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { instantToLocalDate } from '../../@generic/util/instant-to-local-date.util.ts';
import { NoticeService } from '../../schedule/service/notice.service.ts';
import { ScheduleService } from '../../schedule/service/schedule.service.ts';
import { SessionDeletionService } from '../../schedule/service/session-deletion.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { PollAudienceService } from '../../signup/service/poll-audience.service.ts';
import { PollClosureService } from '../../signup/service/poll-closure.service.ts';
import { isMinimumNotice } from '../util/is-minimum-notice.util.ts';

import { ActionTargetService } from './action-target.service.ts';
import { NoticePreviewService } from './notice-preview.service.ts';

import type { ApprovalType } from '../../chat/type/approval.type.ts';
import type { ActionContextInterface } from '../interface/action-context.interface.ts';
import type { ActionSchema } from '@rondo/contracts';

type Approval = Extract<ApprovalType, { _tag: 'approver' }>;

export class SessionActionService extends Context.Service<SessionActionService>()('@rondo/core/SessionActionService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const sessions = yield* SessionService;
        const noticeService = yield* NoticeService;
        const scheduleService = yield* ScheduleService;
        const deletionService = yield* SessionDeletionService;
        const pollAudienceService = yield* PollAudienceService;
        const pollClosureService = yield* PollClosureService;
        const targets = yield* ActionTargetService;
        const previews = yield* NoticePreviewService;

        const createFrom = Effect.fn('SessionActionService.createFrom')(function* (
            action: typeof ActionSchema.cases.create_session.Type,
            { communityId, timezone, actorPersonId }: ActionContextInterface
        ) {
            return yield* db.withCommunityLock(
                { id: communityId },
                Effect.gen(function* () {
                    const existing = yield* sessions.findSameGame({ ...action, communityId, timezone });

                    if (existing._tag === 'Some') {
                        return yield* ActionFailedError.make({ failure: { code: 'game_exists', sessionId: existing.value } });
                    }

                    return yield* sessions.create({ ...action, communityId, timezone, actorPersonId });
                })
            );
        });

        const change = Effect.fn('SessionActionService.change')(function* (
            action: Extract<typeof ActionSchema.Type, { _tag: 'update_session' | 'cancel_session' }>,
            context: ActionContextInterface,
            approval: Approval
        ) {
            const { communityId, actorPersonId, groupLocale: locale } = context;
            if (!(yield* previews.isStillShown(action, context))) {
                return yield* ActionFailedError.make({ failure: { code: 'preview_changed' } });
            }
            const before = yield* sessions.require(communityId, action.sessionId);
            let openIn = '';
            let promotionSent: boolean | undefined;
            if (action._tag === 'cancel_session') {
                yield* sessions.cancel(before, action.reason, actorPersonId);
                openIn = yield* pollClosureService.close(before.id, { ...approval, closes: action.closes }, locale);
            } else if (!isMinimumNotice(action)) {
                const groups = (action.promotion?.targets ?? []).map(({ chatId, topicId }) => ({ chatId: BigInt(chatId), topicId }));
                const { promoted } = yield* scheduleService.update({ before, patch: action, timezone: context.timezone, actorPersonId });
                if (isNotEmptyArray(promoted) && isNotEmptyArray(groups)) {
                    const target = yield* sessions.require(communityId, action.sessionId);
                    promotionSent = yield* noticeService.notifyPromoted({ target, promoted, groups, locale, expanded: true });
                }
            }
            if (action.notify && isDefined(action.preview)) {
                const { html, targets: shown } = action.preview;
                yield* noticeService.deliver({
                    approval,
                    locale,
                    html,
                    targets: shown.map(target => ({ chatId: BigInt(target.chatId), topicId: target.topicId }))
                });
            }
            return {
                sessionId: action.sessionId,
                ...(isDefined(promotionSent) ? { promotionSent } : {}),
                ...(isNotEmptyString(openIn) ? { openIn } : {})
            };
        });

        const remove = Effect.fn('SessionActionService.remove')(function* (
            action: typeof ActionSchema.cases.delete_session.Type,
            context: ActionContextInterface,
            approval: Approval
        ) {
            const { communityId, actorPersonId } = context;
            const now = yield* DateTime.nowAsDate;
            yield* deletionService.deleteGame({
                communityId,
                sessionId: action.sessionId,
                today: instantToLocalDate(now, context.timezone),
                actorPersonId,
                approval: { ...approval, closes: action.closes, isClosure: action.isClosure }
            });
            return { sessionId: action.sessionId };
        });

        const forward = Effect.fn('SessionActionService.forward')(function* (
            action: typeof ActionSchema.cases.forward_poll.Type,
            context: ActionContextInterface,
            approval: Approval
        ) {
            const target = yield* targets.linkedTarget(context, action, context.requester);
            return yield* pollAudienceService.forward(action.sessionId, target, {
                resend: action.resend ?? null,
                pollId: action.pollId,
                approval
            });
        });

        return { createFrom, change, remove, forward };
    })
}) {
    static readonly layer = Layer.effect(SessionActionService, SessionActionService.make);
}
