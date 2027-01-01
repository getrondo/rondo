import { isDefined } from '@rnw-community/shared';
import { type SessionIdType, ActionSchema } from '@rondo/contracts';
import { ActionFailedError, canChangeFields, isNoticeAction, PollAudienceService, SessionService } from '@rondo/core';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { fromShortId } from '../../@generic/util/from-short-id.util.ts';
import { DecisionOutcomeService } from '../../approval/service/decision-outcome.service.ts';
import { DialogService } from '../../dialog/service/dialog.service.ts';
import { plainReceipt } from '../screen/plain-receipt.screen.ts';
import { decodeGameDraft } from '../util/decode-game-draft.util.ts';
import { sessionOf } from '../util/session-of.util.ts';

import { GameEditService } from './game-edit.service.ts';
import { GameListService } from './game-list.service.ts';
import { GamePreviewService } from './game-preview.service.ts';
import { ReceiptService } from './receipt.service.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';

const decodeAction = Schema.decodeUnknownOption(ActionSchema);

const withoutTopic = (action: typeof ActionSchema.Type): typeof ActionSchema.Type => {
    if (action._tag === 'forward_poll') {
        return {
            _tag: 'forward_poll',
            sessionId: action.sessionId,
            chatId: action.chatId,
            ...(isDefined(action.resend) ? { resend: action.resend } : {})
        };
    }

    if (action._tag === 'announce_session') {
        return { _tag: 'announce_session', sessionId: action.sessionId, ...(isDefined(action.chatId) ? { chatId: action.chatId } : {}) };
    }

    return action;
};

const isToMe = (user: MenuUserInterface, action: typeof ActionSchema.Type): boolean =>
    (action._tag === 'announce_session' || action._tag === 'forward_poll') && action.chatId === String(user.tgUserId);

const retryOf = (user: MenuUserInterface, action: typeof ActionSchema.cases.announce_session.Type) =>
    isToMe(user, action) ? ('me' as const) : { chatId: action.chatId ?? '', topicId: action.topicId ?? null };

export class GameActionService extends Context.Service<GameActionService>()('@rondo/bot/GameActionService', {
    make: Effect.gen(function* () {
        const pollAudienceService = yield* PollAudienceService;
        const sessionService = yield* SessionService;
        const dialogService = yield* DialogService;
        const { withPreview, targetOfAction } = yield* GamePreviewService;

        const { runConfirmed } = yield* DecisionOutcomeService;
        const { rememberDone, showAfterSuccess, afterDone, replyStale } = yield* ReceiptService;
        const { gameCardPage } = yield* GameListService;
        const { showConfirm, showGameList } = yield* GameEditService;

        const showMinimum = Effect.fn('GameActionService.showMinimum')(function* (
            user: MenuUserInterface,
            sessionId: SessionIdType,
            messageId: number
        ) {
            const game = yield* sessionService.require(user.communityId, sessionId);
            yield* showGameList({
                user,
                game,
                list: { view: 'size', page: 0, notice: 'minimumSaved', at: { messageId, expected: null } }
            });
        });

        const forwardForRetry = Effect.fn('GameActionService.forwardForRetry')(function* (sessionId: SessionIdType, arg: string) {
            const token = fromShortId(arg, Schema.String);
            if (!isDefined(token)) {
                return Option.none();
            }

            const claim = yield* pollAudienceService.claimOfToken(sessionId, token);
            return claim.pipe(
                Option.map(({ chatId, topicId }) => ({
                    _tag: 'forward_poll' as const,
                    sessionId,
                    chatId: String(chatId),
                    topicId,
                    resend: token
                }))
            );
        });

        const runGameAction = Effect.fn('GameActionService.runGameAction')(function* (
            user: MenuUserInterface,
            action: typeof ActionSchema.Type,
            tap: {
                readonly messageId: number;
                readonly revision: string;
                readonly expected: number | null;
                readonly summary?: string | null;
                readonly after?: 'minimum';
            }
        ) {
            const sessionId = sessionOf(action);
            if (!isDefined(sessionId)) {
                return yield* replyStale(user, tap.messageId, tap.revision);
            }
            const target = yield* targetOfAction(user, action, sessionId);
            const outcome = yield* runConfirmed(user, action, {
                summary: tap.summary ?? null,
                target: { where: target.where, isPrivate: target.me }
            });

            if (outcome._tag === 'done') {
                if (isDefined(tap.expected)) {
                    yield* rememberDone(
                        user,
                        { messageId: tap.messageId, expected: tap.expected },
                        { sessionId, created: false, self: isToMe(user, action), revision: tap.revision }
                    );
                }

                yield* showAfterSuccess({
                    user,
                    messageId: tap.messageId,
                    shown:
                        tap.after === 'minimum'
                            ? showMinimum(user, sessionId, tap.messageId)
                            : afterDone(user, action, {
                                  sessionId,
                                  self: isToMe(user, action),
                                  messageId: tap.messageId,
                                  target,
                                  promotionSent: outcome.promotionSent,
                                  note: outcome.note
                              }),
                    fallback: plainReceipt(user, sessionId, 'changedDone')
                });

                return Option.none<string>();
            }

            if (outcome._tag === 'asked') {
                const card = yield* gameCardPage(user, sessionId, { header: { text: outcome.text, saysPoll: false } });
                yield* dialogService.showDialog(user, {
                    messageId: tap.messageId,
                    screen: { ...card, keyboard: [...outcome.rows, ...card.keyboard] }
                });

                return Option.none<string>();
            }

            const pending = yield* DialogService.pendingScreen;
            if (outcome.failure.code === 'lock_timeout' && isDefined(pending)) {
                return yield* ActionFailedError.make({ failure: outcome.failure });
            }
            const previewed = isNoticeAction(action) || action._tag === 'announce_session' || action._tag === 'forward_poll';

            if (outcome.failure.code === 'preview_changed' && previewed) {
                // A silent change keeps an old preview, and the screen has to show the limits as they are now
                const again = isNoticeAction(action) ? { ...action, notify: true } : withoutTopic(action);
                yield* showConfirm({
                    user,
                    proposed: again,
                    at: { messageId: isDefined(pending) ? null : tap.messageId, expected: tap.expected },
                    notice: outcome.text
                });

                return Option.none<string>();
            }

            const unknownForward = action._tag === 'forward_poll' && outcome.failure.code === 'forward_uncertain';
            const retry = action._tag === 'announce_session' && outcome.uncertain ? { retry: retryOf(user, action) } : {};
            const card = yield* gameCardPage(user, sessionId, {
                header: unknownForward ? null : { text: outcome.text, saysPoll: false, ...retry }
            });
            yield* dialogService.showDialog(user, { messageId: tap.messageId, screen: card });

            return Option.none<string>();
        });

        const confirmTap = Effect.fn('GameActionService.confirmTap')(function* ({
            user,
            revision,
            notify,
            messageId
        }: {
            readonly user: MenuUserInterface;
            readonly revision: string;
            readonly notify: boolean;
            readonly messageId: number;
        }) {
            const state = yield* dialogService.load(user.tgUserId, user.now);
            const draft = state.pipe(Option.flatMap(row => decodeGameDraft(row.draft)));
            const decoded = draft.pipe(Option.flatMap(value => decodeAction(value.action)));
            const isCurrent = Option.exists(state, row => String(row.revision) === revision);

            if (
                Option.isNone(state) ||
                Option.isNone(draft) ||
                Option.isNone(decoded) ||
                !(yield* dialogService.matchesMessage(user, state.value, { messageId, isCurrent }))
            ) {
                return yield* replyStale(user, messageId, revision);
            }

            const expected = state.value.revision;
            const action = decoded.value;

            if (action._tag === 'update_session' && 'fieldsPlanned' in action) {
                const game = yield* sessionService.findInCommunity(user.communityId, action.sessionId);
                if (!Option.exists(game, current => canChangeFields(current, user.now))) {
                    return yield* replyStale(user, messageId, revision);
                }
            }

            if (!isCurrent) {
                yield* showConfirm({ user, proposed: action, at: { messageId, expected } });
                return Option.none<string>();
            }

            const consumed = yield* dialogService.consume(user, expected);

            if (Option.isNone(consumed)) {
                return yield* replyStale(user, messageId, revision);
            }

            const chosen = 'notify' in action ? { ...action, notify } : action;

            return yield* runGameAction(user, chosen, {
                messageId,
                revision,
                expected: consumed.value.revision,
                summary: draft.value.summary
            });
        });

        const changeCapacity = Effect.fn('GameActionService.changeCapacity')(function* (
            user: MenuUserInterface,
            proposed: typeof ActionSchema.cases.update_session.Type,
            messageId: number
        ) {
            const action = yield* withPreview(user, { ...proposed, notify: false });
            if (action._tag === 'update_session' && isDefined(action.promotion)) {
                const typed = yield* DialogService.pendingScreen;
                const at = { messageId: isDefined(typed) ? null : messageId, expected: null };
                yield* showConfirm({ user, proposed: action, prepared: true, at });
                return Option.none<string>();
            }
            yield* dialogService.clear(user.tgUserId, { messageId, now: user.now });
            return yield* runGameAction(user, action, { messageId, revision: '', expected: null });
        });
        return { forwardForRetry, runGameAction, confirmTap, changeCapacity };
    })
}) {
    static readonly layer = Layer.effect(GameActionService, GameActionService.make);
}
