import { layer, expect } from '@effect/vitest';
import { requiredId } from '@rondo/contracts/testing';
import { addDays, instantOf } from '@rondo/core';
import {
    DbService,
    gameOffer,
    importedPoll,
    messageRef,
    MessagePurposeEnum,
    telegramPoll,
    telegramChat,
    pendingAction,
    PendingActionStatusEnum,
    ingestRun,
    sourceRef,
    extraction,
    IngestSourceEnum,
    SourceRefKindEnum
} from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { and, eq, isNull } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';
import * as TestClock from 'effect/testing/TestClock';

import { runMaintenance } from '../../src/update/task/run-maintenance.task.ts';
import { runTeamsTick } from '../../src/update/task/run-teams-tick.task.ts';
import { silentModel } from '../@generic/constant/silent-model.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { BotTestLayer } from '../@generic/layer/bot-test.layer.ts';
import { offerSeason } from '../@generic/util/offer-season.util.ts';

const hour = 3_600_000;
const friday = (week: number) => instantOf(addDays('2026-11-27', week * 7), '19:00', 'Europe/Vienna');
const tick = Effect.fn('test.offerTick')(function* (time: number = testClock.thursdayMorning) {
    yield* TestClock.setTime(time);
    const now = yield* DateTime.nowAsDate;
    yield* runTeamsTick(now);
});

layer(BotTestLayer(silentModel), { timeout: 60_000 })('usual game offers from history', it => {
    it.effect('uses provenance alone, ignores epoch dates and sends once to a repeated destination', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { admin, communityId, polls } = yield* offerSeason(recorder, 8141, { imported: true });
            const [run] = yield* db
                .insert(ingestRun)
                .values({ communityId, source: IngestSourceEnum.TELEGRAM_JSON, fileSha256: 'test', parserVersion: '2' })
                .returning();
            const posts = yield* db.delete(importedPoll).where(eq(importedPoll.communityId, communityId)).returning();
            for (const post of posts) {
                yield* db.insert(messageRef).values(
                    [post.messageId * 2, post.messageId * 2 + 1].map(messageId => ({
                        chatId: -8141n,
                        messageId,
                        entityType: 'session',
                        entityId: requiredId(post.sessionId),
                        purpose: MessagePurposeEnum.POLL
                    }))
                );
                const dates = [
                    DateTime.toDate(DateTime.makeUnsafe(0)),
                    post.postedAt,
                    DateTime.toDate(DateTime.makeUnsafe(post.postedAt.getTime() + hour))
                ];
                const refs = yield* db
                    .insert(sourceRef)
                    .values(
                        dates.map((sentAt, index) => ({
                            runId: requiredId(run?.id),
                            communityId,
                            messageId: post.messageId * 10 + index,
                            sentAt,
                            kind: SourceRefKindEnum.POLL,
                            chatId: -8141
                        }))
                    )
                    .returning();
                yield* db
                    .insert(extraction)
                    .values(
                        refs.map(ref => ({ sourceRefId: ref.id, entityId: requiredId(post.sessionId), entityType: 'scheduling.session' }))
                    );
            }
            yield* tick();
            expect(admin.labels()[0]).toEqual(['✅ Надіслати в «Games»']);
            yield* admin.tap('✅ Надіслати');
            expect(polls()).toHaveLength(1);
            expect(admin.screen().text.startsWith('✅ Гру створено, опитування в «Games».')).toBe(true);
            expect(admin.screen().text).not.toContain('⚠️');
            expect(recorder.calls.filter(call => call.method === 'forwardMessage')).toHaveLength(0);
        })
    );
    it.effect('ignores a test poll to self and shows the full name of a shortened group', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { admin, communityId } = yield* offerSeason(recorder, 8142);
            const title = 'Футбол по п’ятницях на великому полі біля річки';
            yield* db.update(telegramChat).set({ title }).where(eq(telegramChat.communityId, communityId));
            yield* db.insert(pendingAction).values({
                communityId,
                kind: 'create_session',
                requestedByTgUserId: 8142n,
                status: PendingActionStatusEnum.CONFIRMED,
                summary: '',
                payload: { chatId: '8142' },
                expiresAt: DateTime.toDate(DateTime.makeUnsafe(testClock.thursdayMorning))
            });
            yield* tick();
            expect(admin.labels()[0]?.[0]).toContain('…');
            expect(admin.screen().text).toContain(`📤 «${title}»`);
            yield* admin.tap('✏️ Змінити');
            expect(admin.screen().text).toContain(`📤 «${title}»`);
        })
    );
    it.effect('keeps a half-hour schedule through thirty weeks of late runs and taps, then learns earlier manual posts', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { admin, offers, polls, communityId } = yield* offerSeason(recorder, 8143, { fridayLead: 33.5 });
            const confirm = Effect.fn('test.confirm')(function* (index: number) {
                yield* admin.tap('✅ Надіслати');
                expect(polls()).toHaveLength(index + 1);
                // Postgres defaults use wall time, so align the poll timestamp with TestClock
                const sentAt = yield* DateTime.nowAsDate;
                yield* db
                    .update(telegramPoll)
                    .set({ createdAt: sentAt, closedAt: sentAt })
                    .where(and(eq(telegramPoll.chatId, -8143n), isNull(telegramPoll.closedAt)));
                yield* TestClock.setTime(friday(index).getTime() + 15 * hour);
                const now = yield* DateTime.nowAsDate;
                yield* runMaintenance(now);
            });
            for (let index = 0; index < 30; index += 1) {
                const startsAt = friday(index);
                const scheduled = startsAt.getTime() - 33.5 * hour;
                yield* tick(scheduled - 1);
                expect(offers()).toHaveLength(index);
                // The hourly job reaches a half-hour slot on the next hour, plus varying seconds of jitter
                yield* tick(scheduled + hour / 2 + ((index * 17 + 3) % 60) * 1000);
                expect(offers()).toHaveLength(index + 1);
                yield* TestClock.setTime(scheduled + (index === 0 ? 7 : 2) * hour);
                if (index === 0) {
                    yield* admin.tap('✏️ Змінити');
                } else if (index === 1) {
                    yield* admin.type('/newgame');
                }
                yield* confirm(index);
                const [claim] = yield* db
                    .select()
                    .from(gameOffer)
                    .where(and(eq(gameOffer.communityId, communityId), eq(gameOffer.startsAt, startsAt)));
                expect(claim?.sessionId).not.toBeNull();
                expect(claim?.dueAt).toEqual(new Date(scheduled));
            }
            const manualLeads = [34, 34.5, 35, 36, 36.5, 37];
            for (const [offset, lead] of manualLeads.entries()) {
                const index = 30 + offset;
                yield* TestClock.setTime(friday(index).getTime() - lead * hour);
                yield* admin.type('/newgame');
                yield* confirm(index);
            }
            const earlier = friday(30 + manualLeads.length).getTime() - 35.5 * hour;
            yield* tick(earlier - 1);
            expect(offers()).toHaveLength(30);
            yield* tick(earlier);
            expect(offers()).toHaveLength(31);
        })
    );
});
