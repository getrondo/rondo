import { layer, expect } from '@effect/vitest';
import { LocaleEnum } from '@rondo/contracts';
import { CommunityService, TeamService, ProposalService } from '@rondo/core';
import { DbService, pendingAction } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { recorded } from '../@generic/constant/recorded.constant.ts';
import { seasonFixture } from '../@generic/constant/season-fixture.constant.ts';
import { testClock } from '../@generic/constant/test-clock.constant.ts';
import { MenuTestLayer } from '../@generic/layer/menu-test.layer.ts';
import { adminNumbered } from '../@generic/util/admin-numbered.util.ts';
import { conversation } from '../@generic/util/conversation.util.ts';
import { openOverview } from '../@generic/util/open-overview.util.ts';
import { teamsGame } from '../@generic/util/teams-game.util.ts';
import { walkManual } from '../@generic/util/walk-manual.util.ts';

layer(MenuTestLayer, { timeout: 60_000, excludeTestServices: true })('two admins after the council', it => {
    it.effect('resumes the same team proposal if the previous tap stopped before assigning the approver', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const teams = yield* TeamService;
            const communities = yield* CommunityService;
            const proposals = yield* ProposalService;
            const { communityId, sessionId } = yield* teamsGame('resume-teams', { groupChatId: -42_531, adminId: 42_531, players: 10 });
            yield* seasonFixture.grantOrganizer(communityId, 42_532);
            const helper = conversation(recorder, 42_532);
            yield* openOverview(helper);
            const action = yield* teams.propose({
                communityId,
                sessionId,
                teams: null,
                teamCount: null,
                actorPersonId: null,
                locale: LocaleEnum.UK,
                privateChatId: 42_532,
                fallback: yield* communities.mainGroupOf(communityId)
            });
            const id = yield* proposals.propose({ communityId, tgUserId: 42_532n, action, summary: 'Teams' });
            yield* helper.tap('✅ Надіслати в «Games»');
            expect(yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId))).toMatchObject([
                { id, approverTgUserId: 42_531n }
            ]);
            const approver = conversation(recorder, 42_531);
            expect(approver.screen().text).toContain('👥 Опублікувати склади');
            yield* approver.tap('✅ Надіслати в «Games»');
            expect(recorder.calls.filter(call => call.method === 'sendMessage' && call.payload.chat_id === -42_531)).toHaveLength(1);
        })
    );

    it.effect('asks once and never claims a failure when a deputy taps twice at the same moment', () =>
        recordTelegram(function* ({ recorder }) {
            const db = yield* DbService;
            const { communityId } = yield* teamsGame('double-teams', { groupChatId: -42_541, adminId: 42_541, players: 10 });
            yield* seasonFixture.grantOrganizer(communityId, 42_542);
            const helper = conversation(recorder, 42_542);
            yield* openOverview(helper);
            const overview = helper.screen();
            const send = () => helper.tapOn(overview, '✅ Надіслати в «Games»');
            yield* Effect.all([send(), send()], { concurrency: 'unbounded' });

            expect(yield* db.select().from(pendingAction).where(eq(pendingAction.communityId, communityId))).toHaveLength(1);
            expect(recorder.calls.filter(call => call.method === 'sendMessage' && call.payload.chat_id === 42_541)).toHaveLength(1);
            expect(helper.screen().text).toContain('Чекаємо на');
            expect(JSON.stringify(helper.screen())).toContain('Відкликати');
        })
    );

    it.effect('shows the game the other admin already posted instead of creating a second one', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('r3-two-admins', { groupChatId: -23_001, adminId: 2301 });
            yield* seasonFixture.grantOrganizer(communityId, 2302);
            const first = conversation(recorder, adminNumbered(2301));
            const second = conversation(recorder, adminNumbered(2302, 'en'));
            yield* first.type('/newgame');
            yield* second.type('/newgame');
            yield* first.tap('✅ Надіслати');
            yield* second.tap('✅ Send');
            const shown = second.screen();
            const games = yield* seasonFixture.gamesOn(communityId, '2026-11-27');

            expect(games).toHaveLength(1);
            expect(recorded.pollsTo(recorder, -23_001)).toHaveLength(1);
            expect(shown.text.split('\n')[0]).toBe('Game already exists. No second poll sent.');
            expect(shown.text).toContain('📣 Poll: “Games”');
        })
    );

    it.effect('checks the kickoff again at ✅ and refuses a time the clock change skips', () =>
        recordTelegram(function* ({ recorder }) {
            const { communityId } = yield* seasonFixture.seedSeason('r3-kickoff', { groupChatId: -27_001, adminId: 2701 });
            const admin = conversation(recorder, adminNumbered(2701));
            yield* admin.type('/newgame');
            yield* admin.type('26.11 10:15');
            yield* testClock.advanceNow(20 * 60_000);
            yield* admin.tap('✅ Надіслати');
            const late = admin.screen();
            yield* admin.type('/newgame');
            yield* admin.type('28.3.2027 2:30');
            yield* admin.tap('✅ Надіслати');
            const skipped = admin.screen();
            const today = yield* seasonFixture.gamesOn(communityId, '2026-11-26');
            const spring = yield* seasonFixture.gamesOn(communityId, '2027-03-28');

            expect(late.text.split('\n')[0]).toBe('⚠️ Час гри вже минув, нічого не надіслано. Обери інший час або день.');
            expect(skipped.text.split('\n')[0]).toBe('⚠️ Такого часу цього дня немає: годинник переводять. Обери інший час.');
            expect(today).toEqual([]);
            expect(spring).toEqual([]);
            expect(recorded.pollsTo(recorder, -27_001)).toEqual([]);
        })
    );

    it.effect('checks the stored kickoff again before posting the poll of an existing game', () =>
        recordTelegram(function* ({ recorder }) {
            yield* seasonFixture.seedSeason('r4-announce-kickoff', { groupChatId: -27_011, adminId: 2711 });
            const admin = conversation(recorder, adminNumbered(2711));
            yield* admin.type('/newgame');
            yield* walkManual(admin, ['🛠 З нуля', 'Сьогодні 26.11', 'Park Field', '18:30', 'Макс. 18', '💾 Зберегти без опитування']);
            yield* testClock.setNow(Date.parse('2026-11-26T17:20:00Z'));
            yield* admin.type('/games');
            yield* admin.tap('📣 Надіслати в «Games»');
            yield* testClock.advanceNow(15 * 60_000);
            yield* admin.tap('✅ Надіслати в «Games»');

            expect(recorded.pollsTo(recorder, -27_011)).toEqual([]);
            expect(admin.screen().text.split('\n')[0]).toBe('⚠️ Час гри вже минув, нічого не надіслано. Обери інший час або день.');
        })
    );
});
