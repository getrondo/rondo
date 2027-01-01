import { layer, expect } from '@effect/vitest';
import { requiredId } from '@rondo/contracts/testing';
import { SessionService } from '@rondo/core';
import { DbService, gamePost, lineupEntry, EntryResolutionEnum } from '@rondo/db';
import { recordingTest, makeRecorder, refusal } from '@rondo/telegram/testing';
import * as Effect from 'effect/Effect';

import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { deliver } from '../@generic/util/deliver.util.ts';
import { walkManual } from '../@generic/util/walk-manual.util.ts';

const vote = (pollId: string, id: number) =>
    deliver({
        poll_answer: {
            poll_id: pollId,
            user: { id, is_bot: false, first_name: `Admin ${id}` },
            option_ids: [0],
            option_persistent_ids: []
        }
    });

const record = recordingTest(() => {
    const voters = { total: 0 };
    const recorder = makeRecorder((method, _payload, fallback) =>
        method === 'stopPoll' ? { id: 'stopped', total_voter_count: voters.total, is_closed: true } : fallback()
    );
    const postedGame = (slug: string, adminId: number, groupChatId: number) =>
        Effect.gen(function* () {
            const { communityId } = yield* seasonFixture.seedSeason(slug, { groupChatId, adminId });
            const admin = conversation(recorder, adminNumbered(adminId));
            yield* admin.type('/newgame');
            yield* admin.tap('✅ Надіслати');
            yield* vote(recorded.lastPollId(recorder, groupChatId), adminId);
            const [game] = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

            return { admin, sessionId: requiredId(game?.id), communityId };
        });

    return { recorder, voters, postedGame };
});

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('deleting a game after the council', it => {
    it.effect('keeps the game when the poll cannot be closed or holds votes the bot has not seen', () =>
        record(function* ({ postedGame, recorder, voters }) {
            const refused = yield* postedGame('r3-delete-refused', 2201, -22_001);
            yield* refused.admin.type('/games');
            yield* refused.admin.tap('🗑 Видалити');
            recorder.failures.set('stopPoll', refusal('stopPoll', "Bad Request: message can't be edited"));
            yield* refused.admin.tap('🗑 Видалити назавжди');
            recorder.failures.delete('stopPoll');
            const notClosed = refused.admin.screen().text;
            const keptRefused = yield* seasonFixture.gamesOn(refused.communityId, '2026-11-27');
            const unseen = yield* postedGame('r3-delete-unseen', 2202, -22_002);
            yield* unseen.admin.type('/games');
            yield* unseen.admin.tap('🗑 Видалити');
            voters.total = 2;
            yield* unseen.admin.tap('🗑 Видалити назавжди');
            voters.total = 0;
            const extra = unseen.admin.screen().text;
            const afterRefusal = recorded.labelsOf(unseen.admin.screen());
            const keptUnseen = yield* seasonFixture.gamesOn(unseen.communityId, '2026-11-27');

            expect(notClosed).toContain('⚠️ Не вдалося закрити опитування, нічого не видалено.');
            expect(keptRefused).toHaveLength(1);
            expect(extra).toContain('⚠️ В опитуванні є голоси, яких бот не бачив. Гру не видалено, опитування закрито.');
            expect(keptUnseen).toHaveLength(1);
            expect(afterRefusal.some(label => label.startsWith('🗑'))).toBe(false);
        })
    );

    it.effect('lets an organizer delete a test game with a monthly reservation', () =>
        record(function* ({ postedGame }) {
            const db = yield* DbService;
            const { admin, sessionId, communityId } = yield* postedGame('memory-delete', 2207, -22_007);
            yield* admin.type('/games');
            yield* admin.tap('🗑 Видалити');
            yield* db.insert(gamePost).values({ sessionId, memoryMonth: `${communityId}/2026-11`, memory: '🔴 1:0 🔵' });
            yield* admin.tap('🗑 Видалити назавжди');
            expect(yield* seasonFixture.gamesOn(communityId, '2026-11-27')).toHaveLength(0);
        })
    );

    it.effect('offers no delete for a game without the bot poll or with a line-up of other players', () =>
        record(function* ({ postedGame, recorder }) {
            const db = yield* DbService;
            const lined = yield* postedGame('r3-delete-lineup', 2203, -22_003);
            yield* db.insert(lineupEntry).values({
                sessionId: lined.sessionId,
                messageId: 5,
                teamOrdinal: 1,
                position: 1,
                resolvedBy: EntryResolutionEnum.MANUAL,
                personId: null,
                raw: 'Somebody'
            });
            yield* lined.admin.type('/games');
            const withLineup = lined.admin.screen();
            yield* seasonFixture.seedSeason('r3-delete-saved', { groupChatId: -22_004, adminId: 2204 });
            const saver = conversation(recorder, adminNumbered(2204));
            yield* saver.type('/newgame');
            yield* walkManual(saver, ['🛠 З нуля', 'Сб 28.11', 'Park Field', '18:30', 'Макс. 18', '💾 Зберегти без опитування']);
            const saved = saver.screen();

            expect(recorded.labelsOf(withLineup).some(label => label.startsWith('🗑'))).toBe(false);
            expect(recorded.labelsOf(saved).some(label => label.startsWith('🗑'))).toBe(false);
        })
    );

    it.effect('offers no delete for a game the menu did not create, even after the bot posted its poll', () =>
        record(function* ({ recorder }) {
            const sessionService = yield* SessionService;

            const { communityId, north } = yield* seasonFixture.seedSeason('r4-delete-provenance', { groupChatId: -22_005, adminId: 2205 });
            yield* sessionService.create({
                communityId,
                timezone: 'Europe/Vienna',
                localDate: '2026-11-28',
                localTime: '18:00',
                venueId: north,
                capacityMax: 14,
                title: null,
                actorPersonId: null
            });
            const admin = conversation(recorder, adminNumbered(2205));
            yield* admin.type('/games');
            yield* admin.tap('📣 Надіслати в «Games»');
            yield* admin.tap('✅ Надіслати в «Games»');
            const card = admin.screen();

            expect(recorded.lastPollId(recorder, -22_005)).not.toBe('');
            expect(recorded.labelsOf(card).some(label => label.startsWith('🗑'))).toBe(false);
        })
    );

    it.effect('keeps the game and offers cancel when the poll was already closed and its voters cannot be counted', () =>
        record(function* ({ postedGame, recorder }) {
            const closed = yield* postedGame('r5-delete-closed', 2206, -22_006);
            yield* closed.admin.type('/games');
            yield* closed.admin.tap('🗑 Видалити гру');
            recorder.failures.set('stopPoll', refusal('stopPoll', 'Bad Request: poll has already been closed'));
            yield* closed.admin.tap('🗑 Видалити назавжди');
            recorder.failures.delete('stopPoll');
            const kept = yield* seasonFixture.gamesOn(closed.communityId, '2026-11-27');
            const screen = closed.admin.screen();

            expect(kept).toHaveLength(1);
            expect(screen.text.split('\n')[0]).toBe(
                '⚠️ Опитування вже закрите, голоси не перевірити. Гру не видалено, її можна скасувати.'
            );
            expect(recorded.labelsOf(screen)).toContain('✖️ Скасувати гру');
            expect(recorded.labelsOf(screen).some(label => label.startsWith('🗑'))).toBe(false);
        })
    );
});
