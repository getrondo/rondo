import { layer, expect } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { type CommunityIdType, ChatPurposeEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { linkGroup } from '@rondo/core/testing';
import {
    DbService,
    community,
    session,
    ingestRun,
    sourceRef,
    importedPoll,
    lineupEntry,
    EntryResolutionEnum,
    ImportedPollKindEnum,
    IngestSourceEnum,
    SourceRefKindEnum
} from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { sql, eq, and, gte } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { groupFixture } from '../@generic/constant/group-fixture.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { deliver } from '../@generic/util/deliver.util.ts';

const moved = -1_000_029_002;

const post = ({
    chatId,
    messageId,
    sentAt,
    content
}: {
    readonly chatId: number;
    readonly messageId: number;
    readonly sentAt: string;
    readonly content: { readonly question?: string; readonly text?: string };
}) =>
    deliver({
        message: {
            message_id: messageId,
            date: Date.parse(sentAt) / 1000,
            chat: { id: chatId, type: 'supergroup', title: 'Second' },
            from: { id: 2901, is_bot: false, first_name: 'Admin 2901' },
            ...(isDefined(content.text) ? { text: content.text } : {}),
            ...(isDefined(content.question) ? { poll: groupFixture.groupPoll(`organizer-${messageId}`, content.question, ['+', '-']) } : {})
        }
    });

const seedMatchChat = Effect.fn('test.seedMatchChat')(function* (slug: string, chatId: number) {
    const db = yield* DbService;
    const { communityId } = yield* seasonFixture.seedSeason(slug, { groupChatId: null, adminId: 2901 });
    yield* linkGroup(communityId, { chatId, title: 'Second', purpose: ChatPurposeEnum.OTHER });
    const otherChats = [{ chatId, exportDir: 'second', matchPatterns: ['friendly'] }];
    yield* db
        .update(community)
        .set({ settings: sql`jsonb_set(${community.settings}, '{ingest,otherChats}', ${JSON.stringify(otherChats)}::jsonb)` })
        .where(eq(community.id, communityId));

    return communityId;
});

const newGames = Effect.fn('test.newGames')(function* (communityId: CommunityIdType) {
    const db = yield* DbService;
    const games = yield* db
        .select({ date: session.localDate })
        .from(session)
        .where(and(eq(session.communityId, communityId), gte(session.localDate, '2027-01-01')));

    return games.map(({ date }) => date).toSorted();
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('a second group that also has matches', it => {
    it.effect('makes weekly games from organizer posts of a group with matches, never its matches and friendlies', () =>
        recordTelegram(function* () {
            const communityId = yield* seedMatchChat('second-live', -29_001);
            yield* post({ chatId: -29_001, messageId: 1, sentAt: '2027-01-08T08:00:00Z', content: { question: 'Завтра, 12.00 North' } });
            yield* post({
                chatId: -29_001,
                messageId: 2,
                sentAt: '2027-01-12T08:00:00Z',
                content: { question: 'Сегодня, 19.00 North, friendly' }
            });
            yield* post({
                chatId: -29_001,
                messageId: 3,
                sentAt: '2027-01-10T08:00:00Z',
                content: { text: 'Составы на сегодня, North:\n🟢Я, Иван\n🔵Олег, Семён' }
            });
            const none = yield* newGames(communityId);
            yield* post({ chatId: -29_001, messageId: 4, sentAt: '2027-01-13T08:00:00Z', content: { question: 'Сегодня, 19.00 North' } });
            const weekly = yield* newGames(communityId);

            expect(none).toEqual([]);
            expect(weekly).toEqual(['2027-01-13']);
        })
    );

    it.effect('moves imported posts and the match rules of a group that became a supergroup', () =>
        recordTelegram(function* () {
            const db = yield* DbService;
            const communityId = yield* seedMatchChat('second-move', -29_002);
            const [game] = yield* db.select({ id: session.id }).from(session).where(eq(session.communityId, communityId)).limit(1);
            const sessionId = requiredId(game?.id);
            const [run] = yield* db
                .insert(ingestRun)
                .values({ communityId, source: IngestSourceEnum.TELEGRAM_JSON, fileSha256: 'sha', parserVersion: '2' })
                .returning();
            const at = new Date('2026-11-01T08:00:00Z');
            const ofRun = { runId: requiredId(run?.id), communityId, chatId: -29_002, sentAt: at };
            yield* db.insert(sourceRef).values([
                { ...ofRun, messageId: 1, kind: SourceRefKindEnum.POLL },
                { ...ofRun, messageId: 2, kind: SourceRefKindEnum.POLL },
                { ...ofRun, chatId: moved, messageId: 2, kind: SourceRefKindEnum.POLL }
            ]);
            yield* db.insert(importedPoll).values({
                pollId: 'second-move',
                communityId,
                sessionId,
                chatId: -29_002,
                messageId: 1,
                postedAt: at,
                kind: ImportedPollKindEnum.PARTICIPATION,
                answers: 2
            });
            yield* db.insert(lineupEntry).values({
                sessionId,
                chatId: -29_002,
                messageId: 3,
                teamOrdinal: 9,
                position: 1,
                raw: 'Иван',
                resolvedBy: EntryResolutionEnum.GUEST
            });
            yield* deliver({
                message: {
                    message_id: 5,
                    date: 1_795_680_000,
                    chat: { id: -29_002, type: 'group', title: 'Second' },
                    from: { id: 2901, is_bot: false, first_name: 'Admin 2901' },
                    migrate_to_chat_id: moved
                }
            });
            yield* post({ chatId: moved, messageId: 6, sentAt: '2027-01-08T08:00:00Z', content: { question: 'Завтра, 12.00 North' } });
            const refs = yield* db.select().from(sourceRef).where(eq(sourceRef.communityId, communityId));
            const [poll] = yield* db.select().from(importedPoll).where(eq(importedPoll.pollId, 'second-move'));
            const [entry] = yield* db
                .select()
                .from(lineupEntry)
                .where(and(eq(lineupEntry.sessionId, sessionId), eq(lineupEntry.teamOrdinal, 9)));

            expect(refs.map(ref => [ref.chatId, ref.messageId]).toSorted((left, right) => Number(left[1]) - Number(right[1]))).toEqual([
                [moved, 1],
                [moved, 2]
            ]);
            expect(poll?.chatId).toBe(moved);
            expect(entry?.chatId).toBe(moved);
            expect(yield* newGames(communityId)).toEqual([]);
        })
    );
});
