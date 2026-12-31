import { expect, layer } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { postRowOf } from '@rondo/core/record/deliver-post';
import { rosterOf } from '@rondo/core/signups/signup.service';
import { raceDatabaseUrl } from '@rondo/core/testing/local-postgres.layer';
import { defaultReply, makeRecorder } from '@rondo/telegram/testing/recording-telegram.layer';
import * as Effect from 'effect/Effect';
import * as Random from 'effect/Random';

import { startUpdatesAt } from './support/conversation';
import { listGame } from './support/list-game';
import { raceMenuLayer } from './support/test-layer';

const recorder = makeRecorder((method, payload) =>
    method === 'sendPoll'
        ? { message_id: 1, date: 0, chat: { id: payload.chat_id, type: 'supergroup' }, poll: { id: `list-${String(payload.chat_id)}` } }
        : defaultReply(method, payload)
);
const withoutPostgres = isEmptyString(raceDatabaseUrl);

layer(raceMenuLayer(recorder), { timeout: 120_000, excludeTestServices: true })('player list on Postgres', it => {
    it.effect.skipIf(withoutPostgres)('gives concurrent voters one last seat and shows the other in the same list', () =>
        Effect.gen(function* () {
            const adminId = yield* Random.nextIntBetween(100_000, 900_000);
            yield* startUpdatesAt(adminId * 1000);
            const { vote, group, sessionId, refs, chatId } = yield* listGame(recorder, adminId, 2);
            yield* vote(0, 'First');
            yield* Effect.all([vote(1, 'North', [0], 0), vote(2, 'South', [0], 0)], { concurrency: 2 });
            const rows = yield* rosterOf(sessionId);
            const seated = rows.find(row => row.status === 'in' && row.displayName !== 'First');
            const waiting = rows.find(row => row.status === 'waitlisted');
            const row = yield* postRowOf(sessionId, 'list');
            const edits = recorder.calls.filter(call => call.payload.chat_id === chatId && call.method === 'editMessageText');

            expect(rows.map(entry => entry.status).toSorted()).toEqual(['in', 'in', 'waitlisted']);
            expect(group.posts()).toBe(1);
            expect(group.post().text).toContain(`<p>First, ${seated?.displayName}</p><p>⏳ Черга: ${waiting?.displayName}</p>`);
            expect(row?.shown).toBeTruthy();
            expect(row?.editingAt).toBeNull();
            expect(edits).toHaveLength(2);
            expect(edits.every(call => call.payload.message_id === refs.find(ref => ref.purpose === 'game_card')?.messageId)).toBe(true);
        })
    );
});
