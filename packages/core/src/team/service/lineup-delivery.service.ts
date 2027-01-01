import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { DbService, lineupDelivery, session, teamDraft, messageRef, LineupDeliveryStatusEnum, MessagePurposeEnum } from '@rondo/db';
import { and, eq, isNotNull } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { causeCodes } from '../../@generic/util/cause-codes.util.ts';
import { failureOf } from '../../@generic/util/failure-of.util.ts';
import { plainText } from '../../@generic/util/plain-text.util.ts';
import { ChatService } from '../../chat/service/chat.service.ts';
import { ownPublish } from '../../lineup/util/own-publish.util.ts';
import { isClosed } from '../../session/util/is-closed.util.ts';

import type { ApprovalType } from '../../chat/type/approval.type.ts';
import type { ClaimInterface } from '../interface/claim.interface.ts';
import type { DeliveryOutcomeInterface } from '../interface/delivery-outcome.interface.ts';
import type { PlannedDeliveryInterface } from '../interface/planned-delivery.interface.ts';
import type { SessionIdType, CommunityIdType, ActionFailureSchema } from '@rondo/contracts';

const notModified = /message is not modified/iu;

const notFound = /message to edit not found/iu;

const answered = (receipt: Partial<typeof lineupDelivery.$inferInsert>, result: DeliveryOutcomeInterface) => ({ receipt, result });

export class LineupDeliveryService extends Context.Service<LineupDeliveryService>()('@rondo/core/LineupDeliveryService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const chatService = yield* ChatService;

        const isGameOpen = Effect.fn('LineupDeliveryService.isGameOpen')(function* (sessionId: SessionIdType) {
            const [game] = yield* db.select({ status: session.status }).from(session).where(eq(session.id, sessionId));

            return isDefined(game) && !isClosed(game.status);
        });

        const sendOne = Effect.fn('LineupDeliveryService.sendOne')(function* (
            delivery: PlannedDeliveryInterface,
            approval: ApprovalType | null
        ) {
            const link = isDefined(delivery.link) ? { link: delivery.link } : {};
            return yield* chatService
                .write({
                    target: delivery,
                    approval,
                    content: isDefined(delivery.messageId)
                        ? { _tag: 'edit', messageId: delivery.messageId, html: delivery.html, ...link }
                        : { _tag: 'text', html: delivery.html, hasLinkPreview: false, ...link }
                })
                .pipe(
                    Effect.map(
                        ({ messageId }) =>
                            ({
                                messageId,
                                status: isDefined(delivery.messageId) ? 'edited' : LineupDeliveryStatusEnum.SENT
                            }) as const
                    )
                );
        });

        const deliver = Effect.fn('LineupDeliveryService.deliver')(function* <Failure, Requirements>({
            communityId,
            sessionId,
            claim,
            publishToken,
            approval,
            onPosted
        }: {
            readonly communityId: CommunityIdType;
            readonly sessionId: SessionIdType;
            readonly claim: ClaimInterface;
            readonly publishToken: string;
            readonly approval: ApprovalType | null;
            readonly onPosted: Effect.Effect<void, Failure, Requirements>;
        }) {
            const { delivery } = claim;
            const where = and(
                eq(lineupDelivery.sessionId, sessionId),
                eq(lineupDelivery.chatId, delivery.chatId),
                eq(lineupDelivery.token, claim.token)
            );
            const outcome = (
                status: DeliveryOutcomeInterface['status'],
                failure: typeof ActionFailureSchema.Type | null
            ): DeliveryOutcomeInterface => ({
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
                        .set({ status: isDefined(delivery.messageId) ? LineupDeliveryStatusEnum.SENT : LineupDeliveryStatusEnum.REFUSED })
                        .where(where);

                    return outcome(LineupDeliveryStatusEnum.REFUSED, { code: 'game_over' });
                }

                return null;
            });

            const send = sendOne(delivery, approval).pipe(
                Effect.map(done =>
                    answered(
                        {
                            status: LineupDeliveryStatusEnum.SENT,
                            messageId: done.messageId,
                            text: delivery.text,
                            topicId: delivery.topicId
                        },
                        outcome(done.status, null)
                    )
                ),
                Effect.catchTags({
                    ActionFailedError: ({ failure }) =>
                        Effect.succeed(
                            answered(
                                {
                                    status: isDefined(delivery.messageId) ? LineupDeliveryStatusEnum.SENT : LineupDeliveryStatusEnum.REFUSED
                                },
                                outcome(LineupDeliveryStatusEnum.REFUSED, failure)
                            )
                        ),
                    TelegramApiError: error => {
                        if (notModified.test(error.description)) {
                            return Effect.succeed(
                                answered({ status: LineupDeliveryStatusEnum.SENT, text: delivery.text }, outcome('edited', null))
                            );
                        }

                        const status = error.isUncertain ? LineupDeliveryStatusEnum.UNCERTAIN : LineupDeliveryStatusEnum.REFUSED;
                        const isGone = notFound.test(error.description);
                        const failure: typeof ActionFailureSchema.Type = isGone ? { code: 'message_gone' } : failureOf(error);
                        const isKept = status === LineupDeliveryStatusEnum.REFUSED && isDefined(delivery.messageId) && !isGone;

                        // A refused send as a new message keeps the id of the message that is still in the group
                        return Effect.logWarning('lineup_delivery_failed', causeCodes(error), { isUncertain: error.isUncertain }).pipe(
                            Effect.as(
                                answered(
                                    { status: isKept ? LineupDeliveryStatusEnum.SENT : status, ...(isGone ? { messageId: null } : {}) },
                                    outcome(status, failure)
                                )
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
                        const rows = yield* db
                            .update(lineupDelivery)
                            .set(receipt)
                            .where(where)
                            .returning({ chatId: lineupDelivery.chatId });

                        if (isNotEmptyArray(rows) && (result.status === LineupDeliveryStatusEnum.SENT || result.status === 'edited')) {
                            yield* onPosted;
                        }

                        return rows;
                    })
                );

                return isNotEmptyArray(saved) ? result : outcome(LineupDeliveryStatusEnum.UNCERTAIN, null);
            });

            return yield* delivered.pipe(
                Effect.catchCause(cause =>
                    Effect.logError('lineup_receipt_failed', causeCodes(cause), { sessionId }).pipe(
                        Effect.as(outcome(LineupDeliveryStatusEnum.UNCERTAIN, null))
                    )
                )
            );
        });

        const recordCopy = Effect.fn('LineupDeliveryService.recordCopy')(function* (input: {
            readonly communityId: CommunityIdType;
            readonly chatId: bigint;
            readonly messageId: number;
            readonly text: string;
        }) {
            const delivered = yield* db
                .select({ sessionId: lineupDelivery.sessionId, text: lineupDelivery.text })
                .from(lineupDelivery)
                .innerJoin(session, eq(session.id, lineupDelivery.sessionId))
                .where(and(eq(session.communityId, input.communityId), isNotNull(lineupDelivery.text)));
            const origin = delivered.find(row => {
                const posted = plainText(row.text ?? '');

                return isNotEmptyString(posted) && input.text.trim().endsWith(posted);
            });

            if (isDefined(origin)) {
                yield* db
                    .insert(messageRef)
                    .values({
                        chatId: input.chatId,
                        messageId: input.messageId,
                        purpose: MessagePurposeEnum.LINEUP,
                        entityType: 'session',
                        entityId: origin.sessionId
                    })
                    .onConflictDoNothing();
            }
        });

        return { isGameOpen, deliver, recordCopy };
    })
}) {
    static readonly layer = Layer.effect(LineupDeliveryService, LineupDeliveryService.make);
}
