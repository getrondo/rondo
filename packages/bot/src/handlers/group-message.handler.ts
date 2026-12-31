import { isDefined } from '@rnw-community/shared';
import { resolveLocale } from '@rondo/contracts';
import {
    IngestService,
    PollAudienceService,
    displayNameOf,
    VenueService,
    TelegramAccountService,
    CommunityService,
    GroupService,
    AccessService,
    LineupDeliveryService
} from '@rondo/core';
import { TelegramService, type MessageType } from '@rondo/telegram';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { noFollowUp, type FollowUp } from '../context/follow-up';
import { sendPrivate } from '../context/private-chat';
import { proposeToAdmin } from '../context/propose-to-admin';
import { toTelegramUser } from '../context/telegram-user.mapper';
import { topicOf } from '../context/topic-of';
import { bindTopic, isTopicAwaited } from '../menu/groups/topic-awaited';
import { menuText } from '../menu/menu-text';

import { tellMoved } from './bot-membership.handler';
import { syncGroupUsers } from './chat-member.handler';
import { proposeUnknownPlace } from './unknown-place.handler';

const recordBotCopy = Effect.fn('Bot.recordBotCopy')(function* (communityId: string, message: MessageType, body: string) {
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
    const personId = yield* telegramAccountService.syncMember(communityId, user, 'active');
    const isTrusted = topicOf(message) === topicId && (yield* accessService.isAdminOf(user.id, communityId));
    yield* syncGroupUsers(communityId, message.new_chat_members ?? [], 'active');
    yield* syncGroupUsers(communityId, isDefined(message.left_chat_member) ? [message.left_chat_member] : [], 'left');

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
        isMain: purpose === 'main',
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
        yield* sendPrivate(sender.id, menuText(resolveLocale(sender.language_code), 'squadSkipped', { title: groupTitle })).pipe(
            Effect.catchTag('TelegramApiError', error => Effect.logWarning('[group] skipped squad not told', error))
        );
    }

    if (isDefined(result.cancellation)) {
        // Telegram refuses a private message to an admin who never opened the bot, and that must not fail the update
        yield* proposeToAdmin(communityId, user, { _tag: 'cancel_session', ...result.cancellation, notify: false }).pipe(
            Effect.catchTag('TelegramApiError', error => Effect.logWarning('[group] proposal not delivered', error))
        );
    }

    if (result.poll || result.lineup || isDefined(result.cancellation)) {
        yield* Effect.logInfo('[group] extracted', {
            poll: result.poll,
            lineup: result.lineup,
            cancellation: isDefined(result.cancellation),
            unknownPlace: isDefined(result.unknownPlace)
        });
    }

    const followUp: FollowUp = Option.fromNullishOr(result.unknownPlace).pipe(
        Option.map(place => proposeUnknownPlace(communityId, user, place))
    );

    return followUp;
});
