import { isDefined } from '@rnw-community/shared';
import { type PersonIdType, MembershipStatusEnum, SignupRoleEnum, SignupStatusEnum } from '@rondo/contracts';
import { TelegramAccountService, SessionService } from '@rondo/core';
import { DbService, signup, messageRef, MessagePurposeEnum } from '@rondo/db';
import * as Effect from 'effect/Effect';

import { seasonFixture } from '../constant/season-fixture.constant.ts';

const names = [
    'Andriy',
    'Bohdan',
    'Vasyl',
    'Hryhoriy',
    'Dmytro',
    'Yevhen',
    'Zakhar',
    'Ivan',
    'Kyrylo',
    'Lev',
    'Maksym',
    'Nazar',
    'Oleh',
    'Petro',
    'Roman',
    'Stepan',
    'Taras',
    'Ustym',
    'Fedir',
    'Khoma',
    'Tsezar'
];

export const teamsGame = Effect.fn('test.teamsGame')(function* (
    slug: string,
    options: {
        readonly groupChatId: number | null;
        readonly adminId: number;
        readonly players: number;
        readonly keepers?: number;
        readonly privateAudience?: boolean;
        readonly base?: number;
    }
) {
    const telegramAccountService = yield* TelegramAccountService;

    const sessionService = yield* SessionService;

    const db = yield* DbService;
    const season = yield* seasonFixture.seedSeason(slug, { groupChatId: options.groupChatId, adminId: options.adminId });
    const sessionId = yield* sessionService.create({
        communityId: season.communityId,
        timezone: 'Europe/Vienna',
        localDate: '2026-11-27',
        localTime: '19:00',
        venueId: season.north,
        capacityMax: 22,
        title: null,
        actorPersonId: null
    });
    const people: PersonIdType[] = [];
    const base = options.base ?? options.adminId * 100;

    for (let index = 0; index < options.players; index += 1) {
        const personId = yield* telegramAccountService.syncMember(
            season.communityId,
            { id: BigInt(base + index), firstName: names[index % names.length] ?? `P${index}` },
            MembershipStatusEnum.ACTIVE
        );
        yield* db.insert(signup).values({
            sessionId,
            personId,
            status: SignupStatusEnum.IN,
            role: index < (options.keepers ?? 0) ? SignupRoleEnum.GK : SignupRoleEnum.FIELD
        });
        people.push(personId);
    }

    if (options.privateAudience === true) {
        yield* db.insert(messageRef).values({
            chatId: BigInt(options.adminId),
            messageId: 1,
            purpose: MessagePurposeEnum.POLL,
            entityType: 'session',
            entityId: sessionId
        });
    } else if (isDefined(options.groupChatId)) {
        yield* db.insert(messageRef).values({
            chatId: BigInt(options.groupChatId),
            messageId: 1,
            purpose: MessagePurposeEnum.POLL,
            entityType: 'session',
            entityId: sessionId
        });
    }

    return { ...season, sessionId, people };
});
