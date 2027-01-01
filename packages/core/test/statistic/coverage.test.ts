import { expect, layer } from '@effect/vitest';
import { type SessionIdType, MembershipStatusEnum, SessionStatusEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, attendance, session, team, teamMember, AttendanceOutcomeEnum } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';

import { TelegramAccountService } from '../../src/person/service/telegram-account.service.ts';
import { SessionService } from '../../src/session/service/session.service.ts';
import { StatisticService } from '../../src/statistic/service/statistic.service.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { seedCommunity } from '../../src/testing/util/seed-community.util.ts';
import { seedConfig } from '../../src/testing/util/seed-config.util.ts';

layer(CoreTestLayer, { timeout: 60_000 })('participation coverage', it => {
    it.effect('reports how many played games have known players', () =>
        recordTelegram(function* () {
            const telegramAccountService = yield* TelegramAccountService;

            const statisticService = yield* StatisticService;

            const sessionService = yield* SessionService;

            const db = yield* DbService;
            const { communityId } = yield* seedCommunity(seedConfig('coverage-fc'));
            const personId = yield* telegramAccountService.syncMember(
                communityId,
                { id: 503n, firstName: 'Solo' },
                MembershipStatusEnum.ACTIVE
            );
            const ids: SessionIdType[] = [];
            for (const localDate of ['2026-10-01', '2026-10-02', '2026-11-02']) {
                const id = yield* sessionService.create({
                    communityId,
                    timezone: 'Europe/Vienna',
                    localDate,
                    localTime: '19:00',
                    venueId: null,
                    capacityMax: null,
                    title: null,
                    actorPersonId: null
                });
                ids.push(id);
            }
            yield* db.update(session).set({ status: SessionStatusEnum.PLAYED }).where(eq(session.communityId, communityId));
            yield* db.insert(attendance).values({ sessionId: requiredId(ids[2]), personId, outcome: AttendanceOutcomeEnum.ATTENDED });
            const [side] = yield* db
                .insert(team)
                .values({ sessionId: requiredId(ids[0]), ordinal: 1 })
                .returning({ id: team.id });
            yield* db.insert(teamMember).values({ teamId: requiredId(side?.id), sessionId: requiredId(ids[0]), personId });
            const all = yield* statisticService.coverage(communityId);
            const october = yield* statisticService.coverage(communityId, { from: '2026-10-01', to: '2026-10-31' });

            expect(all).toEqual({ playedGames: 3, gamesWithSquad: 1, gamesWithPoll: 0 });
            expect(october).toEqual({ playedGames: 2, gamesWithSquad: 1, gamesWithPoll: 0 });
        })
    );
});
