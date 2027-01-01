import { isDefined, isEmptyArray, isNotEmptyArray } from '@rnw-community/shared';
import {
    SessionStatusEnum,
    SportEnum,
    type SessionIdType,
    type CommunityIdType,
    type PersonIdType,
    type CommunitySettingsSchema,
    type CancelReasonEnum
} from '@rondo/contracts';
import {
    DbService,
    messageRef,
    person,
    extraction,
    sourceRef,
    telegramAuthor,
    MessagePurposeEnum,
    SourceRefKindEnum,
    VenueStatusEnum
} from '@rondo/db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { chatRules } from '../../message/util/chat-rules.util.ts';
import { extractCancellation } from '../../message/util/extract-cancellation.util.ts';
import { extractLineup } from '../../message/util/extract-lineup.util.ts';
import { extractPoll } from '../../message/util/extract-poll.util.ts';
import { makeVenueMatcher } from '../../message/util/make-venue-matcher.util.ts';
import { separateGamesMinutes } from '../../session/constant/separate-games-minutes.constant.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { TeamDraftService } from '../../team/service/team-draft.service.ts';
import { VenueService } from '../../venue/service/venue.service.ts';

import { HandSquadService } from './hand-squad.service.ts';

import type { LineupFactInterface } from '../../message/interface/lineup-fact.interface.ts';
import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';

interface GroupMessage {
    readonly chatId: bigint;
    readonly isMain: boolean;
    readonly messageId: number;
    readonly sentAt: Date;
    readonly senderPersonId: PersonIdType;
    readonly senderTgUserId: bigint;
    readonly senderName: string;
    readonly isTrusted: boolean;
    readonly text?: string;
    readonly poll?: { readonly question: string; readonly answers: readonly string[] };
}

interface LiveIngestResult {
    readonly poll: boolean;
    readonly lineup: boolean;
    readonly isSquadSkipped?: boolean;
    readonly cancellation?: { readonly sessionId: SessionIdType; readonly reason: CancelReasonEnum };
    readonly unknownPlace?: { readonly sessionId: SessionIdType; readonly text: string };
}

const minutesOf = (time: string): number => {
    const [hour = 0, minute = 0] = time.split(':').map(Number);

    return hour * 60 + minute;
};

interface IngestContext {
    readonly communityId: CommunityIdType;
    readonly config: typeof CommunitySettingsSchema.fields.ingest.schema.Type;
}

export class IngestService extends Context.Service<IngestService>()('@rondo/core/IngestService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const venueService = yield* VenueService;
        const sessionService = yield* SessionService;
        const handSquadService = yield* HandSquadService;
        const teamDraftService = yield* TeamDraftService;

        // Games posted in this chat. A post without a chat id and a game without any post belong to the main chat
        const gamesOfChat = Effect.fn('IngestService.gamesOfChat')(function* (
            games: readonly SessionViewInterface[],
            { chatId, isMain }: GroupMessage
        ) {
            const ids = games.map(({ id }) => id);
            const purposes = [MessagePurposeEnum.POLL, MessagePurposeEnum.LINEUP];
            const live = yield* db
                .select({ sessionId: messageRef.entityId, chatId: messageRef.chatId, kind: messageRef.purpose })
                .from(messageRef)
                .where(and(inArray(messageRef.entityId, ids), inArray(messageRef.purpose, purposes)));
            const imported = yield* db
                .select({ sessionId: extraction.entityId, chatId: sourceRef.chatId, kind: sourceRef.kind })
                .from(extraction)
                .innerJoin(sourceRef, eq(sourceRef.id, extraction.sourceRefId))
                .where(and(inArray(extraction.entityId, ids), inArray(sourceRef.kind, [SourceRefKindEnum.POLL, SourceRefKindEnum.LINEUP])));
            const isOwn = (post: { readonly chatId: bigint | number | null }): boolean =>
                isDefined(post.chatId) ? BigInt(post.chatId) === chatId : isMain;

            return games.filter(({ id }) => {
                const posts = [...live, ...imported].filter(({ sessionId }) => sessionId === id);
                const isPolled = posts.some(({ kind }) => kind === MessagePurposeEnum.POLL);

                return (
                    posts.some(post => isOwn(post) && (post.kind === MessagePurposeEnum.POLL || isMain || !isPolled)) ||
                    (isMain && isEmptyArray(posts))
                );
            });
        });

        const recordAuthor = Effect.fn('IngestService.recordAuthor')(function* (communityId: CommunityIdType, message: GroupMessage) {
            yield* db.transaction(transaction =>
                Effect.gen(function* () {
                    const [sender] = yield* transaction
                        .select({ anonymizedAt: person.anonymizedAt })
                        .from(person)
                        .where(eq(person.id, message.senderPersonId))
                        .for('share');

                    if (isDefined(sender?.anonymizedAt)) {
                        return;
                    }

                    yield* transaction
                        .insert(telegramAuthor)
                        .values({
                            communityId,
                            displayName: message.senderName,
                            tgUserId: message.senderTgUserId,
                            personId: message.senderPersonId,
                            messageCount: 1,
                            firstSeenAt: message.sentAt,
                            lastSeenAt: message.sentAt
                        })
                        .onConflictDoUpdate({
                            target: [telegramAuthor.communityId, telegramAuthor.displayName],
                            set: {
                                tgUserId: sql`coalesce(${telegramAuthor.tgUserId}, excluded.tg_user_id)`,
                                personId: sql`coalesce(${telegramAuthor.personId}, excluded.person_id)`,
                                messageCount: sql`${telegramAuthor.messageCount} + 1`,
                                lastSeenAt: sql`excluded.last_seen_at`
                            }
                        });
                })
            );
        });

        const venueIdFor = Effect.fn('IngestService.venueIdFor')(function* (
            communityId: CommunityIdType,
            config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
            venueKey: string | undefined
        ) {
            const name = config.venues.find(entry => entry.key === venueKey)?.name;

            const found = isDefined(name) ? yield* venueService.findByName(communityId, name) : null;

            return found?.status === VenueStatusEnum.ACTIVE ? found.id : null;
        });

        const footballOn = Effect.fn('IngestService.footballOn')(function* (communityId: CommunityIdType, localDate: string) {
            const sessions = yield* sessionService.list(communityId, { from: localDate, to: localDate });

            return sessions.filter(({ sport }) => sport === SportEnum.FOOTBALL);
        });

        const gamesOn = Effect.fn('IngestService.gamesOn')(function* (communityId: CommunityIdType, localDate: string) {
            const sessions = yield* footballOn(communityId, localDate);

            return sessions.filter(({ status }) => status !== SessionStatusEnum.CANCELLED);
        });

        const ensureSession = Effect.fn('IngestService.ensureSession')(function* (
            { communityId, config }: IngestContext,
            fact: NonNullable<ReturnType<typeof extractPoll>> | LineupFactInterface,
            { games, canCreate }: { readonly games: readonly SessionViewInterface[]; readonly canCreate: boolean }
        ) {
            const venueId = yield* venueIdFor(communityId, config, fact.venueKey);
            const countConflicts = (game: SessionViewInterface): number =>
                Number(isDefined(venueId) && isDefined(game.venueId) && venueId !== game.venueId) +
                Number(isDefined(fact.localTime) && fact.localTime !== game.localTime);
            const isOtherGame = (game: SessionViewInterface): boolean =>
                countConflicts(game) > 1 ||
                (isDefined(fact.localTime) && Math.abs(minutesOf(fact.localTime) - minutesOf(game.localTime)) >= separateGamesMinutes);
            const possible = games.filter(game => !isOtherGame(game));
            const exact = possible.filter(game => countConflicts(game) === 0);
            const [match, ...others] = isNotEmptyArray(exact) ? exact : possible;

            if (isNotEmptyArray(others)) {
                yield* Effect.logWarning('ingest_game_ambiguous', { communityId });

                return Option.none<SessionIdType>();
            }

            if (isDefined(match)) {
                // A posted squad takes the draft before the session and list, just like guest and paste edits
                if ('teams' in fact) {
                    yield* teamDraftService.lockedVersion(match.id);
                }
                if (isDefined(venueId) && !isDefined(match.venueId)) {
                    yield* venueService.attach(communityId, match.id, venueId);
                }

                return Option.fromNullishOr(match.id);
            }

            if (!canCreate) {
                return Option.none<SessionIdType>();
            }

            const created = yield* sessionService.create({
                communityId,
                timezone: config.timeZone,
                localDate: fact.localDate,
                localTime: fact.localTime ?? '19:00',
                venueId,
                capacityMax: 'teams' in fact ? null : (fact.capacityMax ?? null),
                title: fact.title,
                actorPersonId: null
            });

            return Option.fromNullishOr(created);
        });

        const rememberMessage = Effect.fn('IngestService.rememberMessage')(function* (
            message: GroupMessage,
            purpose: MessagePurposeEnum.POLL | MessagePurposeEnum.LINEUP,
            sessionId: SessionIdType
        ) {
            yield* db
                .insert(messageRef)
                .values({ chatId: message.chatId, messageId: message.messageId, purpose, entityType: 'session', entityId: sessionId })
                .onConflictDoNothing();
        });

        // A squad of another chat joins a game polled there, or makes the only game of its day
        const applyLineup = Effect.fn('IngestService.applyLineup')(function* (
            { communityId, config }: IngestContext,
            fact: LineupFactInterface,
            message: GroupMessage
        ) {
            const otherChatId = message.isMain ? null : Number(message.chatId);
            const sameDay = yield* footballOn(communityId, fact.localDate);
            const own = yield* gamesOfChat(sameDay, message);
            const found = yield* ensureSession({ communityId, config }, fact, {
                games: own.filter(({ status }) => status !== SessionStatusEnum.CANCELLED),
                canCreate: !isDefined(otherChatId) || isEmptyArray(sameDay)
            });

            if (Option.isNone(found)) {
                return false;
            }
            const sessionId = found.value;
            const stored = yield* handSquadService.store({
                communityId,
                sessionId,
                lineup: fact,
                senderName: message.senderName,
                ...(isDefined(otherChatId) ? { chatId: otherChatId } : {})
            });
            if (stored) {
                yield* rememberMessage(message, MessagePurposeEnum.LINEUP, sessionId);
            }
            return stored;
        });

        const groupMessage = Effect.fn('IngestService.groupMessage')(function* (
            communityId: CommunityIdType,
            importedConfig: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
            message: GroupMessage
        ) {
            yield* recordAuthor(communityId, message);

            const telegramMessage = {
                id: message.messageId,
                kind: 'message' as const,
                sentAt: message.sentAt,
                author: message.senderName,
                authorId: Number(message.senderTgUserId),
                text: message.text,
                poll: message.poll,
                media: []
            };
            if (!message.isTrusted) {
                return { poll: false, lineup: false } satisfies LiveIngestResult;
            }

            const config = yield* venueService.withKnown(communityId, importedConfig);
            const venueOf = makeVenueMatcher(config);
            const rules = Option.fromNullishOr(config.otherChats?.find(({ chatId }) => BigInt(chatId) === message.chatId)).pipe(
                Option.map(chat => chatRules(config, chat))
            );
            let unknownPlace: LiveIngestResult['unknownPlace'] | null = null;
            const poll = Option.fromNullishOr(extractPoll(telegramMessage, config, venueOf)).pipe(
                Option.filter(fact => !fact.isReserve && !fact.isChoice && fact.sport === SportEnum.FOOTBALL),
                Option.filter(fact => Option.isNone(rules) || rules.value.kindOf(fact) === 'regular')
            );
            const lineup = Option.fromNullishOr(extractLineup(telegramMessage, config, venueOf)).pipe(
                Option.filter(fact => Option.isNone(rules) || rules.value.kindOf(fact) === 'regular')
            );
            const cancellation = Option.fromNullishOr(
                extractCancellation(telegramMessage, config, { organizers: new Set([message.senderName]), venueOf })
            ).pipe(
                Option.filter(({ isExplicit }) => isExplicit),
                Option.filter(fact => Option.isNone(rules) || rules.value.kindOf(fact) === 'regular')
            );

            if (Option.isSome(poll)) {
                const games = yield* gamesOn(communityId, poll.value.localDate);
                const sessionId = yield* ensureSession({ communityId, config }, poll.value, { games, canCreate: true });

                if (Option.isSome(sessionId)) {
                    yield* rememberMessage(message, MessagePurposeEnum.POLL, sessionId.value);
                    const game = yield* sessionService.get(sessionId.value);

                    if (!isDefined(poll.value.venueKey) && Option.exists(game, ({ venueId }) => !isDefined(venueId))) {
                        unknownPlace = { sessionId: sessionId.value, text: poll.value.title };
                    }
                }
            }

            const isStored = Option.isSome(lineup)
                ? yield* db.withCommunityLock({ id: communityId }, applyLineup({ communityId, config }, lineup.value, message))
                : true;

            const sameDay = Option.isSome(cancellation) ? yield* gamesOn(communityId, cancellation.value.localDate) : [];
            const [target, ...others] = yield* gamesOfChat(sameDay, message);
            const toCancel = isDefined(target) && isEmptyArray(others) && target.status !== SessionStatusEnum.PLAYED ? target : null;

            return {
                poll: Option.isSome(poll),
                lineup: Option.isSome(lineup),
                ...(isStored ? {} : { isSquadSkipped: true }),
                ...(isDefined(toCancel) && Option.isSome(cancellation)
                    ? { cancellation: { sessionId: toCancel.id, reason: cancellation.value.reason } }
                    : {}),
                ...(isDefined(unknownPlace) ? { unknownPlace } : {})
            } satisfies LiveIngestResult;
        });

        return { groupMessage };
    })
}) {
    static readonly layer = Layer.effect(IngestService, IngestService.make);
}
