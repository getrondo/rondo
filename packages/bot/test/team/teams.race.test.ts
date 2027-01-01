import { layer, expect } from '@effect/vitest';
import { isEmptyString } from '@rnw-community/shared';
import { TeamDraftService } from '@rondo/core';
import { raceDatabaseUrl } from '@rondo/core/testing';
import { DbService, adminState } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Predicate from 'effect/Predicate';
import * as Random from 'effect/Random';

import { RaceMenuLayer } from '../@generic/layer/race-menu.layer.ts';
import { buttonData } from '../@generic/util/button-data.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { guestSignups } from '../@generic/util/guest-signups.util.ts';
import { openEditor } from '../@generic/util/open-editor.util.ts';
import { pasteWithStranger } from '../@generic/util/paste-with-stranger.util.ts';
import { startUpdatesAt } from '../@generic/util/start-updates-at.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';

const withoutPostgres = isEmptyString(raceDatabaseUrl);

layer(RaceMenuLayer, { timeout: 120_000, excludeTestServices: true })('team taps on a real Postgres', it => {
    it.effect.skipIf(withoutPostgres)('answers a blocked one-tap guest addition once without adding a guest', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const drafts = yield* TeamDraftService;
            const adminId = yield* Random.nextIntBetween(100_000, 900_000);
            yield* startUpdatesAt(adminId * 1000);
            const { sessionId } = yield* teamsGame(`teams-busy-${adminId}`, { groupChatId: -adminId, adminId, players: 8 });
            const admin = conversation(recorder, adminId);
            yield* openEditor(admin);
            yield* admin.tap('Bohdan');
            const locked = yield* Deferred.make<boolean>();
            const release = yield* Deferred.make<boolean>();
            const holder = yield* db
                .transaction(() =>
                    drafts
                        .lockedVersion(sessionId)
                        .pipe(Effect.andThen(Deferred.succeed(locked, true)), Effect.andThen(Deferred.await(release)))
                )
                .pipe(Effect.forkChild);
            yield* Deferred.await(locked);
            const start = recorder.calls.length;
            yield* admin.tap('➕ Bohdan +1').pipe(Effect.ensuring(Deferred.succeed(release, true)));
            yield* Fiber.join(holder);
            expect(
                recorder.calls
                    .slice(start)
                    .filter(call => call.method === 'answerCallbackQuery')
                    .map(call => call.payload.text)
            ).toEqual(['Зараз триває інша зміна. Спробуй за кілька секунд.']);
            expect(yield* guestSignups(sessionId)).toEqual([]);
        })
    );

    it.effect.skipIf(withoutPostgres)('takes one answer when the same pasted question is answered twice at once', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const adminId = yield* Random.nextIntBetween(100_000, 900_000);
            yield* startUpdatesAt(adminId * 1000);
            yield* teamsGame(`teams-race-paste-${performance.now()}`, { groupChatId: -adminId, adminId, players: 23 });
            const admin = conversation(recorder, adminId);
            yield* openEditor(admin);
            yield* admin.type('🔴 Andriy, Bohdan, Vasyl\n🔵 Hryhoriy, Dmytro, Yevhen');
            const skip = buttonData(admin.screen(), '⏭ Пропустити');
            const revision = Number(skip.split(':')[5]);
            yield* Effect.all([admin.press(skip), admin.press(skip), admin.press(skip)], { concurrency: 'unbounded' });
            const [row] = yield* db
                .select({ draft: adminState.draft })
                .from(adminState)
                .where(eq(adminState.tgUserId, BigInt(adminId)));
            const paste = Predicate.hasProperty(row?.draft, 'paste') ? row.draft.paste : null;

            expect(Predicate.hasProperty(paste, 'revision') ? paste.revision : null).toBe(revision + 1);
        })
    );

    it.effect.skipIf(withoutPostgres)('adds the unknown names as guests once when the answer is tapped three times at once', () =>
        recordTelegram(function* ({ recorder }) {
            const adminId = yield* Random.nextIntBetween(100_000, 900_000);
            yield* startUpdatesAt(adminId * 1000);
            const { sessionId } = yield* teamsGame(`teams-race-unknown-${performance.now()}`, {
                groupChatId: -adminId,
                adminId,
                players: 10
            });
            const admin = conversation(recorder, adminId);
            const add = yield* pasteWithStranger(admin);
            yield* Effect.all([admin.press(add), admin.press(add), admin.press(add)], { concurrency: 'unbounded' });
            const guests = yield* guestSignups(sessionId);

            expect(add).not.toBe('m:gone');
            expect(guests).toHaveLength(1);
        })
    );
});
