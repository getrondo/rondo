import { isDefined } from '@rnw-community/shared';
import { type SessionIdType, type ActionSchema, DraftSchema } from '@rondo/contracts';
import { isMinimumNotice, promotionText, refusedAsNone } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { menuCallback } from '../../@generic/util/menu-callback.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { plainReceipt } from '../screen/plain-receipt.screen.ts';
import { selfReceipt } from '../screen/self-receipt.screen.ts';

import { GameListService } from './game-list.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { ScreenInterface } from '../../@generic/interface/screen.interface.ts';
import type { GameTargetInterface } from '../interface/game-target.interface.ts';

const changesPoll = (action: typeof ActionSchema.cases.update_session.Type) =>
    isDefined(action.fieldsPlanned) ||
    isDefined(action.localTime) ||
    isDefined(action.localDate) ||
    'venueId' in action ||
    'newVenueName' in action ||
    ('capacityMax' in action && action.capacityMax !== action.seen?.capacityMax);

const raisedLimit = (action: typeof ActionSchema.cases.update_session.Type) =>
    !action.notify &&
    isDefined(action.seen?.capacityMax) &&
    'capacityMax' in action &&
    (action.capacityMax ?? Infinity) > action.seen.capacityMax;

const decodeDone = Schema.decodeUnknownOption(DraftSchema.cases.done);

export class ReceiptService extends Context.Service<ReceiptService>()('@rondo/bot/ReceiptService', {
    make: Effect.gen(function* () {
        const dialogService = yield* DialogService;
        const { showScreen } = yield* PrivateChatService;
        const { gamesScreen, gameCardPage } = yield* GameListService;

        const rememberDone = (
            user: MenuUserInterface,
            at: { readonly messageId: number; readonly expected: number | null },
            done: Omit<typeof DraftSchema.cases.done.Type, 'flow'>
        ) => dialogService.write({ ...user, messageId: at.messageId, awaiting: null, draft: { flow: 'done', ...done } }, at.expected);

        const showSelfReceipt = Effect.fn('ReceiptService.showSelfReceipt')(function* (
            user: MenuUserInterface,
            messageId: number,
            receipt: { readonly sessionId: SessionIdType; readonly status: 'sentMe' | 'receiptMe' }
        ) {
            yield* showScreen(user.chatId, messageId, { text: menuText(user.locale, 'belowLine'), keyboard: [] });
            yield* showScreen(user.chatId, null, selfReceipt(user, receipt));
        });

        const afterDone = Effect.fn('ReceiptService.afterDone')(function* (
            user: MenuUserInterface,
            action: typeof ActionSchema.Type,
            {
                sessionId,
                self,
                messageId,
                target,
                promotionSent,
                note
            }: {
                readonly sessionId: SessionIdType;
                readonly self: boolean;
                readonly messageId: number;
                readonly target: GameTargetInterface;
                readonly promotionSent?: boolean;
                readonly note: string;
            }
        ) {
            const { where } = target;

            if (action._tag === 'delete_session') {
                const games = yield* gamesScreen(user, true);
                yield* showScreen(user.chatId, messageId, { ...games, text: `${menuText(user.locale, 'deleted')}\n\n${games.text}` });

                return;
            }

            if (self) {
                yield* showSelfReceipt(user, messageId, { sessionId, status: 'sentMe' });

                return;
            }

            if (action._tag === 'update_session' || action._tag === 'cancel_session') {
                const prefix = action._tag === 'update_session' ? 'changed' : 'cancelled';
                const loud = action.notify && !target.silent;
                const toMe = loud && target.me;
                const audience = toMe ? 'Me' : 'To';
                const key = `${prefix}${loud ? audience : 'Quiet'}` as const;
                const listed = loud && !toMe ? target.reached : null;
                const text = isDefined(listed)
                    ? menuText(user.locale, isMinimumNotice(action) ? 'sentToList' : `${prefix}ToList`, { where: escapeHtml(listed.told) })
                    : menuText(user.locale, key, { where: escapeHtml(where) });
                const receipt =
                    action._tag === 'update_session' &&
                    (isDefined(action.promotion) || isDefined(action.fieldsPlanned) || raisedLimit(action))
                        ? escapeHtml(promotionText(user.locale, action).receipt(promotionSent === true))
                        : `${text}${note}`;
                const card = yield* gameCardPage(user, sessionId, {
                    header: {
                        text: receipt,
                        saysPoll: false,
                        pollChanged: action._tag === 'update_session' && changesPoll(action)
                    }
                });

                if (toMe) {
                    yield* showScreen(user.chatId, messageId, { text: menuText(user.locale, 'noticeBelow'), keyboard: [] });
                }

                yield* dialogService.showDialog(user, { messageId: toMe ? null : messageId, screen: card });

                return;
            }

            const isPost = action._tag === 'forward_poll' || action._tag === 'announce_session';
            const header = isPost
                ? menuText(user.locale, action._tag === 'forward_poll' ? 'forwardedTo' : 'announced', { where: escapeHtml(where) })
                : menuText(user.locale, 'changedDone');
            const card = yield* gameCardPage(user, sessionId, { header: { text: header, saysPoll: isPost } });
            yield* showScreen(user.chatId, messageId, card);
        });

        const showAfterSuccess = Effect.fn('ReceiptService.showAfterSuccess')(function* <Failure, Requirements>({
            user,
            messageId,
            shown,
            fallback
        }: {
            readonly user: MenuUserInterface;
            readonly messageId: number;
            readonly shown: Effect.Effect<unknown, Failure, Requirements>;
            readonly fallback: ScreenInterface;
        }) {
            const exit = yield* Effect.exit(shown);

            if (exit._tag === 'Failure') {
                yield* Effect.logError('receipt_display_failed', failureDetails(exit.cause), { communityId: user.communityId });
                yield* dialogService.showDialog(user, { messageId, screen: fallback });
            }
        });

        const replyStale = Effect.fn('ReceiptService.replyStale')(function* (user: MenuUserInterface, messageId: number, revision: string) {
            const state = yield* dialogService.load(user.tgUserId, user.now, 'stale');
            const done = state.pipe(
                Option.filter(row => row.messageId === messageId),
                Option.flatMap(row => decodeDone(row.draft)),
                Option.filter(value => value.revision === revision)
            );

            if (Option.isSome(done)) {
                const key = done.value.created ? 'alreadyCreated' : 'alreadyDone';
                const receipt = { text: menuText(user.locale, key), saysPoll: done.value.created };
                const card = done.value.self
                    ? Option.none()
                    : yield* gameCardPage(user, done.value.sessionId, { header: receipt }).pipe(refusedAsNone);
                yield* showScreen(
                    user.chatId,
                    messageId,
                    Option.getOrElse(card, () => plainReceipt(user, done.value.sessionId, key))
                );

                return Option.none<string>();
            }

            if (Option.isNone(state) || state.value.messageId !== messageId) {
                yield* showScreen(user.chatId, messageId, {
                    text: menuText(user.locale, 'staleScreen'),
                    keyboard: [[{ text: menuText(user.locale, 'newGame'), callback_data: menuCallback.build('ng') }]]
                });
            }

            return Option.some(menuText(user.locale, 'stale'));
        });

        return { rememberDone, showSelfReceipt, afterDone, showAfterSuccess, replyStale };
    })
}) {
    static readonly layer = Layer.effect(ReceiptService, ReceiptService.make);
}
