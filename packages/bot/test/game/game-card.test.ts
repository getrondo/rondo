import { layer, expect } from '@effect/vitest';
import {
    LocaleEnum,
    SessionStatusEnum,
    type SessionIdType,
    type CommunityIdType,
    MembershipStatusEnum,
    SignupRoleEnum,
    SignupStatusEnum
} from '@rondo/contracts';
import { testId, requiredId } from '@rondo/contracts/testing';
import { toShortId, VenueService, TeamPreferenceService, TelegramAccountService } from '@rondo/core';
import { DbService, session, signup } from '@rondo/db';
import { recordingTest, makeRecorder } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { PrivateChatService } from '../../src/@generic/service/private-chat.service.ts';
import { handleGameTap } from '../../src/game/handler/handle-game-tap.handler.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { gameGroup } from '../@generic/util/game-group.util.ts';

const signUp = Effect.fn('test.signUp')(function* (communityId: CommunityIdType, sessionId: SessionIdType, count: number) {
    const teamPreferenceService = yield* TeamPreferenceService;
    const telegramAccountService = yield* TelegramAccountService;
    const db = yield* DbService;

    for (let index = 0; index < count; index += 1) {
        const personId = yield* telegramAccountService.syncMember(
            communityId,
            { id: BigInt(9000 + index), firstName: `Player ${index}` },
            MembershipStatusEnum.ACTIVE
        );
        yield* db.insert(signup).values({ sessionId, personId, role: SignupRoleEnum.FIELD, status: SignupStatusEnum.IN });
        yield* teamPreferenceService.setSeedRating({ personId, communityId, level: 3 + index, actorPersonId: null });
    }
});

const record = recordingTest(() => {
    const recorder = makeRecorder();
    const groupPosts = (chatId: number) => recorder.calls.filter(call => call.method.startsWith('send') && call.payload.chat_id === chatId);

    return { recorder, groupPosts };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('game card', it => {
    it.effect('opens the only game from either entry, returns to all games and lists a game played today', () =>
        record(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* seasonFixture.seedSeason('one-game', { groupChatId: -2003, adminId: 203 });
            const admin = conversation(recorder, 203);
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            yield* admin.type('/games');
            expect(admin.labels().flat()).toContain('🕖 Час');
            yield* admin.tap('⬅️ Усі ігри');
            const list = admin.labels();
            expect(list.flat()).toContain('Пт 27.11 19:00 · North Arena');
            yield* admin.tap('🗂 Минулі');
            expect(admin.labels().flat()).not.toContain('Пт 27.11 19:00 · North Arena');
            yield* admin.tap('⬅️ Назад');
            expect(admin.labels()).toEqual(list);
            yield* admin.tap('🏠 Меню');
            expect(admin.labels().flat()).not.toContain('⚽ Пт 27.11 19:00 · North Arena');
            yield* admin.tap('📅 Ігри');
            expect(admin.labels().flat()).toContain('🕖 Час');
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            yield* admin.type('/games');
            expect(
                admin
                    .labels()
                    .flat()
                    .filter(text => text.includes(' · '))
            ).toHaveLength(2);
            yield* testClock.setNow(testClock.kickOff);
            yield* db
                .update(session)
                .set({ status: SessionStatusEnum.PLAYED, venueId: null })
                .where(eq(session.id, requiredId(game?.id)));
            yield* admin.type('/games');
            yield* admin.tap('⬅️ Усі ігри');
            expect(
                admin
                    .labels()
                    .flat()
                    .some(label => label.includes('Пт 27.11 19:00'))
            ).toBe(false);
            yield* admin.tap('🗂 Минулі');
            yield* admin.tap('Пт 27.11 19:00');
            expect(admin.screen().text).toContain('Зіграно');
        })
    );

    it.effect('distinguishes an absent venue from a failed menu lookup', () =>
        record(function* () {
            const { menuUserOf } = yield* PrivateChatService;
            const venueService = yield* VenueService;

            yield* seasonFixture.seedSeason('venue-offline', { groupChatId: null, adminId: 4197 });
            const user = yield* menuUserOf(adminNumbered(4197), LocaleEnum.UK).pipe(Effect.flatMap(found => Effect.fromOption(found)));
            const [game] = yield* seasonFixture.gamesOn(user.communityId, '2026-11-24');
            const tap = handleGameTap(
                user,
                {
                    family: 'c',
                    op: 'vs',
                    id: toShortId(requiredId(game?.id)),
                    args: [toShortId('00000000-0000-7000-8000-000000000000')]
                },
                1
            );
            const missing = yield* tap;
            const failure = yield* tap.pipe(
                Effect.provideService(VenueService, {
                    ...venueService,
                    require: communityId => venueService.require(communityId, testId.venue('bad-id'))
                }),
                Effect.flip
            );
            expect(missing).toEqual(Option.some('Цього місця вже немає.'));
            expect(failure._tag).toBe('EffectDrizzleQueryError');
        })
    );

    it.effect('changes time with a notice, place quietly and the size, each after one confirmation', () =>
        record(function* ({ recorder, groupPosts }) {
            const { communityId, park } = yield* seasonFixture.seedSeason('card-change', { groupChatId: -2001, adminId: 201 });
            const admin = conversation(recorder, adminNumbered(201));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            const start = admin.taps();
            yield* admin.type('/games');
            const card = admin.screen();
            const before = groupPosts(-2001).length;
            yield* admin.tap('🕖 Час');
            yield* admin.type('20:15');
            const confirmTime = admin.screen();
            yield* admin.tap('✅ Змінити й написати в «Games»');
            expect(admin.taps() - start).toBe(5);
            const list = gameGroup(recorder, -2001);
            expect(list.post().text).toContain('20:15');
            yield* testClock.advanceNow(3000);
            const place = admin.taps();
            yield* admin.tap('📍 Місце');
            yield* admin.tap('Park Field');
            yield* admin.tap('Змінити без повідомлення');
            expect(admin.taps() - place).toBe(3);
            expect(list.post().text).toContain('Park Field');
            yield* testClock.advanceNow(3000);
            const size = admin.taps();
            yield* admin.tap('👥 Ліміт');
            yield* admin.type('20');
            yield* admin.tap('Змінити без повідомлення');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            expect(admin.taps() - size).toBe(3);
            const posts = groupPosts(-2001).slice(before);

            expect(card.buttons.map(row => row.map(button => button.text))).toEqual([
                ['🕖 Час', '📅 День'],
                ['📍 Місце', '👥 Ліміт'],
                ['✓ 1 поле', '2 поля'],
                ['⚙️ 90 хв · матч 7′ · до 2 голів'],
                ['🗑 Видалити гру'],
                ['✖️ Скасувати гру'],
                ['⬅️ Усі ігри', '🏠 Меню']
            ]);
            expect(confirmTime.text.startsWith('Якщо повідомити, так буде в «Games»:')).toBe(true);
            expect(confirmTime.text).toContain('В опитуванні лишаться старі дані.');
            expect(confirmTime.text).toContain('🕐 Час: 19:00 → 20:15');
            expect(posts).toHaveLength(1);
            expect(String(posts[0]?.payload.text)).toContain('<b>Пт 27.11 · North Arena</b>');
            expect(game).toMatchObject({ venueId: park, capacityMax: 20 });
            expect(admin.screen().text).toContain('Пт 27.11 20:15 · Park Field');
            expect(admin.tidy()).toEqual({ unanswered: [], oversized: [] });
        })
    );

    it.effect('posts the poll of a game without one, cancels with a notice and publishes teams without levels', () =>
        record(function* ({ recorder, groupPosts }) {
            const { communityId } = yield* seasonFixture.seedSeason('card-actions', { groupChatId: -2002, adminId: 202 });
            const admin = conversation(recorder, adminNumbered(202, 'en-GB'));
            yield* admin.type('/newgame');
            yield* admin.tap('🛠 Start fresh');
            yield* admin.tap('Fri 27 Nov');
            yield* admin.tap('North Arena');
            yield* admin.tap('19:00');
            yield* admin.tap('Max. 22');
            yield* admin.tap('💾 Save without poll');
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');
            yield* signUp(communityId, requiredId(game?.id), 4);
            yield* admin.type('/games');
            yield* admin.tap('📣 Send to “Games”');
            const pollConfirm = admin.screen().text;
            yield* admin.tap('✅ Send to “Games”');
            yield* admin.tap('👕 Teams');
            const teams = admin.screen().text;
            yield* admin.tap('✅ Send to “Games”');
            const lineup = groupPosts(-2002).at(-1);
            yield* admin.tap('⬅️ Game');
            const cancel = admin.taps();
            yield* admin.type('/games');
            yield* admin.tap('✖️ Cancel game');
            yield* admin.tap('Weather');
            yield* admin.tap('✅ Cancel and send to “Games”');
            expect(admin.taps() - cancel).toBe(5);
            const cancelled = groupPosts(-2002).at(-1);
            const [after] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

            expect(pollConfirm).toContain('Here’s what “Games” will see:');
            expect(pollConfirm).toContain('▫️ ✅ Граю');
            expect(groupPosts(-2002).some(call => call.method === 'sendPoll')).toBe(true);
            expect(teams).toContain(String(lineup?.payload.text).split('\n')[2]);
            expect(String(lineup?.payload.text)).not.toContain('Σ');
            expect(String(cancelled?.payload.text)).toContain('Скасовано');
            expect(after?.status).toBe('cancelled');
            expect(gameGroup(recorder, -2002).post().text).toBe('<p><b>❌ Гру скасовано</b></p><p>Пт 27.11 19:00–20:30 · North Arena</p>');
        })
    );
});
