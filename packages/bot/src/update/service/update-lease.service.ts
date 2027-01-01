import { isNotEmptyArray, isDefined } from '@rnw-community/shared';
import { addMillis, blocked, requestLeaseMs } from '@rondo/core';
import { DbService, processedUpdate, telegramPoll } from '@rondo/db';
import { TelegramApiError, TelegramService } from '@rondo/telegram';
import { sql, isNull, lt, lte, and, eq, gt, notExists } from 'drizzle-orm';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';

import { maxAttempts } from '../constant/max-attempts.constant.ts';
import { UpdateInProgressError } from '../error/update-in-progress.error.ts';

const sends = new Set(['sendMessage', 'sendRichMessage', 'sendPoll', 'forwardMessage']);

export class UpdateLeaseService extends Context.Service<UpdateLeaseService>()('@rondo/bot/UpdateLeaseService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const claimUpdate = Effect.fn('UpdateLeaseService.claimUpdate')(function* (updateId: number, pollId: string | null) {
            const at = yield* DateTime.nowAsDate;
            // A poll answer has no chat id. Let Telegram redeliver it without spending a lease attempt
            // while a send awaits its receipt, for up to 65 seconds per reservation
            if (isDefined(pollId)) {
                const known = db.select({ id: telegramPoll.pollId }).from(telegramPoll).where(eq(telegramPoll.pollId, pollId));
                const [sending] = yield* db
                    .select({ id: telegramPoll.pollId })
                    .from(telegramPoll)
                    .where(and(notExists(known), eq(telegramPoll.messageId, 0), gt(telegramPoll.createdAt, addMillis(at, -requestLeaseMs))))
                    .limit(1);
                if (isDefined(sending)) {
                    return yield* UpdateInProgressError.make({ updateId });
                }
            }
            const [claimed] = yield* db
                .insert(processedUpdate)
                .values({ updateId, at })
                .onConflictDoUpdate({
                    target: processedUpdate.updateId,
                    set: { attempts: sql`${processedUpdate.attempts} + 1`, at },
                    setWhere: sql`${isNull(processedUpdate.doneAt)}
                and ${lt(processedUpdate.attempts, maxAttempts)}
                and ${lte(processedUpdate.at, addMillis(at, -requestLeaseMs))}`
                })
                .returning({
                    updateId: processedUpdate.updateId,
                    guestSessionId: processedUpdate.guestSessionId,
                    promotedPersonIds: processedUpdate.promotedPersonIds
                });

            if (isDefined(claimed)) {
                return yield* Effect.succeedSome(claimed);
            }

            const [running] = yield* db
                .select({ updateId: processedUpdate.updateId })
                .from(processedUpdate)
                .where(
                    and(
                        eq(processedUpdate.updateId, updateId),
                        isNull(processedUpdate.doneAt),
                        lt(processedUpdate.attempts, maxAttempts),
                        gt(processedUpdate.at, addMillis(at, -requestLeaseMs))
                    )
                );

            return yield* isDefined(running) ? UpdateInProgressError.make({ updateId }) : Effect.succeedNone;
        });

        // Claim before the first send. A lost Telegram reply or lease settlement must never trigger a second mention.
        const claimPromotion = Effect.fn('UpdateLeaseService.claimPromotion')(function* (updateId: number) {
            const rows = yield* db
                .update(processedUpdate)
                .set({ promotedPersonIds: [] })
                .where(and(eq(processedUpdate.updateId, updateId), sql`cardinality(${processedUpdate.promotedPersonIds}) > 0`))
                .returning({ updateId: processedUpdate.updateId });

            return isNotEmptyArray(rows);
        });

        // A replay after a lost Telegram answer could send a second copy
        const settleUpdate = (updateId: number) =>
            Effect.fn('UpdateLeaseService.settleUpdate')(function* <Value, Failure, Requirements>(
                work: Effect.Effect<Value, Failure, Requirements>
            ) {
                let mayHaveSent = false;
                const noteSend = (exit: Exit.Exit<unknown, unknown>) =>
                    Effect.sync(() => {
                        const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : null;
                        mayHaveSent ||=
                            Exit.isSuccess(exit) || Exit.hasInterrupts(exit) || (Schema.is(TelegramApiError)(error) && error.isUncertain);
                    });

                return yield* work.pipe(
                    Effect.updateService(TelegramService, telegram => ({
                        ...telegram,
                        call: (method, request, options) => {
                            const call = telegram.call(method, request, options);
                            return sends.has(method) ? Effect.onExit(call, noteSend) : call;
                        }
                    })),
                    Effect.onExit(exit =>
                        Effect.gen(function* () {
                            const now = yield* DateTime.nowAsDate;
                            const refund = Exit.isFailure(exit) && blocked(Cause.squash(exit.cause));
                            const change =
                                Exit.isSuccess(exit) || mayHaveSent
                                    ? { doneAt: now }
                                    : {
                                          at: addMillis(now, -requestLeaseMs),
                                          ...(refund ? { attempts: sql`${processedUpdate.attempts} - 1` } : {})
                                      };
                            yield* db.update(processedUpdate).set(change).where(eq(processedUpdate.updateId, updateId));
                        })
                    )
                );
            });
        return { claimUpdate, claimPromotion, settleUpdate };
    })
}) {
    static readonly layer = Layer.effect(UpdateLeaseService, UpdateLeaseService.make);
}
