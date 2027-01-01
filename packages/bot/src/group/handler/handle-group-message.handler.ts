import { isDefined } from '@rnw-community/shared';
import { type CommunityIdType, ChatPurposeEnum, MembershipStatusEnum } from '@rondo/contracts';
import {
    LineupDeliveryService,
    PollAudienceService,
    IngestService,
    GroupService,
    CommunityService,
    AccessService,
    TelegramAccountService,
    VenueService,
    displayNameOf
} from '@rondo/core';
import { type MessageType, TelegramService } from '@rondo/telegram';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { noFollowUp } from '../../@generic/constant/no-follow-up.constant.ts';
import { toTelegramUser } from '../../@generic/mapper/to-telegram-user.mapper.ts';
import { PrivateChatService } from '../../@generic/service/private-chat.service.ts';
import { failureDetails } from '../../@generic/util/failure-details.util.ts';
import { menuText } from '../../@generic/util/menu-text.util.ts';
import { ApprovalService } from '../../approval/service/approval.service.ts';
import { MembershipService } from '../service/membership.service.ts';

import { proposeUnknownPlace } from './propose-unknown-place.handler.ts';

const topicOf = (message: MessageType): number | null => (message.is_topic_message === true ? (message.message_thread_id ?? null) : null);

const recordBotCopy = Effect.fn('Bot.recordBotCopy')(function* (communityId: CommunityIdType, message: MessageType, body: string) {
    const lineupDeliveryService = yield* LineupDeliveryService;
    const pollAudienceService = yield* PollAudienceService;

    const chatId = BigInt(message.chat.id);

    if (isDefined(message.poll)) {
        return yield* pollAudienceService.recordCopy({ communityId, pollId: message.poll.id, chatId, messageId: message.message_id });
    }

    const { botId } = yield* TelegramService;

    if (message.forward_origin?.sender_user?.id === botId) {
        yield* lineupDeliveryService.recordCopy({ communityId, chatId, messageId: message.message_id, text: body });

        return true;
    }

    return false;
});

export const handleGroupMessage = Effect.fn('Bot.handleGroupMessage')(function* (message: MessageType) {
    const { proposeToAdmin } = yield* ApprovalService;
    const { tellMoved, isTopicAwaited, bindTopic, syncGroupUsers } = yield* MembershipService;
    const { sendPrivate } = yield* PrivateChatService;

    const ingestService = yield* IngestService;
    const groupService = yield* GroupService;
    const communityService = yield* CommunityService;
    const accessService = yield* AccessService;
    const telegramAccountService = yield* TelegramAccountService;
    const venueService = yield* VenueService;

    const sender = message.from;
    const body = message.text ?? message.caption;

    if (isDefined(message.migrate_to_chat_id)) {
        yield* groupService.move(BigInt(message.chat.id), BigInt(message.migrate_to_chat_id));
        yield* tellMoved(message.migrate_to_chat_id);

        return noFollowUp;
    }

    if (!isDefined(sender) || sender.is_bot) {
        return noFollowUp;
    }

    if (yield* isTopicAwaited(sender.id, message.chat.id)) {
        yield* bindTopic(sender.id, message.chat, topicOf(message));
    }

    const chat = yield* communityService.findLinkedChat(BigInt(message.chat.id));

    if (Option.isNone(chat)) {
        return noFollowUp;
    }

    const { communityId, topicId, purpose, title: groupTitle } = chat.value;
    const user = toTelegramUser(sender);
    const personId = yield* telegramAccountService.syncMember(communityId, user, MembershipStatusEnum.ACTIVE);
    const isTrusted = topicOf(message) === topicId && (yield* accessService.isAdminOf(user.id, communityId));
    yield* syncGroupUsers(communityId, message.new_chat_members ?? [], MembershipStatusEnum.ACTIVE);
    yield* syncGroupUsers(communityId, isDefined(message.left_chat_member) ? [message.left_chat_member] : [], MembershipStatusEnum.LEFT);

    if (isDefined(message.venue) && isTrusted) {
        const { title, address, location } = message.venue;
        yield* venueService.learnPin({
            communityId,
            actorPersonId: personId,
            title,
            address,
            lat: location.latitude,
            lng: location.longitude
        });
    }

    if (yield* recordBotCopy(communityId, message, body ?? '')) {
        return noFollowUp;
    }

    const profile = yield* communityService.profile(communityId);
    const config = profile.pipe(Option.flatMap(value => value.config));

    if (Option.isNone(config)) {
        return noFollowUp;
    }

    const result = yield* ingestService.groupMessage(communityId, config.value, {
        chatId: BigInt(message.chat.id),
        isMain: purpose === ChatPurposeEnum.MAIN,
        messageId: message.message_id,
        sentAt: DateTime.toDate(DateTime.makeUnsafe(message.date * 1000)),
        senderPersonId: personId,
        senderTgUserId: user.id,
        senderName: displayNameOf(user),
        isTrusted,
        ...(isDefined(body) ? { text: body } : {}),
        ...(isDefined(message.poll)
            ? { poll: { question: message.poll.question, answers: message.poll.options.map(option => option.text) } }
            : {})
    });

    if (result.isSquadSkipped === true) {
        const locale = yield* telegramAccountService.localeOf(BigInt(sender.id), sender.language_code);
        yield* sendPrivate(sender.id, menuText(locale, 'squadSkipped', { title: groupTitle })).pipe(
            Effect.catchTag('TelegramApiError', error =>
                Effect.logWarning('group_squad_notice_failed', failureDetails(error), { communityId })
            )
        );
    }

    if (isDefined(result.cancellation)) {
        // Telegram refuses a private message to an admin who never opened the bot, and that must not fail the update
        yield* proposeToAdmin(communityId, user, { _tag: 'cancel_session', ...result.cancellation, notify: false }).pipe(
            Effect.catchTag('TelegramApiError', error =>
                Effect.logWarning('group_proposal_delivery_failed', failureDetails(error), { communityId })
            )
        );
    }

    if (result.poll || result.lineup || isDefined(result.cancellation)) {
        yield* Effect.logInfo('group_extracted', {
            communityId,
            poll: result.poll,
            lineup: result.lineup,
            cancellation: isDefined(result.cancellation),
            unknownPlace: isDefined(result.unknownPlace)
        });
    }

    const followUp = Option.fromNullishOr(result.unknownPlace).pipe(Option.map(place => proposeUnknownPlace(communityId, user, place)));

    return followUp;
});
