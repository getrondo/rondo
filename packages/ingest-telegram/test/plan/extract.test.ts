import { describe, it, expect } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import {
    aliasesIn,
    makeVenueMatcher,
    resolveGameDate,
    findLocalTime,
    zonedToInstant,
    normalizeAlias,
    extractLineup,
    makeFixtureExtractor
} from '@rondo/core';

import { assemblePlan } from '../../src/plan/util/assemble-plan.util.ts';
import { extractAll } from '../../src/plan/util/extract-all.util.ts';
import { testConfig } from '../@generic/constant/test-config.constant.ts';
import { message } from '../@generic/util/message.util.ts';

import type { ImportPlanInterface } from '../../src/plan/interface/import-plan.interface.ts';

const aliasesOf = (plan: ImportPlanInterface) =>
    aliasesIn(
        plan.sessions.map(({ lineup }) => lineup).filter(lineup => isDefined(lineup)),
        { personIdByAccount: new Map(), accountByHandle: new Map(), aliasByNorm: new Map() },
        'Org'
    );

const venueOf = makeVenueMatcher(testConfig);

const fixtures = makeFixtureExtractor(testConfig, new Set(['Org']));

const scoreOf = (text: string) =>
    fixtures(message(30, '2025-09-11T10:00:00Z', text)).map(fact => [fact.opponent, fact.goalsFor, fact.goalsAgainst]);

const poll = (id: number, sentAt: string, question: string) =>
    message(id, sentAt, { text: undefined, poll: { question, answers: ['+', '-'] } });

const lineupMessage = (id: number, sentAt: string, header: string) => message(id, sentAt, `${header}\n🟢Иван, Пётр\n🔵Олег, Семён`);

describe('game date resolution', () => {
    it('reads an explicit day and month', () => {
        expect(resolveGameDate('Понедельник, 21 октября, 19.00', '2024-10-20')).toEqual({ date: '2024-10-21', confidence: 0.95 });
    });

    it('rolls an explicit January date into the next year', () => {
        expect(resolveGameDate('Пятница, 3 января', '2024-12-30').date).toBe('2025-01-03');
    });

    it('reads the genitive month of May', () => {
        expect(resolveGameDate('Четверг, 15 мая, 19.00', '2025-05-01')).toEqual({ date: '2025-05-15', confidence: 0.95 });
    });

    it('rejects dates that do not exist on the calendar', () => {
        expect(resolveGameDate('Играем 31 апреля', '2025-04-20')).toEqual({ date: '2025-04-20', confidence: 0.4 });
        expect(resolveGameDate('Играем 29 февраля', '2025-02-20').date).toBe('2025-02-20');
        expect(resolveGameDate('Играем 29 февраля', '2024-02-20').date).toBe('2024-02-29');
    });

    it('resolves today and tomorrow', () => {
        expect(resolveGameDate('Сегодня играем', '2025-05-02').date).toBe('2025-05-02');
        expect(resolveGameDate('Завтра 19:00', '2025-05-02').date).toBe('2025-05-03');
    });

    it('resolves the next matching weekday', () => {
        expect(resolveGameDate('Пятница, 19.00', '2025-05-05').date).toBe('2025-05-09');
    });

    it('finds kick-off times but ignores dates', () => {
        expect(findLocalTime('Пятница, 19.00, поле')).toBe('19:00');
        expect(findLocalTime('18:30-20:00')).toBe('18:30');
        expect(findLocalTime('13.10.2025')).toBeUndefined();
    });
});

describe('time zones', () => {
    it('converts Vienna summer and winter wall-clock time to instants', () => {
        expect(zonedToInstant({ year: 2025, month: 7, day: 1, hour: 19, minute: 0 }, 'Europe/Vienna').toISOString()).toBe(
            '2025-07-01T17:00:00.000Z'
        );
        expect(zonedToInstant({ year: 2025, month: 1, day: 10, hour: 19, minute: 0 }, 'Europe/Vienna').toISOString()).toBe(
            '2025-01-10T18:00:00.000Z'
        );
    });
});

describe('aliases', () => {
    it('normalizes case, ё and punctuation', () => {
        expect(normalizeAlias('  Пётр  Вратарь! ')).toBe('петр вратарь');
    });
});

describe('line-ups', () => {
    it('extracts teams, goalkeepers, newcomers and the organizer self-alias', () => {
        const parsedLineup = extractLineup(
            message(
                10,
                '2025-05-05T15:00:00Z',
                'Составы на сегодня, 19.00 North:\n🟢Я, Иван, Пётр вратарь\n🔵Олег, Павел новый, Семён\nПо 10 евро на поле'
            ),
            testConfig,
            venueOf
        );

        expect(parsedLineup?.venueKey).toBe('north');
        expect(parsedLineup?.localTime).toBe('19:00');
        expect(parsedLineup?.priceCents).toBe(1000);
        expect(parsedLineup?.teams.map(team => team.members.map(member => member.aliasNorm))).toEqual([
            ['я', 'иван', 'петр'],
            ['олег', 'павел', 'семен']
        ]);
        expect(parsedLineup?.teams[0]?.members[0]?.isSelf).toBe(true);
        expect(parsedLineup?.teams[0]?.members[2]?.isGk).toBe(true);
        expect(parsedLineup?.teams[1]?.members[1]?.isNewcomer).toBe(true);
    });

    it('takes the game date from the header when it names one', () => {
        const body = '\n🟢Я, Иван\n🔵Олег, Семён';
        const dateOf = (header: string) =>
            extractLineup(message(12, '2025-05-05T15:00:00Z', `${header}${body}`), testConfig, venueOf)?.localDate;

        expect(dateOf('Составы на завтра, North:')).toBe('2025-05-06');
        expect(dateOf('Составы на 9 мая, North:')).toBe('2025-05-09');
        expect(dateOf('Составы на сегодня, North:')).toBe('2025-05-05');
        expect(dateOf('Составы, North:')).toBe('2025-05-05');
        expect(dateOf('Составы на пятницу, North:')).toBe('2025-05-09');
        expect(dateOf('Составы на игру, четверо в резерве:')).toBe('2025-05-05');
    });

    it('ignores messages with fewer than two teams', () => {
        expect(extractLineup(message(11, '2025-05-05T15:00:00Z', 'Составы позже'), testConfig, venueOf)).toBeUndefined();
    });
});

describe('league fixtures', () => {
    it('reads a labelled score line and numeric team names', () => {
        expect(scoreOf('TFC - Alpha\nСчёт — победа 3:1')).toEqual([['Alpha', 3, 1]]);
        expect(scoreOf('TFC - 1860 3:1')).toEqual([['1860', 3, 1]]);
    });

    it('reads away results with the score on a later line and squad from context', () => {
        expect(fixtures(message(20, '2025-09-11T10:00:00Z', '5я лига. Rivals FC- TFC2 . / 7 сентября. / Счет: 0-17'))).toMatchObject([
            {
                squadName: 'TFC-2',
                competition: '5. Liga',
                season: '2025/26',
                opponent: 'Rivals FC',
                goalsFor: 17,
                goalsAgainst: 0,
                home: false,
                localDate: '2025-09-07'
            }
        ]);
    });

    it('reads several inline results from one message', () => {
        expect(
            fixtures(message(21, '2026-04-29T10:00:00Z', 'Игровой день 19 Апреля.\nTFC- Alpha 6:4\nTFC- Beta 17:9')).map(fact => [
                fact.opponent,
                fact.goalsFor,
                fact.goalsAgainst
            ])
        ).toEqual([
            ['Alpha', 6, 4],
            ['Beta', 17, 9]
        ]);
    });

    it('does not borrow the score of the next pairing', () => {
        expect(
            fixtures(message(23, '2025-09-11T10:00:00Z', 'TFC- Alpha\nTFC- Beta 3:1')).map(fact => [
                fact.opponent,
                fact.goalsFor,
                fact.goalsAgainst
            ])
        ).toEqual([['Beta', 3, 1]]);
    });

    it('does not borrow a score from a following pairing of other teams', () => {
        expect(fixtures(message(24, '2025-09-11T10:00:00Z', 'TFC - Alpha\nBravo - Charlie 3:1'))).toEqual([]);
    });

    it('reads a score line that repeats our team name as the score of the previous pairing', () => {
        expect(
            fixtures(message(25, '2025-09-11T10:00:00Z', 'TFC - Alpha\nTFC - 3:1')).map(fact => [
                fact.opponent,
                fact.goalsFor,
                fact.goalsAgainst
            ])
        ).toEqual([['Alpha', 3, 1]]);
    });

    it('ignores messages from non-organizers', () => {
        expect(fixtures(message(22, '2025-09-11T10:00:00Z', { text: 'TFC- Alpha 3:1', author: 'Someone' }))).toEqual([]);
    });
});

describe('plan assembly', () => {
    const messages = [
        message(1, '2025-05-04T18:00:00Z', {
            text: undefined,
            poll: { question: 'Понедельник, 5 мая, 19.00 North. 18 чел', answers: ['+', '-'] }
        }),
        message(2, '2025-05-05T15:00:00Z', 'Составы на сегодня:\n🟢Иван, Пётр\n🔵Олег, Семён\nПо 8 евро на поле'),
        message(3, '2025-05-08T18:00:00Z', {
            text: undefined,
            poll: { question: 'Пятница, 9 мая, 19.30 Park. 18 чел', answers: ['+', '-'] }
        }),
        message(4, '2025-05-09T10:00:00Z', 'Сегодня отмена, дождь'),
        message(5, '2025-06-02T15:00:00Z', 'Составы на сегодня:\n🟢Иван, Олег\n🔵Пётр, Семён\nПо 10 евро на поле')
    ];
    const plan = assemblePlan(extractAll(messages, testConfig), '2025-06-30');

    it('merges polls and line-ups into sessions with status', () => {
        expect(plan.sessions.map(session => [session.localDate, session.status, session.venueKey, session.localTime])).toEqual([
            ['2025-05-05', 'played', 'north', '19:00'],
            ['2025-05-09', 'cancelled', 'park', '19:30'],
            ['2025-06-02', 'played', undefined, '19:00']
        ]);
        expect(plan.sessions[1]?.cancelReason).toBe('weather');
    });

    it('aggregates aliases across line-ups', () => {
        expect(aliasesOf(plan).find(alias => alias.aliasNorm === 'иван')?.occurrences).toBe(2);
    });

    it('compresses prices into validity ranges', () => {
        expect(plan.prices.map(price => [price.amountCents, price.from, price.to])).toEqual([
            [800, '2025-05-01', '2025-06-01'],
            [1000, '2025-06-01', undefined]
        ]);
    });
});

describe('plan assembly edge cases', () => {
    it('files a line-up under the sport of that day’s game poll', () => {
        const plan = assemblePlan(
            extractAll(
                [
                    poll(1, '2025-01-13T18:00:00Z', 'Вторник, 14 января, 20.00 зал North'),
                    lineupMessage(2, '2025-01-14T16:00:00Z', 'Составы на сегодня')
                ],
                testConfig
            ),
            '2025-06-30'
        );

        expect(plan.sessions.map(session => [session.sport, session.status, session.lineup?.messageId])).toEqual([['futsal', 'played', 2]]);
    });

    it('lets a cancellation posted after the line-up win', () => {
        const plan = assemblePlan(
            extractAll(
                [
                    poll(1, '2025-05-19T18:00:00Z', 'Среда, 21 мая, 19.00 North'),
                    lineupMessage(2, '2025-05-20T16:00:00Z', 'Составы на завтра'),
                    message(3, '2025-05-21T08:00:00Z', 'Сегодня отмена, дождь')
                ],
                testConfig
            ),
            '2025-06-30'
        );

        expect(plan.sessions.map(session => [session.localDate, session.status, session.lineup])).toEqual([
            ['2025-05-21', 'cancelled', undefined]
        ]);
    });

    it('counts aliases once per session when a line-up is reposted', () => {
        const plan = assemblePlan(
            extractAll(
                [
                    lineupMessage(1, '2025-05-05T15:00:00Z', 'Составы на сегодня'),
                    lineupMessage(2, '2025-05-05T15:30:00Z', 'Составы на сегодня')
                ],
                testConfig
            ),
            '2025-06-30'
        );

        expect(aliasesOf(plan).find(alias => alias.aliasNorm === 'иван')?.occurrences).toBe(1);
    });

    it('does not read a team line with a configured colour as a goalkeeper price', () => {
        const plan = assemblePlan(
            extractAll([message(1, '2025-05-05T15:00:00Z', 'Составы:\n🔴Иван вратарь, по 5 евро на поле\n🟢Олег, Семён')], testConfig),
            '2025-06-30'
        );

        expect(plan.prices.map(price => price.appliesTo)).toEqual(['field']);
    });
});
