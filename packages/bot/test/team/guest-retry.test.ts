import { expect, layer } from '@effect/vitest';
import { SessionService } from '@rondo/core';
import { DbService, processedUpdate, session, signup } from '@rondo/db';
import { recordTelegram, refusal, type TelegramRecorderInterface } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { teamsCallback } from '../../src/@generic/util/teams-callback.util.ts';
import { updates } from '../@generic/constant/updates.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { buttonData } from '../@generic/util/button-data.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { draftTeams } from '../@generic/util/draft-teams.util.ts';
import { guestSignups } from '../@generic/util/guest-signups.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

const refusedPaste = Effect.fn('test.refusedPaste')(function* (recorder: TelegramRecorderInterface, adminId: number) {
    const { sessionId, communityId } = yield* teamsGame(`paste-retry-${adminId}`, { groupChatId: -adminId, adminId, players: 8 });
    const admin = conversation(recorder, adminId);
    yield* openEditor(admin);
    const input = admin.type('🔴 Andriy, Bohdan, гость, Vasyl, Hryhoriy\n🔵 Dmytro, Yevhen, Zakhar, Ivan');
    recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden', { error_code: 403 }));
    const failed = yield* Effect.flip(input).pipe(Effect.ensuring(Effect.sync(() => recorder.failures.delete('sendMessage'))));
    const { row } = yield* draftTeams(sessionId);

    return { admin, input, sessionId, communityId, version: row.version, failed };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('guest retries', it => {
    it.effect('applies a pasted lineup with a guest without a host once after a refused reply', () =>
        recordTelegram(function* ({ recorder }) {
            const { admin, input, sessionId, version, failed } = yield* refusedPaste(recorder, 3911);
            expect(failed._tag).toBe('TelegramApiError');
            expect(yield* guestSignups(sessionId)).toHaveLength(1);
            const before = recorder.calls.length;
            yield* input;

            expect(recorder.calls.slice(before).map(call => call.method)).toEqual(['sendMessage']);
            expect(yield* guestSignups(sessionId)).toHaveLength(1);
            expect((yield* draftTeams(sessionId)).row.version).toBe(version);
            expect(teamsCallback.parse(buttonData(admin.screen(), '🔀 Перемішати'))?.sessionId).toBe(sessionId);
        })
    );

    it.effect('keeps a retried paste out of another game opened after a refused reply', () =>
        recordTelegram(function* ({ recorder }) {
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { admin, input, sessionId, communityId, version, failed } = yield* refusedPaste(recorder, 3912);
            expect(failed._tag).toBe('TelegramApiError');
            expect(yield* guestSignups(sessionId)).toHaveLength(1);
            const other = yield* sessionService.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-11-28',
                localTime: '19:00',
                venueId: null,
                capacityMax: 22,
                title: null,
                actorPersonId: null
            });
            yield* admin.press(teamsCallback.build({ sessionId: other, version: 0, page: 0 }, 'e'));
            expect(teamsCallback.parse(buttonData(admin.screen(), '🔀 Перемішати'))?.sessionId).toBe(other);
            yield* input;

            expect(yield* db.select({ id: signup.id }).from(signup).where(eq(signup.sessionId, other))).toEqual([]);
            expect(teamsCallback.parse(buttonData(admin.screen(), '🔀 Перемішати'))?.sessionId).toBe(sessionId);
            expect((yield* draftTeams(sessionId)).row.version).toBe(version);
            expect(yield* guestSignups(sessionId)).toHaveLength(1);
        })
    );

    it.effect('repeats a refused paste question without recording a placement', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* teamsGame('paste-retry-question', { groupChatId: -3914, adminId: 3914, players: 8 });
            const admin = conversation(recorder, 3914);
            yield* openEditor(admin);
            const input = admin.type('🔴 Andriy, Bohdan, гость, Stranger\n🔵 Dmytro, Yevhen, Zakhar, Ivan');
            recorder.failures.set('sendMessage', refusal('sendMessage', 'Forbidden', { error_code: 403 }));
            yield* Effect.flip(input).pipe(Effect.ensuring(Effect.sync(() => recorder.failures.delete('sendMessage'))));
            const [claim] = yield* db.select().from(processedUpdate).where(eq(processedUpdate.updateId, updates.current));
            expect(claim?.typedReply).toMatchObject({ reply: { _tag: 'teams', sessionId, outcome: { _tag: 'question' } } });
            yield* input;

            expect(admin.screen().text).toContain('Не знаю: Stranger');
            expect(yield* guestSignups(sessionId)).toEqual([]);
        })
    );

    it.effect('explains a deleted game once and settles the guest retry', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { sessionId } = yield* teamsGame('guest-retry-deleted', { groupChatId: null, adminId: 3913, players: 0 });
            const admin = conversation(recorder, 3913);
            const input = admin.type('Bohdan +2');
            const updateId = updates.current;
            yield* db.insert(processedUpdate).values({ updateId, guestSessionId: sessionId, at: new Date(0) });
            yield* db.delete(session).where(eq(session.id, sessionId));

            yield* input;
            yield* input;

            expect(admin.screen().text).toBe('⚠️ Цієї гри вже немає.');
            expect(recorder.calls.map(call => call.method)).toEqual(['sendMessage']);
            const [claim] = yield* db.select().from(processedUpdate).where(eq(processedUpdate.updateId, updateId));
            expect(claim?.attempts).toBe(2);
            expect(claim?.doneAt).toBeInstanceOf(Date);
        })
    );
});
