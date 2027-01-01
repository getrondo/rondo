import { expect, layer } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { SessionStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, attendance, messageRef, personAlias, session, teamMember, telegramAuthor } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';

import { IngestService } from '../../src/ingest/service/ingest.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { seedCommunity } from '../../src/testing/util/seed-community.util.ts';
import { seedConfig } from '../../src/testing/util/seed-config.util.ts';

const config = seedConfig('live-fc');

layer(CoreTestLayer, { timeout: 60_000 })('live group listener', it => {
    it.effect('turns a poll and a line-up into session data and only suggests a cancellation', () =>
        recordTelegram(function* () {
            const ingestService = yield* IngestService;

            const telegramAccountService = yield* TelegramAccountService;

            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(config);
            const organizer = { id: 7n, firstName: 'Org' };
            const organizerPersonId = yield* telegramAccountService.upsert(organizer);
            const base = {
                chatId: -100n,
                isMain: true,
                senderPersonId: organizerPersonId,
                senderTgUserId: organizer.id,
                senderName: 'Org',
                isTrusted: true
            };

            const poll = yield* ingestService.groupMessage(communityId, config, {
                ...base,
                messageId: 1,
                sentAt: new Date('2026-05-03T18:00:00Z'),
                poll: { question: 'Понедельник, 4 мая, 19.00 North. 18 чел', answers: ['+', '-'] }
            });
            const storeLineup = ingestService.groupMessage(communityId, config, {
                ...base,
                messageId: 2,
                sentAt: new Date('2026-05-04T15:00:00Z'),
                text: 'Составы на сегодня, North:\n🟢Я, Иван, Пётр вратарь\n🔵Олег, Семён, Павел'
            });
            yield* db.execute(sql`alter table play.lineup_entry add constraint reject_lineup check (false) not valid`);
            yield* storeLineup.pipe(
                Effect.flip,
                Effect.ensuring(db.execute(sql`alter table play.lineup_entry drop constraint reject_lineup`).pipe(Effect.orDie))
            );
            const lineup = yield* storeLineup;
            const authors = yield* db.select().from(telegramAuthor).where(eq(telegramAuthor.communityId, communityId));
            expect(authors).toMatchObject([{ messageCount: 2 }]);
            const [played] = yield* db.select().from(session).where(eq(session.communityId, communityId));
            const members = yield* db
                .select()
                .from(teamMember)
                .where(eq(teamMember.sessionId, requiredId(played?.id)));
            const selfMember = members.find(member => member.personId === organizerPersonId);
            const aliases = yield* db.select().from(personAlias).where(eq(personAlias.communityId, communityId));

            yield* ingestService.groupMessage(communityId, config, {
                ...base,
                messageId: 3,
                sentAt: new Date('2026-05-08T10:00:00Z'),
                poll: { question: 'Пятница, 8 мая, 19.30 Park', answers: ['+', '-'] }
            });
            const cancellation = yield* ingestService.groupMessage(communityId, config, {
                ...base,
                messageId: 4,
                sentAt: new Date('2026-05-08T12:00:00Z'),
                text: 'Сегодня отмена, дождь'
            });
            const [cancelled] = yield* db
                .select()
                .from(session)
                .where(and(eq(session.communityId, communityId), eq(session.localDate, '2026-05-08')));
            const stillPlayed = yield* db
                .select()
                .from(attendance)
                .where(eq(attendance.sessionId, requiredId(played?.id)));

            expect(poll).toMatchObject({ poll: true, lineup: false });
            expect(lineup).toMatchObject({ lineup: true });
            expect(played).toMatchObject({ localDate: '2026-05-04', status: 'locked', capacityMax: 18 });
            expect(members).toHaveLength(6);
            expect(isDefined(selfMember)).toBe(true);
            expect(aliases.map(alias => alias.aliasNorm).toSorted()).toEqual(['иван', 'олег', 'павел', 'петр', 'семен']);
            expect(cancellation.cancellation).toEqual({ sessionId: cancelled?.id, reason: 'weather' });
            expect(cancelled?.status).toBe('open');
            expect(stillPlayed).toHaveLength(6);
        })
    );

    it.effect('ignores line-ups and cancellations from members, even one named like the organizer', () =>
        recordTelegram(function* () {
            const ingestService = yield* IngestService;

            const telegramAccountService = yield* TelegramAccountService;

            const db = yield* DbService;
            const scoped = seedConfig('live-member-fc');
            const { communityId } = yield* seedCommunity(scoped);
            const member = { id: 8n, firstName: 'Org' };
            const personId = yield* telegramAccountService.upsert(member);
            const base = {
                chatId: -101n,
                isMain: true,
                senderPersonId: personId,
                senderTgUserId: member.id,
                senderName: 'Org',
                isTrusted: false
            };

            yield* ingestService.groupMessage(communityId, scoped, {
                ...base,
                isTrusted: true,
                messageId: 1,
                sentAt: new Date('2026-05-08T10:00:00Z'),
                poll: { question: 'Пятница, 8 мая, 19.30 Park', answers: ['+', '-'] }
            });
            const result = yield* ingestService.groupMessage(communityId, scoped, {
                ...base,
                messageId: 2,
                sentAt: new Date('2026-05-08T12:00:00Z'),
                text: 'Сегодня отмена, дождь'
            });
            const lineup = yield* ingestService.groupMessage(communityId, scoped, {
                ...base,
                messageId: 3,
                sentAt: new Date('2026-05-08T13:00:00Z'),
                text: 'Составы на сегодня, Park:\n🟢Иван, Пётр\n🔵Олег, Семён'
            });
            yield* ingestService.groupMessage(communityId, scoped, {
                ...base,
                isTrusted: true,
                messageId: 4,
                sentAt: new Date('2026-05-08T14:00:00Z'),
                text: 'Переносим сегодняшний футбол на завтра'
            });
            yield* ingestService.groupMessage(communityId, scoped, {
                ...base,
                isTrusted: true,
                messageId: 5,
                sentAt: new Date('2026-05-08T15:00:00Z'),
                text: 'Сегодня ничего не отменяем, играем, дождь небольшой'
            });
            const [kept] = yield* db.select().from(session).where(eq(session.communityId, communityId));

            expect(isDefined(result.cancellation)).toBe(false);
            expect(lineup.lineup).toBe(false);
            expect(kept?.status).toBe('open');
        })
    );

    it.effect('warns and skips an ambiguous poll between two games and never reopens a played one', () =>
        recordTelegram(function* () {
            const ingestService = yield* IngestService;

            const telegramAccountService = yield* TelegramAccountService;

            const db = yield* DbService;
            const scoped = seedConfig('two-games-fc');
            const { communityId } = yield* seedCommunity(scoped);
            const personId = yield* telegramAccountService.upsert({ id: 9n, firstName: 'Org' });
            const base = {
                chatId: -103n,
                isMain: true,
                senderPersonId: personId,
                senderTgUserId: 9n,
                senderName: 'Org',
                isTrusted: true
            };
            const pollAt = (messageId: number, time: string) =>
                ingestService.groupMessage(communityId, scoped, {
                    ...base,
                    messageId,
                    sentAt: new Date('2026-05-08T08:00:00Z'),
                    poll: { question: `Пятница, 8 мая, ${time} Park`, answers: ['+', '-'] }
                });
            yield* pollAt(1, '19.00');
            yield* pollAt(2, '21.00');
            const logs: unknown[] = [];
            const logger = Logger.make(({ message }) => logs.push(message));
            yield* pollAt(4, '20.00').pipe(Effect.provideService(Logger.CurrentLoggers, new Set([logger])));
            const refs = yield* db
                .select()
                .from(messageRef)
                .where(and(eq(messageRef.chatId, base.chatId), eq(messageRef.messageId, 4)));

            expect(logs.flat()).toEqual(['ingest_game_ambiguous', { communityId }]);
            expect(refs).toEqual([]);
            const games = yield* db.select().from(session).where(eq(session.communityId, communityId)).orderBy(session.startsAt);
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.communityId, communityId));
            yield* ingestService.groupMessage(communityId, scoped, {
                ...base,
                messageId: 3,
                sentAt: new Date('2026-05-08T21:30:00Z'),
                text: 'Составы на сегодня, 19.00 Park:\n🟢Иван, Пётр\n🔵Олег, Семён'
            });
            const after = yield* db.select({ status: session.status }).from(session).where(eq(session.communityId, communityId));

            expect(games).toHaveLength(2);
            expect(after.map(row => row.status)).toEqual(['played', 'played']);
        })
    );

    it.effect('uses the import rules: squads by structure and no cancellation from questions', () =>
        recordTelegram(function* () {
            const ingestService = yield* IngestService;

            const telegramAccountService = yield* TelegramAccountService;

            const db = yield* DbService;
            const scoped = seedConfig('same-rules-fc');
            const { communityId } = yield* seedCommunity(scoped);
            const personId = yield* telegramAccountService.upsert({ id: 77n, firstName: 'Org' });
            const post = (messageId: number, text: string) =>
                ingestService.groupMessage(communityId, scoped, {
                    chatId: -177n,
                    isMain: true,
                    messageId,
                    sentAt: new Date('2026-05-08T12:00:00Z'),
                    senderPersonId: personId,
                    senderTgUserId: 77n,
                    senderName: 'Org',
                    isTrusted: true,
                    text
                });
            const squad = yield* post(1, '🟢Я, Иван, Пётр, Олег\n🔵Семён, Павел, Глеб, Ян');
            const asked = yield* post(2, 'Все приходят сегодня? Никто не отменяется?');
            const unclear = yield* post(3, 'Он отменился');
            const games = yield* db.select().from(session).where(eq(session.communityId, communityId));

            expect(squad.lineup).toBe(true);
            expect([asked.cancellation, unclear.cancellation]).toEqual([undefined, undefined]);
            expect(games).toHaveLength(1);
        })
    );

    it.effect('makes only weekly games of a chat that also has matches', () =>
        recordTelegram(function* () {
            const ingestService = yield* IngestService;

            const telegramAccountService = yield* TelegramAccountService;

            const db = yield* DbService;
            const chatId = -900;
            const matches = { ...seedConfig('live-matches'), otherChats: [{ chatId, exportDir: 'second', matchPatterns: ['friendly'] }] };
            const { communityId } = yield* seedCommunity(matches);
            const personId = yield* telegramAccountService.upsert({ id: 900n, firstName: 'Org' });
            const base = { senderPersonId: personId, senderTgUserId: 900n, senderName: 'Org', isTrusted: true };
            const post = (
                { messageId, sentAt, chat }: { readonly messageId: number; readonly sentAt: string; readonly chat: number },
                content: { readonly text?: string; readonly question?: string }
            ) =>
                ingestService.groupMessage(communityId, matches, {
                    ...base,
                    chatId: BigInt(chat),
                    isMain: true,
                    messageId,
                    sentAt: new Date(sentAt),
                    ...(isDefined(content.text) ? { text: content.text } : {}),
                    ...(isDefined(content.question) ? { poll: { question: content.question, answers: ['+', '-'] } } : {})
                });
            const squad = 'Составы на сегодня, North:\n🟢Я, Иван\n🔵Олег, Семён';
            const match = yield* post({ messageId: 1, sentAt: '2026-05-09T08:00:00Z', chat: chatId }, { question: 'Завтра, 12.00 North' });
            const friendly = yield* post(
                { messageId: 2, sentAt: '2026-05-06T08:00:00Z', chat: chatId },
                { question: 'Сегодня, 19.00 North, friendly' }
            );
            const matchSquad = yield* post({ messageId: 3, sentAt: '2026-05-10T08:00:00Z', chat: chatId }, { text: squad });
            const weekly = yield* post(
                { messageId: 4, sentAt: '2026-05-13T08:00:00Z', chat: chatId },
                { question: 'Сегодня, 19.00 North' }
            );
            const weeklySquad = yield* post({ messageId: 5, sentAt: '2026-05-13T15:00:00Z', chat: chatId }, { text: squad });
            const elsewhere = yield* post(
                { messageId: 6, sentAt: '2026-05-16T08:00:00Z', chat: -901 },
                { question: 'Завтра, 12.00 North' }
            );
            const games = yield* db.select({ date: session.localDate }).from(session).where(eq(session.communityId, communityId));

            expect([match, friendly, matchSquad].map(({ poll, lineup }) => poll || lineup)).toEqual([false, false, false]);
            expect([weekly.poll, weeklySquad.lineup, elsewhere.poll]).toEqual([true, true, true]);
            expect(games.map(({ date }) => date).toSorted()).toEqual(['2026-05-13', '2026-05-17']);
        })
    );
});
