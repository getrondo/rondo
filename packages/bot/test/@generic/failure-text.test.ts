import { layer, expect, it } from '@effect/vitest';
import { type CommunityIdType, type ActionSchema, LocaleEnum } from '@rondo/contracts';
import { ActionSummaryService, ProposalService } from '@rondo/core';
import { recordingTest, makeRecorder, refusal } from '@rondo/telegram/testing';
import * as Effect from 'effect/Effect';

import { failureText } from '../../src/@generic/util/failure-text.util.ts';
import { handleUpdate } from '../../src/update/handler/handle-update.handler.ts';

import { seasonFixture } from './constant/season-fixture.constant.ts';
import { MenuTestLayer } from './layer/menu-test.layer.ts';
import { adminNumbered } from './util/admin-numbered.util.ts';
import { conversation } from './util/conversation.util.ts';

const adminId = 3401;

let updateId = 880_000;

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const answerTo = Effect.fn('test.answerTo')(function* (communityId: CommunityIdType, action: typeof ActionSchema.Type, shown?: string) {
        const actionSummaryService = yield* ActionSummaryService;
        const proposalService = yield* ProposalService;

        const summary = yield* actionSummaryService.describe(action, LocaleEnum.UK, communityId);
        const actionId = yield* proposalService.propose({ communityId, tgUserId: BigInt(adminId), action, summary: shown ?? summary });
        updateId += 1;
        yield* handleUpdate({
            update_id: updateId,
            callback_query: {
                id: `cb-${updateId}`,
                from: adminNumbered(adminId),
                chat_instance: 'x',
                data: `act:${actionId}:y`,
                message: { message_id: 9, date: 0, chat: { id: adminId, type: 'private', first_name: 'Alex' } }
            }
        });

        const reply = String(recorder.calls.findLast(call => call.method === 'editMessageText')?.payload.text);
        const prefix = `${summary}\n\n`;
        return reply.startsWith(prefix) ? reply.slice(prefix.length) : reply;
    });

    return { recorder, answerTo };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('failures of a proposal of the assistant', suite => {
    suite.effect('are told in the words of the admin, without English and without buttons of the menu', () =>
        record(function* ({ answerTo, recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('failure-words', { groupChatId: -34_001, adminId });
            const game = { localDate: '2026-12-24', localTime: '19:00', venueId: null, capacityMax: null, title: null };
            const stranger = yield* answerTo(communityId, { _tag: 'create_session', ...game, announce: true, chatId: '-999' });
            const reworded = yield* answerTo(communityId, { _tag: 'create_session', ...game, announce: true }, 'Гра\n\nІнше');
            recorder.failures.set('sendPoll', refusal('sendPoll', 'Bad Request: not enough rights'));
            const refused = yield* answerTo(communityId, { _tag: 'create_session', ...game, announce: true });
            recorder.failures.set(
                'sendPoll',
                refusal('sendPoll', 'Too Many Requests: retry after 60', { error_code: 429, parameters: { retry_after: 60 } })
            );
            const limited = yield* answerTo(communityId, { _tag: 'create_session', ...game, announce: true });
            recorder.failures.set('sendPoll', new Error('socket hang up'));
            const unknown = yield* answerTo(communityId, { _tag: 'create_session', ...game, announce: true });
            recorder.failures.delete('sendPoll');

            expect(stranger).toBe('⚠️ Цей чат не підключено до спільноти, нічого не надіслано.');
            expect(reworded).toBe('⚠️ Дані змінилися, нічого не надіслано. Спробуй ще раз.');
            expect(refused).toBe('⚠️ Telegram не прийняв повідомлення.');
            expect(limited).toBe(refused);
            expect(unknown).toBe('⚠️ Не знаю, чи все виконано. Перевір гру й чат, перш ніж пробувати ще раз.');
        })
    );

    suite.effect('do not speak of a poll when a notice of a change got no answer', () =>
        record(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('failure-notice', { groupChatId: -34_101, adminId: 3411 });
            const admin = conversation(recorder, adminNumbered(3411));
            yield* admin.type('/newgame');
            yield* admin.tap('Макс. 22');
            yield* admin.type('14');
            yield* admin.tap('✅ Надіслати');
            yield* admin.type('/games');
            yield* admin.tap('Пт 27.11 19:00');
            yield* admin.tap('🕖 Час');
            yield* admin.tap('19:30');
            recorder.failures.set('sendMessage', new Error('socket hang up'));
            yield* admin.tap('✅ Змінити й написати в «Games»');
            recorder.failures.delete('sendMessage');

            expect(admin.screen().text).toContain('⚠️ Не знаю, чи все виконано. Перевір гру й чат');
        })
    );
});

it('fills the numbers of a failure and picks the words for where it happened', () => {
    const group = { where: '“Games”', isPrivate: false };

    expect(failureText(LocaleEnum.EN, { code: 'poll_too_long', count: 310, limit: 300 }).text).toBe(
        '⚠️ Poll too long (310/300 characters). Shorten the note.'
    );
    expect(failureText(LocaleEnum.EN, { code: 'forward_uncertain' }, group).uncertain).toBe(true);
    expect(failureText(LocaleEnum.EN, { code: 'result_uncertain' }, group).text).toContain('Check “Games” for the poll');
    expect(failureText(LocaleEnum.EN, { code: 'result_uncertain' }, { ...group, isPrivate: true }).text).toContain(
        'Check above for the poll'
    );
    expect(failureText(LocaleEnum.EN, { code: 'records_conflict' }).uncertain).toBe(false);
});
