import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import {
    CommunityService,
    PollPostService,
    NoticePreviewService,
    type SessionViewInterface,
    PostDeliveryService,
    changedCapacity,
    PollTemplateService,
    isNoticeAction,
    isMinimumNotice,
    PollAudienceService,
    TelegramAccountService,
    SessionService
} from '@rondo/core';
import { GamePostKindEnum, LineupDeliveryStatusEnum } from '@rondo/db';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';

import { menuText } from '../../@generic/util/menu-text.util.ts';
import { quotedTitles } from '../../@generic/util/quoted-titles.util.ts';
import { ApprovalService } from '../../approval/service/approval.service.ts';
import { confirmationScreen } from '../screen/confirmation.screen.ts';
import { pollHtml } from '../util/poll-html.util.ts';

import type { MenuUserInterface } from '../../@generic/interface/menu-user.interface.ts';
import type { GameTargetInterface } from '../interface/game-target.interface.ts';
import type { SessionIdType, ActionSchema } from '@rondo/contracts';

export class GamePreviewService extends Context.Service<GamePreviewService>()('@rondo/bot/GamePreviewService', {
    make: Effect.gen(function* () {
        const communityService = yield* CommunityService;
        const pollPostService = yield* PollPostService;
        const noticePreviewService = yield* NoticePreviewService;
        const postDeliveryService = yield* PostDeliveryService;
        const pollTemplateService = yield* PollTemplateService;
        const pollAudienceService = yield* PollAudienceService;
        const telegramAccountService = yield* TelegramAccountService;
        const sessionService = yield* SessionService;
        const { actionContextFor } = yield* ApprovalService;

        const withDestination = Effect.fn('GamePreviewService.withDestination')(function* (
            user: MenuUserInterface,
            action: Extract<typeof ActionSchema.Type, { _tag: 'announce_session' | 'forward_poll' }>
        ) {
            const self = String(user.tgUserId);

            if (action.chatId === self) {
                return action;
            }

            const chats = yield* communityService.postingChatsOf(user.communityId);
            const chat = isDefined(action.chatId) ? chats.find(entry => String(entry.chatId) === action.chatId) : chats[0];

            // Without a group now, a group switched on before the tap must not receive what was shown as private
            if (!isDefined(chat)) {
                return { ...action, chatId: self };
            }

            const placed = {
                ...action,
                chatId: String(chat.chatId),
                topicId: Predicate.isUndefined(action.topicId) ? chat.topicId : action.topicId
            };

            if (placed._tag !== 'forward_poll') {
                return placed;
            }

            const poll = yield* pollPostService.openOf(placed.sessionId);

            return { ...placed, ...Option.match(poll, { onNone: () => ({}), onSome: ({ pollId }) => ({ pollId }) }) };
        });

        const withPreview = Effect.fn('GamePreviewService.withPreview')(function* (
            user: MenuUserInterface,
            action: typeof ActionSchema.Type
        ) {
            if (action._tag === 'announce_session' || action._tag === 'forward_poll') {
                return yield* withDestination(user, action);
            }

            const context = yield* actionContextFor(user.communityId, user.tgUserId);

            return yield* noticePreviewService.withNotice(action, context);
        });

        const changeNotes = Effect.fn('GamePreviewService.changeNotes')(function* (
            user: MenuUserInterface,
            game: SessionViewInterface,
            action: typeof ActionSchema.cases.update_session.Type
        ) {
            const open = yield* pollPostService.hasOpenPoll(game.id);
            const audience = open ? [] : yield* pollAudienceService.audience(game.id);
            const hasPoll = open || isNotEmptyArray(audience);
            if (
                hasPoll &&
                ((isDefined(action.localTime) && action.localTime !== game.localTime) ||
                    (isDefined(action.localDate) && action.localDate !== game.localDate) ||
                    isDefined(action.newVenueName) ||
                    ('venueId' in action && action.venueId !== game.venueId))
            ) {
                return [menuText(user.locale, 'pollBeforeEdit')];
            }
            const list = yield* postDeliveryService.rowOf(game.id, GamePostKindEnum.LIST);
            const follows = list?.status === LineupDeliveryStatusEnum.SENT ? [menuText(user.locale, 'listFollows')] : [];

            const isStale = hasPoll && changedCapacity(game, action).capacityMax !== game.capacityMax;

            return isStale
                ? [[menuText(user.locale, 'staleIn', { what: menuText(user.locale, 'oldPlaces') }), ...follows].join(' ')]
                : follows;
        });

        const groupHtml = Effect.fn('GamePreviewService.groupHtml')(function* (
            user: MenuUserInterface,
            game: SessionViewInterface,
            action: typeof ActionSchema.Type
        ) {
            if (action._tag === 'forward_poll') {
                return menuText(user.locale, 'forwardBelow');
            }

            if (action._tag === 'announce_session') {
                const poll = yield* pollTemplateService.format(user.communityId, game, null);

                return pollHtml(poll);
            }

            if (isNoticeAction(action)) {
                const context = yield* actionContextFor(user.communityId, user.tgUserId);
                const notice = action.preview ?? (yield* noticePreviewService.noticeOf(action, context));

                return `<blockquote>${notice.html}</blockquote>`;
            }

            return '';
        });

        const targetOfAction = Effect.fn('GamePreviewService.targetOfAction')(function* (
            user: MenuUserInterface,
            action: typeof ActionSchema.Type,
            sessionId: SessionIdType
        ) {
            const chats = yield* communityService.postingChatsOf(user.communityId);

            if (isNoticeAction(action) && isDefined(action.preview)) {
                const { targets } = action.preview;
                const self = String(user.tgUserId);
                const groups = chats.filter(chat => targets.some(target => target.chatId === String(chat.chatId))).map(chat => chat.title);
                const privates = targets.filter(target => !target.chatId.startsWith('-')).map(target => target.chatId);
                const others = privates.filter(chatId => chatId !== self);
                const names = yield* telegramAccountService.namesOf(others.map(BigInt));
                const hasSelf = privates.includes(self);
                const phrase = (form: 'sees' | 'told') =>
                    new Intl.ListFormat(user.locale).format([
                        ...groups.map(title => menuText(user.locale, `${form}Group`, { name: title })),
                        ...others.map(chatId => menuText(user.locale, `${form}Other`, { name: names.get(chatId) ?? chatId })),
                        ...(hasSelf ? [menuText(user.locale, `${form}Self`)] : [])
                    ]);

                return {
                    me: hasSelf && !isNotEmptyArray(groups) && !isNotEmptyArray(others),
                    where: quotedTitles(groups, user.locale),
                    silent: !isNotEmptyArray(targets),
                    reached: { sees: phrase('sees'), told: phrase('told') }
                } satisfies GameTargetInterface;
            }

            const titled = (ids: readonly bigint[]): GameTargetInterface => ({
                silent: false,
                reached: null,
                me: false,
                where: quotedTitles(
                    chats.filter(chat => ids.includes(chat.chatId)).map(chat => chat.title),
                    user.locale
                )
            });
            const me: GameTargetInterface = { me: true, where: '', silent: false, reached: null };

            if ((action._tag === 'announce_session' || action._tag === 'forward_poll') && isDefined(action.chatId)) {
                return action.chatId === String(user.tgUserId) ? me : titled([BigInt(action.chatId)]);
            }

            const audience = yield* pollAudienceService.audience(sessionId);
            const groups = audience.filter(target => target.chatId < 0n).map(target => target.chatId);

            if (isNotEmptyArray(groups)) {
                return titled(groups);
            }

            const [first] = chats;

            return isNotEmptyArray(audience) || !isDefined(first) ? me : titled([first.chatId]);
        });

        const confirmScreen = Effect.fn('GamePreviewService.confirmScreen')(function* ({
            user,
            action,
            sessionId,
            revision,
            notice
        }: {
            readonly user: MenuUserInterface;
            readonly action: typeof ActionSchema.Type;
            readonly sessionId: SessionIdType;
            readonly revision: number;
            readonly notice: string | null;
        }) {
            const game = yield* sessionService.require(user.communityId, sessionId);
            const target = yield* targetOfAction(user, action, sessionId);
            const outlook = yield* pollPostService.closureOutlook('closes' in action ? (action.closes ?? null) : null, user.locale);
            const notes = action._tag === 'update_session' && !isMinimumNotice(action) ? yield* changeNotes(user, game, action) : [];
            const html = action._tag === 'delete_session' ? '' : yield* groupHtml(user, game, action);
            return confirmationScreen({ user, game, action, target, revision, notice, notes, outlook, html });
        });

        return { withPreview, targetOfAction, confirmScreen };
    })
}) {
    static readonly layer = Layer.effect(GamePreviewService, GamePreviewService.make);
}
