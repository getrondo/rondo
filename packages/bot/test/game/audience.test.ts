import { layer, expect } from '@effect/vitest';
import { type CommunityIdType, VenueKindEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { GameHistoryService } from '@rondo/core';
import { messageRef, DbService, ingestRun, sourceRef, extraction, signup, IngestSourceEnum, SourceRefKindEnum } from '@rondo/db';
import { recordingTest, makeRecorder, refusal } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';

const voter = (id: number) => ({ id, is_bot: false as const, first_name: `Voter ${id}` });

const importPosts = Effect.fn('test.importPosts')(function* (
    communityId: CommunityIdType,
    posted: readonly (typeof messageRef.$inferSelect)[]
) {
    const db = yield* DbService;
    const [run] = yield* db
        .insert(ingestRun)
        .values({ communityId, source: IngestSourceEnum.TELEGRAM_JSON, fileSha256: 'sha', parserVersion: '2' })
        .returning();

    for (const { chatId, messageId, entityId } of posted) {
        const [ref] = yield* db
            .insert(sourceRef)
            .values({
                runId: requiredId(run?.id),
                communityId,
                chatId: Number(chatId),
                messageId,
                sentAt: DateTime.toDate(DateTime.makeUnsafe(0)),
                kind: SourceRefKindEnum.POLL
            })
            .returning();
        yield* db.insert(extraction).values({ sourceRefId: requiredId(ref?.id), entityType: 'scheduling.session', entityId });
    }
});

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const callsTo = (chatId: number, method: string) =>
        recorder.calls.filter(call => call.method === method && call.payload.chat_id === chatId);
    const pollIdIn = (chatId: number) => recorded.lastPollId(recorder, chatId);

    return { recorder, callsTo, pollIdIn };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('one poll, several groups', it => {
    it.effect('posts the usual Wednesday to the second group in two taps', () =>
        record(function* ({ recorder, callsTo }) {
            const { communityId, park } = yield* seasonFixture.seedSeason('aud-wednesday', { groupChatId: -4001, adminId: 701 });
            yield* seasonFixture.seedSecondGroup(communityId, { main: -4001, second: -4002, venueId: park });
            yield* testClock.setNow(Date.parse('2026-12-01T09:00:00Z'));
            const admin = conversation(recorder, adminNumbered(701));
            yield* admin.type('/newgame');
            const main = admin.screen();
            yield* admin.tap('✅ Надіслати');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-12-02');

            expect(main.buttons[0]?.map(button => button.text)).toEqual(['✅ Надіслати в «Second»']);
            expect(callsTo(-4002, 'sendPoll')).toHaveLength(1);
            expect(callsTo(-4001, 'sendPoll')).toHaveLength(0);
            expect(game).toMatchObject({ venueId: park, capacityMax: 18 });
        })
    );

    it.effect('posts the Friday to both groups as one poll and one forward, and counts a vote from the copy once', () =>
        record(function* ({ recorder, pollIdIn, callsTo }) {
            const db = yield* DbService;
            const { communityId, park } = yield* seasonFixture.seedSeason('aud-both', { groupChatId: -4011, adminId: 702 });
            yield* seasonFixture.seedSecondGroup(communityId, { main: -4011, second: -4012, venueId: park });
            const admin = conversation(recorder, adminNumbered(702));
            yield* admin.type('/newgame');
            const main = admin.screen();
            yield* admin.tap('✅ Надіслати');
            const pollId = pollIdIn(-4011);
            const answer = { poll_id: pollId, user: voter(9201), option_ids: [0], option_persistent_ids: [] };
            yield* deliver({ poll_answer: answer });
            yield* deliver({ poll_answer: answer });
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            const signups = yield* db
                .select()
                .from(signup)
                .where(eq(signup.sessionId, requiredId(game?.id)));

            expect(main.text).toContain('📤 «Games» і «Second»');
            expect(main.buttons[0]?.map(button => button.text)).toEqual(['✅ Надіслати в обидві групи']);
            expect(callsTo(-4011, 'sendPoll')).toHaveLength(1);
            expect(callsTo(-4011, 'sendRichMessage')).toHaveLength(1);
            expect(callsTo(-4012, 'sendRichMessage')).toHaveLength(0);
            expect(callsTo(-4012, 'forwardMessage')[0]?.payload).toMatchObject({ from_chat_id: -4011 });
            expect(callsTo(-4012, 'sendPoll')).toHaveLength(0);
            expect(signups).toHaveLength(1);
        })
    );

    it.effect('opens a full game to the second group later, reports a refused forward and mentions the promoted player in both', () =>
        record(function* ({ recorder, pollIdIn, callsTo }) {
            const { communityId, park } = yield* seasonFixture.seedSeason('aud-later', { groupChatId: -4021, adminId: 703 });
            yield* seasonFixture.seedSecondGroup(communityId, { main: -4021, second: -4022, venueId: park });
            const admin = conversation(recorder, adminNumbered(703));
            yield* admin.type('/newgame');
            yield* admin.tap('📤 Куди');
            const choices = admin.labels().flat();
            yield* admin.tap('«Games»');
            yield* admin.tap('Макс. 22');
            yield* admin.type('2');
            yield* admin.tap('✅ Надіслати');
            const pollId = pollIdIn(-4021);
            const vote = (id: number, optionIds: number[]) =>
                deliver({ poll_answer: { poll_id: pollId, user: voter(id), option_ids: optionIds, option_persistent_ids: [] } });
            yield* vote(9301, [0]);
            yield* vote(9302, [0]);
            yield* vote(9303, [0]);
            yield* admin.type('/games');
            yield* admin.tap('Пт 27.11 19:00');
            const card = admin.screen();
            yield* admin.tap('📣 Надіслати ще в «Second»');
            const confirmation = admin.screen().text;
            recorder.failures.set('forwardMessage', refusal('forwardMessage', 'Bad Request: not enough rights'));
            yield* admin.tap('✅ Надіслати в «Second»');
            recorder.failures.delete('forwardMessage');
            const refused = admin.screen();
            yield* admin.tap('📣 Надіслати ще в «Second»');
            yield* admin.tap('✅ Надіслати в «Second»');
            const opened = admin.screen();
            yield* vote(9301, []);
            const mentions = [-4021, -4022].map(chatId => callsTo(chatId, 'sendMessage').at(-1)?.payload.text);

            expect(card.text).toContain('Записались 2 з 2 · вільно 0');
            expect(choices).toEqual(['👤 Тільки мені', '«Games»', '«Second»', '✓ «Games» і «Second»', '⬅️ Назад']);
            expect(confirmation).toContain('Так буде в «Second»:');
            expect(refused.text).toContain('Telegram не прийняв');
            expect(refused.buttons.flat().map(button => button.text)).toContain('📣 Надіслати ще в «Second»');
            expect(opened.buttons.flat().map(button => button.text)).not.toContain('📣 Надіслати ще в «Second»');
            expect(opened.text.split('\n')[0]).toBe('✅ Опитування тепер і в «Second».');
            expect(callsTo(-4022, 'sendPoll')).toHaveLength(0);
            expect(mentions).toHaveLength(2);
            expect(mentions.every(text => String(text).includes('Voter 9303'))).toBe(true);
        })
    );

    it.effect('posts the usual Wednesday to the second group when its games came from an import', () =>
        record(function* ({ recorder, callsTo }) {
            const db = yield* DbService;
            const { communityId, park } = yield* seasonFixture.seedSeason('aud-imported', { groupChatId: -4091, adminId: 709 });
            yield* seasonFixture.seedSecondGroup(communityId, { main: -4091, second: -4092, venueId: park });
            yield* importPosts(communityId, yield* db.delete(messageRef).where(eq(messageRef.chatId, -4092n)).returning());
            yield* testClock.setNow(Date.parse('2026-12-01T09:00:00Z'));
            const admin = conversation(recorder, adminNumbered(709));
            yield* admin.type('/newgame');
            const main = admin.screen();
            yield* admin.tap('✅ Надіслати');

            expect(main.buttons[0]?.map(button => button.text)).toEqual(['✅ Надіслати в «Second»']);
            expect(callsTo(-4092, 'sendPoll')).toHaveLength(1);
            expect(callsTo(-4091, 'sendPoll')).toHaveLength(0);
        })
    );

    it.effect('posts once to a group whose games the bot and an import both know', () =>
        record(function* () {
            const gameHistoryService = yield* GameHistoryService;

            const db = yield* DbService;
            const { communityId, park } = yield* seasonFixture.seedSeason('aud-known-twice', { groupChatId: -4101, adminId: 710 });
            yield* seasonFixture.seedSecondGroup(communityId, { main: -4101, second: -4102, venueId: park });
            yield* importPosts(communityId, yield* db.select().from(messageRef).where(eq(messageRef.chatId, -4102n)));
            const history = yield* gameHistoryService.football(communityId, '2026-01-01', [VenueKindEnum.TRAINING]);

            const inSecond = history.map(({ chatIds }) => chatIds ?? []).filter(ids => ids.includes('-4102'));

            expect(inSecond.length).toBeGreaterThan(0);
            expect(inSecond.map(ids => new Set(ids).size)).toEqual(inSecond.map(ids => ids.length));
        })
    );
});
