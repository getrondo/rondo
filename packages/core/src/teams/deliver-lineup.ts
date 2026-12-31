import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { DbService, lineupDelivery, session, teamDraft } from '@rondo/db';
import { and, eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { failureOf } from '../@generic/util/failure-of.util.ts';
import { ChatService } from '../chat/service/chat.service.ts';
import { ownPublish } from '../lineup/util/own-publish.util.ts';
import { isClosed } from '../session/util/is-closed.util.ts';

import type { ApprovalType } from '../chat/type/approval.type.ts';
import type { DeliveryOutcome, PlannedDelivery } from './interface/publish.interface';
import type { ActionFailureSchema } from '@rondo/contracts';

const notModified = /message is not modified/iu;
const notFound = /message to edit not found/iu;

export interface Claim {
    readonly delivery: PlannedDelivery;
    readonly token: string;
}

export const isGameOpen = Effect.fn('Core.isGameOpenForLineup')(function* (sessionId: string) {
    const db = yield* DbService;
    const [game] = yield* db.select({ status: session.status }).from(session).where(eq(session.id, sessionId));

    return isDefined(game) && !isClosed(game.status);
});

const sendOne = Effect.fn('Core.sendOne')(function* (delivery: PlannedDelivery, approval: ApprovalType | null) {
    const chatService = yield* ChatService;
    return yield* chatService
        .write({
            target: delivery,
            approval,
            content: isDefined(delivery.messageId)
                ? { _tag: 'edit', messageId: delivery.messageId, html: delivery.html }
                : { _tag: 'text', html: delivery.html, hasLinkPreview: false }
        })
        .pipe(
            Effect.map(({ messageId }) => ({ messageId, status: isDefined(delivery.messageId) ? ('edited' as const) : ('sent' as const) }))
        );
});

export const deliverOne = Effect.fn('Core.deliverLineup')(function* <Failure, Requirements>({
    communityId,
    sessionId,
    claim,
    publishToken,
    approval,
    onPosted
}: {
    readonly communityId: string;
    readonly sessionId: string;
    readonly claim: Claim;
    readonly publishToken: string;
    readonly approval: ApprovalType | null;
    readonly onPosted: Effect.Effect<void, Failure, Requirements>;
}) {
    const db = yield* DbService;
    const { delivery } = claim;
    const where = and(
        eq(lineupDelivery.sessionId, sessionId),
        eq(lineupDelivery.chatId, delivery.chatId),
        eq(lineupDelivery.token, claim.token)
    );
    const outcome = (status: DeliveryOutcome['status'], failure: typeof ActionFailureSchema.Type | null): DeliveryOutcome => ({
        chatId: delivery.chatId,
        title: delivery.title,
        status,
        failure,
        isEdit: isDefined(delivery.messageId)
    });
    const checked = Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;
        const [draft] = yield* db
            .update(teamDraft)
            .set({ publishAt: now })
            .where(ownPublish(sessionId, publishToken))
            .returning({ sessionId: teamDraft.sessionId });
        const [own] = isDefined(draft)
            ? yield* db.update(lineupDelivery).set({ updatedAt: now }).where(where).returning({ chatId: lineupDelivery.chatId })
            : [];

        if (!isDefined(own)) {
            return outcome('busy', null);
        }

        if (!(yield* isGameOpen(sessionId))) {
            yield* db
                .update(lineupDelivery)
                .set({ status: isDefined(delivery.messageId) ? 'sent' : 'refused' })
                .where(where);

            return outcome('refused', { code: 'game_over' });
        }

        return null;
    });
    const answered = (receipt: Partial<typeof lineupDelivery.$inferInsert>, result: DeliveryOutcome) => ({ receipt, result });
    const send = sendOne(delivery, approval).pipe(
        Effect.map(done =>
            answered(
                { status: 'sent', messageId: done.messageId, text: delivery.text, topicId: delivery.topicId },
                outcome(done.status, null)
            )
        ),
        Effect.catchTags({
            ActionFailedError: ({ failure }) =>
                Effect.succeed(answered({ status: isDefined(delivery.messageId) ? 'sent' : 'refused' }, outcome('refused', failure))),
            TelegramApiError: error => {
                if (notModified.test(error.description)) {
                    return Effect.succeed(answered({ status: 'sent', text: delivery.text }, outcome('edited', null)));
                }

                const status = error.isUncertain ? 'uncertain' : 'refused';
                const isGone = notFound.test(error.description);
                const failure: typeof ActionFailureSchema.Type = isGone ? { code: 'message_gone' } : failureOf(error);
                const isKept = status === 'refused' && isDefined(delivery.messageId) && !isGone;

                // A refused send as a new message keeps the id of the message that is still in the group
                return Effect.logWarning('[teams] line-up not delivered', error.description).pipe(
                    Effect.as(
                        answered({ status: isKept ? 'sent' : status, ...(isGone ? { messageId: null } : {}) }, outcome(status, failure))
                    )
                );
            }
        })
    );
    const delivered = Effect.gen(function* () {
        const stopped = yield* db.withCommunityLock({ id: communityId }, checked);

        if (isDefined(stopped)) {
            return stopped;
        }

        const { receipt, result } = yield* send;
        const saved = yield* db.withCommunityLock(
            { id: communityId },
            Effect.gen(function* () {
                const rows = yield* db.update(lineupDelivery).set(receipt).where(where).returning({ chatId: lineupDelivery.chatId });

                if (isNotEmptyArray(rows) && (result.status === 'sent' || result.status === 'edited')) {
                    yield* onPosted;
                }

                return rows;
            })
        );

        return isNotEmptyArray(saved) ? result : outcome('uncertain', null);
    });

    return yield* delivered.pipe(
        Effect.catchCause(cause => Effect.logError('[teams] lineup receipt not saved', cause).pipe(Effect.as(outcome('uncertain', null))))
    );
});
