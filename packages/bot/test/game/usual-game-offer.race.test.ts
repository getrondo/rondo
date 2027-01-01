import { layer, expect } from '@effect/vitest';
import { isEmptyString, isDefined } from '@rnw-community/shared';
import { raceDatabaseUrl } from '@rondo/core/testing';
import { TelegramService } from '@rondo/telegram';
import { recordTelegram, refusal } from '@rondo/telegram/testing';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as Option from 'effect/Option';
import * as Random from 'effect/Random';

import { DialogService } from '../../src/dialog/service/dialog.service.ts';
import { runTeamsTick } from '../../src/update/task/run-teams-tick.task.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { RaceMenuLayer } from '../@generic/layer/race-menu.layer.ts';
import { offerSeason } from '../@generic/util/offer-season.util.ts';
import { startUpdatesAt } from '../@generic/util/start-updates-at.util.ts';

const withoutPostgres = isEmptyString(raceDatabaseUrl);

layer(RaceMenuLayer, { timeout: 120_000, excludeTestServices: true })('usual game offers on Postgres', it => {
    it.effect.skipIf(withoutPostgres)('claims one private offer across simultaneous scheduler runs', () =>
        recordTelegram(function* ({ recorder }) {
            const adminId = yield* Random.nextIntBetween(100_000, 900_000);
            yield* startUpdatesAt(adminId * 1000);
            const { offers } = yield* offerSeason(recorder, adminId);
            const tick = runTeamsTick(new Date(testClock.thursdayMorning));
            yield* Effect.all([tick, tick], { concurrency: 2 });
            expect(offers()).toHaveLength(1);
        })
    );

    it.effect.skipIf(withoutPostgres)('restores a refused offer when a manual draft opens during the poll request', () =>
        recordTelegram(function* ({ recorder }) {
            const telegram = yield* TelegramService;
            const adminId = yield* Random.nextIntBetween(2_000_000, 2_900_000);
            yield* startUpdatesAt(adminId * 1000);
            const { admin, polls } = yield* offerSeason(recorder, adminId);
            yield* runTeamsTick(new Date(testClock.thursdayMorning));
            const started = yield* Deferred.make<boolean>();
            const resume = yield* Deferred.make<boolean>();
            recorder.failures.set('sendPoll', refusal('sendPoll', 'Bad Request: cannot send'));
            const sending = yield* admin.tap('✅ Надіслати').pipe(
                Effect.provideService(TelegramService, {
                    ...telegram,
                    call: (method, request, options) =>
                        Effect.gen(function* () {
                            if (method === 'sendPoll') {
                                yield* Deferred.succeed(started, true);
                                yield* Deferred.await(resume);
                            }
                            return yield* telegram.call(method, request, options);
                        })
                }),
                Effect.forkChild
            );
            yield* Deferred.await(started);
            yield* admin.type('/newgame');
            const manual = admin.screen();
            yield* Deferred.succeed(resume, true);
            yield* Fiber.join(sending);
            const restored = admin.screen();
            expect(admin.labels().flat()).toContain('Більше не пропонувати');
            // The Friday poll is still sending, so the manual draft starts with the next free slot
            expect(manual.text).toContain('Понеділок, 30 листопада');
            expect(manual.text).toContain('18 місць');
            yield* admin.tapOn(manual, '+1');
            expect(admin.screen().text).toContain('19 місць');
            recorder.failures.delete('sendPoll');
            yield* admin.tapOn(restored, '✅ Надіслати');
            expect(polls()).toHaveLength(2);
        })
    );

    it.effect.skipIf(withoutPostgres)('keeps the offer when a manual draft commits between reading and saving its first edit', () =>
        recordTelegram(function* ({ recorder }) {
            const dialogs = yield* DialogService;
            const adminId = yield* Random.nextIntBetween(1_000_000, 1_900_000);
            yield* startUpdatesAt(adminId * 1000);
            const { admin, communityId, polls } = yield* offerSeason(recorder, adminId);
            const now = new Date(testClock.thursdayMorning);
            const offerAt = new Date('2026-11-27T18:00:00Z');
            yield* runTeamsTick(now);
            const offered = admin.screen();
            const user = { communityId, tgUserId: BigInt(adminId), now };
            const input = yield* dialogs.takeOffer(user, offerAt, 'edit');
            if (!isDefined(input?.expected)) {
                yield* Effect.die(new Error('expected an editable offer'));
                return;
            }
            yield* admin.type('/newgame');
            const manual = admin.screen();
            const saved = yield* dialogs.write(
                { ...user, offerAt, messageId: offered.id, awaiting: null, draft: { ...input.draft, places: 23 } },
                input.expected
            );
            expect(Option.isNone(saved)).toBe(true);
            yield* admin.tapOn(manual, '+1');
            expect(admin.screen().id).toBe(manual.id);
            expect(admin.screen().text).toContain('23 місця');
            yield* admin.tapOn(offered, '✅ Надіслати');
            expect(polls()).toHaveLength(1);
        })
    );
});
