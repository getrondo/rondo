import { isObject, isDefined } from '@rnw-community/shared';
import { SignupNoticeService, SignupPreferenceService } from '@rondo/core';
import { SignupNoticeKindEnum } from '@rondo/db';
import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { memberScreen } from '../../@generic/screen/member.screen.ts';
import { signupScreen } from '../../@generic/screen/signup.screen.ts';
import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { rosterChanged } from '../handler/roster-changed.handler.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CommunityIdType, LocaleEnum, SessionIdType } from '@rondo/contracts';

const report = (cause: unknown) => Effect.logError('signup_delivery_failed', failureDetails(cause));
const interrupted = () => Effect.logWarning('signup_delivery_interrupted');
const batch = { concurrency: 4, discard: true } as const;

export class SignupDeliveryService extends Context.Service<SignupDeliveryService>()('@rondo/bot/SignupDeliveryService', {
    make: Effect.gen(function* () {
        const { showScreen, editPrivate } = yield* PrivateChatService;
        const preferences = yield* SignupPreferenceService;
        const notices = yield* SignupNoticeService;
        const greeting = Effect.fn('SignupDeliveryService.greeting')(function* (
            id: bigint,
            locale: LocaleEnum,
            { selected, admin = false }: { readonly selected?: CommunityIdType | null; readonly admin?: boolean } = {}
        ) {
            const group = yield* preferences.choices(id, selected);
            return memberScreen(locale, group, admin);
        });

        // A failed edit never becomes a new private message
        const edit = (chatId: number, messageId: number, screen: ScreenInterface) =>
            editPrivate({
                chatId,
                messageId,
                body: screen.text,
                options: { parse_mode: 'HTML', reply_markup: { inline_keyboard: screen.keyboard } }
            }).pipe(Effect.ignore);

        const send = Effect.fn('SignupDeliveryService.send')(function* (
            tgUserId: bigint,
            screen: ScreenInterface,
            notice: Parameters<typeof notices.receipt>[0]
        ) {
            yield* Effect.uninterruptibleMask(restore =>
                Effect.gen(function* () {
                    const sent = yield* restore(showScreen(Number(tgUserId), null, screen)).pipe(
                        Effect.result,
                        Effect.onInterrupt(interrupted)
                    );
                    if (sent._tag === 'Failure') {
                        yield* report(sent.failure);
                        if (sent.failure.isRateLimited) {
                            yield* notices.retry(notice);
                            return;
                        }
                        if (sent.failure.isUncertain) {
                            return;
                        }
                    }
                    const promoted = yield* notices.receipt(notice, sent._tag === 'Success' ? sent.success : null);
                    if (isDefined(promoted)) {
                        const now = yield* DateTime.nowAsDate;
                        yield* rosterChanged({ sessionId: notice.sessionId, promoted }, now);
                    }
                })
            );
        });

        const drain = Effect.fn('SignupDeliveryService.drain')(function* (id: SessionIdType) {
            const pending = yield* notices.pending(id);
            yield* Effect.all(
                Array.from(pending, key =>
                    Effect.gen(function* () {
                        const at = yield* DateTime.nowAsDate;
                        const row = yield* notices.start(key, at);
                        if (isDefined(row)) {
                            const { notice } = row;
                            const screen =
                                notice.kind === SignupNoticeKindEnum.HELPER ? signupScreen.invite(row) : signupScreen.weekly(row);
                            yield* send(notice.tgUserId, screen, notice);
                        }
                    }).pipe(Effect.catchCause(report))
                ),
                batch
            );
        });

        const deliver = (id: SessionIdType) => drain(id).pipe(Effect.timeoutOption('12 seconds'), Effect.asVoid, Effect.catchCause(report));

        const enroll = Effect.fn('SignupDeliveryService.enroll')(function* (id: SessionIdType) {
            const now = yield* DateTime.nowAsDate;
            yield* notices.catchUp(id, now);
            yield* drain(id);
        });

        const pauseBatch = Effect.fn('SignupDeliveryService.pauseBatch')(function* (now: Date) {
            const paused = yield* notices.pauses(now, batch.concurrency);
            yield* Effect.all(
                Array.from(paused, item =>
                    showScreen(Number(item.tgUserId), null, signupScreen.paused(item)).pipe(
                        Effect.onInterrupt(interrupted),
                        Effect.catchCauseIf(cause => !Cause.hasInterruptsOnly(cause), report)
                    )
                ),
                batch
            );
            return paused.length;
        });

        const tick = Effect.fn('SignupDeliveryService.tick')(
            function* (now: Date) {
                yield* pauseBatch(now).pipe(Effect.repeat({ while: count => count === batch.concurrency }));
                const games = yield* notices.due(now);
                yield* Effect.all(
                    Array.from(games, ({ id, prompt }) =>
                        Effect.gen(function* () {
                            yield* enroll(id);
                            if (prompt) {
                                const offer = yield* notices.claim(id, now);
                                if (isObject(offer)) {
                                    yield* send(offer.admin.tgUserId, signupScreen.prompt(offer), offer.prompt);
                                }
                            }
                        }).pipe(Effect.catchCause(report))
                    ),
                    batch
                );
            },
            Effect.timeoutOption('20 seconds'),
            Effect.asVoid
        );

        const invite = Effect.fn('SignupDeliveryService.invite')(function* (
            id: SessionIdType,
            approval: { readonly tgUserId: bigint; readonly count: number },
            now: Date
        ) {
            const offer = yield* notices.claim(id, now, approval);
            if (!isObject(offer)) {
                return offer;
            }
            yield* deliver(id);
            return yield* notices.sent(id);
        });

        return { greeting, edit, enroll, tick, invite, deliver };
    })
}) {
    static readonly layer = Layer.effect(SignupDeliveryService, SignupDeliveryService.make);
}
