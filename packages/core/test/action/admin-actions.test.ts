import { expect, layer } from '@effect/vitest';
import { CancelReasonEnum, LocaleEnum, MembershipStatusEnum, SignupRoleEnum, SignupStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, rating, signup, RatingModelEnum } from '@rondo/db';
import { makeRecorder, recordingTest } from '@rondo/telegram/testing';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { AccessService } from '../../src/community/service/access.service.ts';
import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { NoticeService } from '../../src/schedule/service/notice.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { CoreTestLayer, seedCommunity, seedConfig, teamsActionAsOwner } from '../../src/testing.ts';
import { VenueService } from '../../src/venue/service/venue.service.ts';
import { confirmAsOwner } from '../@generic/util/confirm-as-owner.util.ts';

const group = { chatId: -555n, topicId: null };

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const postsSince = (count: number) =>
        recorder.calls.slice(count).filter(call => call.method === 'sendMessage' && call.payload.chat_id === -555);

    return { recorder, postsSince };
});

layer(CoreTestLayer, { timeout: 60_000 })('confirmed admin actions, one by one', it => {
    it.effect('grants admin rights and sets a confidential level', () =>
        record(function* () {
            const accessService = yield* AccessService;
            const telegramAccountService = yield* TelegramAccountService;
            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('gaps-admin'));
            const personId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 6001n, firstName: 'Helper' },
                MembershipStatusEnum.ACTIVE
            );
            const granted = yield* confirmAsOwner(communityId, { _tag: 'grant_admin', personId }, -555n);
            const levelled = yield* confirmAsOwner(communityId, { _tag: 'set_rating', personId, level: 8 }, -555n);
            const [level] = yield* db
                .select()
                .from(rating)
                .where(and(eq(rating.personId, personId), eq(rating.model, RatingModelEnum.ORGANIZER_SEED)));

            expect([granted._tag, levelled._tag]).toEqual(['done', 'done']);
            expect(yield* accessService.isAdminOf(6001n, communityId)).toBe(true);
            expect(level?.mu).toBe(8);
        })
    );

    it.effect('posts a change or a cancellation in the group only when asked', () =>
        record(function* ({ recorder, postsSince }) {
            const venueService = yield* VenueService;
            const sessionService = yield* SessionService;

            const { communityId, venueIdByName } = yield* seedCommunity(seedConfig('gaps-notice'));
            const venueId = venueIdByName.get('Park Field') ?? null;
            yield* venueService.update({
                communityId,
                venueId: requiredId(venueId),
                patch: { address: 'Main Street 1', lat: 48.2, lng: 16.4 },
                actorPersonId: null
            });
            const game = {
                communityId,
                timezone: 'Europe/Vienna',
                localTime: '19:00',
                venueId,
                capacityMax: 14,
                title: null,
                actorPersonId: null
            };
            const first = yield* sessionService.create({ ...game, localDate: '2026-12-04' });
            const second = yield* sessionService.create({ ...game, localDate: '2026-12-05' });
            const start = recorder.calls.length;
            yield* confirmAsOwner(communityId, { _tag: 'update_session', sessionId: first, localTime: '20:00', notify: false }, -555n);
            const quiet = postsSince(start).length;
            yield* confirmAsOwner(communityId, { _tag: 'update_session', sessionId: first, localTime: '20:30', notify: true }, -555n);
            const changed = postsSince(start).at(-1);
            yield* confirmAsOwner(
                communityId,
                { _tag: 'cancel_session', sessionId: second, reason: CancelReasonEnum.VENUE, notify: false },
                -555n
            );
            const quietCancel = postsSince(start).length;
            yield* confirmAsOwner(
                communityId,
                { _tag: 'cancel_session', sessionId: first, reason: CancelReasonEnum.WEATHER, notify: true },
                -555n
            );
            const cancelled = postsSince(start).at(-1);

            expect(quiet).toBe(0);
            expect(String(changed?.payload.text)).toContain('🕐 Час: 20:00 → 20:30');
            expect(String(changed?.payload.text)).toContain(
                '<a href="https://www.google.com/maps/search/?api=1&amp;query=48.2,16.4"><b>Main Street 1</b></a>'
            );
            expect(quietCancel).toBe(1);
            expect(String(cancelled?.payload.text)).toContain('❌ Скасовано: Пт 04.12 20:30 · Park Field');
            expect(String(cancelled?.payload.text)).toContain('погода');
        })
    );

    it.effect('mentions a waiting player with the updated time and venue when a second pitch is added', () =>
        record(function* ({ postsSince }) {
            const db = yield* DbService;
            const sessions = yield* SessionService;
            const accounts = yield* TelegramAccountService;
            const { communityId, venueIdByName } = yield* seedCommunity(seedConfig('promote-moved'));
            const sessionId = yield* sessions.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-12-04',
                localTime: '19:00',
                venueId: requiredId(venueIdByName.get('North Arena')),
                capacityMax: 1,
                fieldsPlanned: 1,
                title: null,
                actorPersonId: null
            });
            for (const [id, status] of [
                [8001n, SignupStatusEnum.IN],
                [8002n, SignupStatusEnum.WAITLISTED]
            ] as const) {
                const personId = yield* accounts.syncMember(communityId, { id, firstName: 'Player' }, MembershipStatusEnum.ACTIVE);
                yield* db.insert(signup).values({ sessionId, personId, role: SignupRoleEnum.FIELD, status });
            }
            const confirmed = yield* confirmAsOwner(
                communityId,
                {
                    _tag: 'update_session',
                    sessionId,
                    localTime: '20:30',
                    venueId: requiredId(venueIdByName.get('Park Field')),
                    fieldsPlanned: 2,
                    capacityMax: 30,
                    notify: false
                },
                -555n
            );
            expect(confirmed._tag).toBe('done');
            expect(confirmed._tag === 'done' ? confirmed.summary : '').toContain('Player зайде у склад. Напишу про це в «');
            const posts = postsSince(0);
            expect(posts).toHaveLength(1);
            expect(posts[0]?.payload.text).toContain('tg://user?id=8002');
            expect(posts[0]?.payload.text).toContain('Пт 04.12 20:30 · Park Field');
        })
    );

    it.effect('publishes line-ups with names, colours and the place, never levels, and mentions a promoted player', () =>
        record(function* ({ recorder, postsSince }) {
            const noticeService = yield* NoticeService;
            const telegramAccountService = yield* TelegramAccountService;
            const sessionService = yield* SessionService;
            const db = yield* DbService;
            const { communityId, venueIdByName } = yield* seedCommunity(seedConfig('gaps-teams'));
            const sessionId = yield* sessionService.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-12-06',
                localTime: '10:00',
                venueId: venueIdByName.get('North Arena') ?? null,
                capacityMax: 10,
                title: null,
                actorPersonId: null
            });
            const players = yield* Effect.all(
                Array.from([1, 2, 3, 4], index =>
                    telegramAccountService.syncMember(
                        communityId,
                        { id: BigInt(7000 + index), firstName: `Name${index}` },
                        MembershipStatusEnum.ACTIVE
                    )
                ),
                { concurrency: 1 }
            );
            yield* db
                .insert(signup)
                .values(players.map(personId => ({ sessionId, personId, role: SignupRoleEnum.FIELD, status: SignupStatusEnum.IN })));
            const start = recorder.calls.length;
            const teams = [1, 2].map(ordinal => ({
                ordinal,
                strength: 9.5,
                players: players.slice((ordinal - 1) * 2, ordinal * 2).map((personId, index) => ({
                    personId,
                    displayName: `Name${(ordinal - 1) * 2 + index + 1}`,
                    strength: 4.75,
                    isGk: false
                }))
            }));
            yield* confirmAsOwner(communityId, yield* teamsActionAsOwner({ communityId, sessionId }, teams, -555n), -555n);
            const lineup = String(postsSince(start).at(-1)?.payload.text);
            const target = Option.getOrThrow(yield* sessionService.get(sessionId));
            yield* noticeService.notifyPromoted({
                target,
                promoted: [{ personId: requiredId(players[0]), displayName: 'Name1', tgUserId: 7001n }],
                groups: [group],
                locale: LocaleEnum.UK
            });
            const promoted = String(postsSince(start).at(-1)?.payload.text);

            expect(lineup).toBe(
                [
                    '<b>Склади: Нд 06.12 10:00 · North Arena</b>',
                    '',
                    '🔴 <b>Червоні · 2</b>',
                    '<a href="tg://user?id=7001">Name1</a>',
                    '<a href="tg://user?id=7002">Name2</a>',
                    '',
                    '🔵 <b>Сині · 2</b>',
                    '<a href="tg://user?id=7003">Name3</a>',
                    '<a href="tg://user?id=7004">Name4</a>'
                ].join('\n')
            );
            expect(lineup).not.toMatch(/4\.75|9\.5|Σ/u);
            expect(promoted).toBe(
                '🎉 <a href="tg://user?id=7001">Name1</a>, звільнилося місце — ти в складі! Нд 06.12 10:00 · North Arena'
            );
        })
    );
});
