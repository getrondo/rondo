import { isNotEmptyString, isNotEmptyArray } from '@rnw-community/shared';
import { addMillis, AccessService, ProposalService, GroupSettingsService } from '@rondo/core';
import { DbService } from '@rondo/db';
import { sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';

import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { CommunityIdType, LocaleEnum } from '@rondo/contracts';

const dayMs = 24 * 60 * 60_000;
const noticesPerDay = 3;
type OwnerNotice = 'ownerDroppedUpdates' | 'ownerNoApprover' | 'ownerMaintenanceFailed' | 'ownerTeamsFailed';

type ScreenIn = (locale: LocaleEnum) => ScreenInterface;

export class AdminNoticeService extends Context.Service<AdminNoticeService>()('@rondo/bot/AdminNoticeService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const accessService = yield* AccessService;
        const proposals = yield* ProposalService;
        const groupSettingsService = yield* GroupSettingsService;
        const { sendPrivate, showScreen } = yield* PrivateChatService;

        // One notice per chat and a few a day, or a stranger could make the bot write to the owners again and again
        const claimUnknown = Effect.fn('AdminNoticeService.claimUnknown')(function* (chatId: number) {
            const at = yield* DateTime.nowAsDate;

            return yield* db.transaction(() =>
                Effect.gen(function* () {
                    yield* db.execute(sql`select pg_advisory_xact_lock(hashtext('chat.unknown'))`);
                    const inserted = yield* db.execute(sql`
                insert into audit.log (id, actor_kind, action, entity_type, entity_id, at)
                select gen_random_uuid(), 'bot', 'chat.unknown', 'telegram_chat', ${String(chatId)}, ${at}
                where not exists (select 1 from audit.log where action = 'chat.unknown' and entity_id = ${String(chatId)})
                  and (select count(*) from audit.log where action = 'chat.unknown' and at > ${addMillis(at, -dayMs)}) < ${noticesPerDay}
                returning id`);

                    return isNotEmptyArray(inserted.rows);
                })
            );
        });

        const claimNotice = Effect.fn('AdminNoticeService.claimNotice')(function* (notice: OwnerNotice, now: Date) {
            const day = now.toISOString().slice(0, 10);
            const inserted = yield* db.execute(sql`
        insert into audit.log (id, actor_kind, action, entity_type, entity_id, at)
        select gen_random_uuid(), 'bot', ${notice}, 'system', ${day}, ${now}
        where not exists (select 1 from audit.log where action = ${notice} and entity_type = 'system' and entity_id = ${day})
        returning id
    `);

            return isNotEmptyArray(inserted.rows);
        });

        // One private message a day about each kind of trouble, a number and never a name or a text
        const notifyOwners = Effect.fn('AdminNoticeService.notifyOwners')(function* (notice: OwnerNotice, count: number, now: Date) {
            if (count === 0 || !(yield* claimNotice(notice, now))) {
                return;
            }

            const owners = yield* accessService.recipientsOf([...accessService.ownerTgUserIds]);
            yield* Effect.all(
                Array.from(owners, owner =>
                    sendPrivate(Number(owner.tgUserId), menuText(owner.locale, notice, { count })).pipe(
                        Effect.catchTag('TelegramApiError', error =>
                            Effect.logWarning('owner_unreachable', failureDetails(error), { notice })
                        )
                    )
                ),
                { concurrency: 1, discard: true }
            );
        });

        const notifyOwnersOfFailure = (notice: OwnerNotice, count: number, now: Date) =>
            notifyOwners(notice, count, now).pipe(
                Effect.catchCause(cause => Effect.logError('owner_notice_failed', failureDetails(cause), { notice }))
            );

        const sendTo = (tgUserId: bigint, locale: LocaleEnum, screenIn: ScreenIn) =>
            showScreen(Number(tgUserId), null, screenIn(locale)).pipe(
                Effect.as(true),
                Effect.catchTag('TelegramApiError', error =>
                    Effect.logWarning('group_notification_failed', failureDetails(error)).pipe(Effect.as(error.isUncertain))
                )
            );

        const tellOwners = Effect.fn('AdminNoticeService.tellOwners')(function* (screenIn: ScreenIn) {
            const owners = yield* accessService.recipientsOf([...accessService.ownerTgUserIds]);
            yield* Effect.all(
                Array.from(owners, owner => sendTo(owner.tgUserId, owner.locale, screenIn)),
                { concurrency: 1, discard: true }
            );
        });

        const tellRequester = Effect.fn('AdminNoticeService.tellRequester')(function* (
            request: { readonly requestedBy: bigint; readonly communityId: CommunityIdType; readonly payload: unknown },
            words: (locale: LocaleEnum) => string,
            receipt?: { readonly locale: LocaleEnum; readonly title: string } | null
        ) {
            const { title, locale } = receipt ?? (yield* proposals.receiptFor(request, request.requestedBy));
            const message = isNotEmptyString(title) ? `${title}\n\n${words(locale)}` : words(locale);
            yield* sendPrivate(Number(request.requestedBy), message).pipe(
                Effect.catchTag('TelegramApiError', error => Effect.logWarning('approval_requester_unreachable', failureDetails(error)))
            );
        });

        const tellNoApprover = DateTime.nowAsDate.pipe(Effect.flatMap(now => notifyOwnersOfFailure('ownerNoApprover', 1, now)));

        // Nobody else can answer for a group, so the owners learn when the approver does not hear it
        const tellApprover = Effect.fn('AdminNoticeService.tellApprover')(function* (communityId: CommunityIdType, screenIn: ScreenIn) {
            const approver = yield* groupSettingsService.approverOf(communityId);
            const isHeard = Option.isSome(approver) && (yield* sendTo(approver.value.tgUserId, approver.value.locale, screenIn));

            if (!isHeard) {
                yield* tellNoApprover;
            }
        });

        return { claimUnknown, notifyOwnersOfFailure, sendTo, tellOwners, tellRequester, tellNoApprover, tellApprover };
    })
}) {
    static readonly layer = Layer.effect(AdminNoticeService, AdminNoticeService.make);
}
