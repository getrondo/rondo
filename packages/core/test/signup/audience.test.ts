import { expect, layer } from '@effect/vitest';
import {
    type SessionIdType,
    ChatPurposeEnum,
    MembershipStatusEnum,
    SignupRoleEnum,
    SignupStatusEnum,
    VenueKindEnum
} from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import {
    DbService,
    extraction,
    importedPoll,
    ingestRun,
    messageRef,
    signup,
    sourceRef,
    ImportedPollKindEnum,
    IngestSourceEnum,
    MessagePurposeEnum,
    SourceRefKindEnum
} from '@rondo/db';
import { refusal, makeRecorder, recordingTest } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { CommunityService } from '../../src/community/service/community.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { PollAudienceService } from '../../src/signup/service/poll-audience.service.ts';
import { GameHistoryService } from '../../src/suggestion/service/game-history.service.ts';
import { CoreTestLayer, linkGroup, seedCommunity, seedConfig, teamsActionAsOwner } from '../../src/testing.ts';
import { confirmAsOwner } from '../@generic/util/confirm-as-owner.util.ts';

const importSentAt = new Date('2026-11-16T10:00:00Z');
const pollPostedAt = new Date('2026-12-01T10:00:00Z');
const main = -7001;
const second = -7002;

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const callsTo = (chatId: number, since: number) => recorder.calls.slice(since).filter(call => call.payload.chat_id === chatId);

    return { recorder, callsTo };
});

const pollRef = (chatId: bigint, messageId: number, entityId: SessionIdType) =>
    ({ chatId, messageId, entityId, purpose: MessagePurposeEnum.POLL, entityType: 'session' }) as const;

layer(CoreTestLayer, { timeout: 60_000 })('one game, one poll, several chats', it => {
    it.effect('adds a second chat on /link and keeps the first as the default', () =>
        record(function* () {
            const communityService = yield* CommunityService;

            const { communityId } = yield* seedCommunity(seedConfig('audience-link'));
            yield* linkGroup(communityId, { chatId: main, title: 'Main', purpose: ChatPurposeEnum.MAIN });
            yield* linkGroup(communityId, { chatId: second, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            yield* linkGroup(communityId, { chatId: main, title: 'Main', purpose: ChatPurposeEnum.MAIN, topicId: 9 });
            const chats = yield* communityService.linkedChatsOf(communityId);
            const fallback = yield* communityService.mainGroupOf(communityId);

            expect(chats.map(chat => [chat.chatId, chat.topicId, chat.title])).toEqual([
                [BigInt(main), 9, 'Main'],
                [BigInt(second), null, 'Second']
            ]);
            expect(Option.getOrNull(fallback)?.chatId).toBe(BigInt(main));
        })
    );

    it.effect('posts the poll to the chosen chat, forwards it to another and sends notices where the poll is', () =>
        record(function* ({ recorder, callsTo }) {
            const pollAudienceService = yield* PollAudienceService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId, venueIdByName } = yield* seedCommunity(seedConfig('audience-forward'));
            yield* linkGroup(communityId, { chatId: main, title: 'Main', purpose: ChatPurposeEnum.MAIN });
            yield* linkGroup(communityId, { chatId: second, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            const start = recorder.calls.length;
            const created = yield* confirmAsOwner(communityId, {
                _tag: 'create_session',
                localDate: '2026-12-02',
                localTime: '19:00',
                venueId: venueIdByName.get('Park Field') ?? null,
                capacityMax: 2,
                title: null,
                announce: true,
                chatId: String(second)
            });
            const [ref] = yield* db
                .select()
                .from(messageRef)
                .where(eq(messageRef.chatId, BigInt(second)));
            const sessionId = requiredId(ref?.entityId);
            const forwarded = yield* confirmAsOwner(communityId, { _tag: 'forward_poll', sessionId, chatId: String(main) });
            const again = yield* confirmAsOwner(communityId, { _tag: 'forward_poll', sessionId, chatId: String(main) });
            const audience = yield* pollAudienceService.audience(sessionId);
            const personId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 8101n, firstName: 'Voter' },
                MembershipStatusEnum.ACTIVE
            );
            yield* db.insert(signup).values({ sessionId, personId, role: SignupRoleEnum.FIELD, status: SignupStatusEnum.IN });
            const beforeNotice = recorder.calls.length;
            yield* confirmAsOwner(communityId, { _tag: 'update_session', sessionId, localTime: '20:00', notify: true });
            const teams = yield* teamsActionAsOwner({ communityId, sessionId }, null);
            yield* confirmAsOwner(communityId, teams);

            expect(created._tag).toBe('done');
            expect(
                callsTo(second, start)
                    .slice(0, 3)
                    .map(call => call.method)
            ).toEqual(['sendPoll', 'sendRichMessage', 'pinChatMessage']);
            expect(forwarded._tag).toBe('done');
            expect(
                callsTo(main, start)
                    .slice(0, 2)
                    .map(call => call.method)
            ).toEqual(['forwardMessage', 'pinChatMessage']);
            expect(callsTo(main, start)[0]?.payload).toMatchObject({ from_chat_id: second });
            expect(again).toMatchObject({ _tag: 'failed', failure: { code: 'poll_already_in_chat' } });
            expect(audience.map(target => target.chatId)).toEqual([BigInt(second), BigInt(main)]);
            expect(callsTo(main, beforeNotice).map(call => call.method)).toEqual(['sendMessage', 'sendMessage']);
            expect(callsTo(second, beforeNotice).map(call => call.method)).toEqual(['sendMessage', 'sendMessage']);
        })
    );

    it.effect('reports a refused forward and never sends a second poll', () =>
        record(function* ({ recorder }) {
            const pollAudienceService = yield* PollAudienceService;
            const sessionService = yield* SessionService;

            const { communityId } = yield* seedCommunity(seedConfig('audience-refused'));
            yield* linkGroup(communityId, { chatId: main, title: 'Main', purpose: ChatPurposeEnum.MAIN });
            yield* linkGroup(communityId, { chatId: second, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            const sessionId = yield* sessionService.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-12-03',
                localTime: '19:00',
                venueId: null,
                capacityMax: 10,
                title: null,
                actorPersonId: null
            });
            const noPoll = yield* confirmAsOwner(communityId, { _tag: 'forward_poll', sessionId, chatId: String(second) });
            yield* confirmAsOwner(communityId, { _tag: 'announce_session', sessionId });
            const start = recorder.calls.length;
            recorder.failures.set('forwardMessage', refusal('forwardMessage', 'Bad Request: chat not found'));
            const refused = yield* confirmAsOwner(communityId, { _tag: 'forward_poll', sessionId, chatId: String(second) });
            recorder.failures.delete('forwardMessage');
            const stranger = yield* confirmAsOwner(communityId, { _tag: 'forward_poll', sessionId, chatId: '-999' });
            const audience = yield* pollAudienceService.audience(sessionId);

            expect(noPoll).toMatchObject({ _tag: 'failed', failure: { code: 'no_open_poll' } });
            expect(refused).toEqual(expect.objectContaining({ _tag: 'failed', failure: { code: 'telegram_refused' } }));
            expect(recorder.calls.slice(start).filter(call => call.method === 'sendPoll')).toHaveLength(0);
            expect(stranger).toMatchObject({ _tag: 'failed', failure: { code: 'chat_not_linked' } });
            expect(audience.map(target => target.chatId)).toEqual([BigInt(main)]);
        })
    );

    it.effect('sends notices only to chats still linked to the game community or the admin chat, and never to a stand-in', () =>
        record(function* ({ recorder }) {
            const pollAudienceService = yield* PollAudienceService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('audience-filter'));
            const { communityId: other } = yield* seedCommunity(seedConfig('audience-filter-other'));
            yield* linkGroup(communityId, { chatId: -7101, title: 'Main', purpose: ChatPurposeEnum.MAIN });
            yield* linkGroup(other, { chatId: -7102, title: 'Foreign', purpose: ChatPurposeEnum.MAIN });
            const base = {
                communityId,
                timezone: 'Europe/Vienna',
                localTime: '19:00',
                venueId: null,
                capacityMax: 10,
                title: null,
                actorPersonId: null
            };
            const mixed = yield* sessionService.create({ ...base, localDate: '2026-12-03' });
            const foreignOnly = yield* sessionService.create({ ...base, localDate: '2026-12-04' });
            yield* db
                .insert(messageRef)
                .values([
                    pollRef(-7101n, 1, mixed),
                    pollRef(-7102n, 2, mixed),
                    pollRef(7103n, 3, mixed),
                    pollRef(-7104n, 4, mixed),
                    pollRef(-7102n, 5, foreignOnly)
                ]);
            const audience = yield* pollAudienceService.audience(mixed);
            const start = recorder.calls.length;
            yield* confirmAsOwner(communityId, { _tag: 'update_session', sessionId: foreignOnly, localTime: '20:00', notify: true });

            expect(audience.map(target => target.chatId)).toEqual([-7101n, 7103n]);
            expect(recorder.calls.slice(start).filter(call => call.method === 'sendMessage')).toEqual([]);
        })
    );

    it.effect('knows the chats in which the poll of an imported game was posted', () =>
        record(function* () {
            const gameHistoryService = yield* GameHistoryService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId, venueIdByName } = yield* seedCommunity(seedConfig('audience-import'));
            const venueId = venueIdByName.get('Park Field') ?? null;
            const game = {
                communityId,
                timezone: 'Europe/Vienna',
                localTime: '19:00',
                venueId,
                capacityMax: null,
                title: null,
                actorPersonId: null
            };
            const sessionIds = yield* Effect.all(
                Array.from(['2026-11-16', '2026-11-18', '2026-11-20'], localDate => sessionService.create({ ...game, localDate })),
                { concurrency: 1 }
            );
            const [run] = yield* db
                .insert(ingestRun)
                .values({ communityId, source: IngestSourceEnum.TELEGRAM_JSON, fileSha256: 'sha', parserVersion: '2' })
                .returning();
            const posts = [
                { session: 0, chatId: null },
                { session: 1, chatId: second },
                { session: 2, chatId: second },
                { session: 2, chatId: null }
            ];
            const refs = yield* db
                .insert(sourceRef)
                .values(
                    posts.map(({ chatId }, index) => ({
                        runId: requiredId(run?.id),
                        communityId,
                        chatId,
                        messageId: index,
                        sentAt: importSentAt,
                        kind: SourceRefKindEnum.POLL
                    }))
                )
                .returning();
            yield* db.insert(extraction).values(
                posts.map((post, index) => ({
                    sourceRefId: requiredId(refs[index]?.id),
                    entityType: 'scheduling.session',
                    entityId: requiredId(sessionIds[post.session])
                }))
            );
            const chatsOf = () =>
                gameHistoryService
                    .football(communityId, '2026-11-01', [VenueKindEnum.TRAINING])
                    .pipe(
                        Effect.map(history =>
                            history.toSorted((left, right) => left.localDate.localeCompare(right.localDate)).map(past => past.chatIds)
                        )
                    );
            const unlinked = yield* chatsOf();
            yield* linkGroup(communityId, { chatId: main - 20, title: 'Main', purpose: ChatPurposeEnum.MAIN });
            yield* linkGroup(communityId, { chatId: second - 10, title: 'Second', purpose: ChatPurposeEnum.OTHER });
            const linked = yield* chatsOf();

            expect(unlinked).toEqual([[], [String(second)], [String(second)]]);
            expect(linked).toEqual([[String(main - 20)], [String(second)], [String(main - 20), String(second)]]);
        })
    );

    it.effect('does not offer to post an imported game that already has an organizer poll', () =>
        record(function* () {
            const gameHistoryService = yield* GameHistoryService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('audience-planned'));
            const game = {
                communityId,
                timezone: 'Europe/Vienna',
                localTime: '19:00',
                venueId: null,
                capacityMax: null,
                title: null,
                actorPersonId: null
            };
            const sessionIds = yield* Effect.all(
                Array.from(['2026-12-02', '2026-12-04', '2026-12-07'], localDate => sessionService.create({ ...game, localDate })),
                { concurrency: 1 }
            );
            const poll = { communityId, messageId: 1, postedAt: pollPostedAt, answers: 2 };
            yield* db.insert(importedPoll).values([
                { ...poll, pollId: 'planned-1', sessionId: requiredId(sessionIds[0]), kind: ImportedPollKindEnum.PARTICIPATION },
                { ...poll, pollId: 'planned-2', sessionId: requiredId(sessionIds[1]), kind: ImportedPollKindEnum.RESERVE }
            ]);
            const planned = yield* gameHistoryService.planned(communityId, '2026-12-01');

            expect(planned.map(({ localDate, hasPoll }) => [localDate, hasPoll])).toEqual([
                ['2026-12-02', true],
                ['2026-12-04', false],
                ['2026-12-07', false]
            ]);
        })
    );
});
