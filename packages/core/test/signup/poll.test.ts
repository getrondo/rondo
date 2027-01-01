import { expect, layer } from '@effect/vitest';
import { type ActionSchema, LocaleEnum } from '@rondo/contracts';
import { requiredId } from '@rondo/contracts/testing';
import { DbService, community, venue, StoredLocaleEnum } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Logger from 'effect/Logger';

import { ActionSummaryService } from '../../src/action/service/action-summary.service.ts';
import { PollTemplateService } from '../../src/signup/service/poll-template.service.ts';
import { previewOf } from '../../src/signup/util/preview-of.util.ts';
import { CoreTestLayer, seedCommunity, seedConfig } from '../../src/testing.ts';
import { VenueService } from '../../src/venue/service/venue.service.ts';

const template = { question: '{weekday}, {date}, {time} {place}, {station}!\n\n{fields}, {places}', answers: ['👍', '👎'] };
const game = {
    localDate: '2026-11-20',
    localTime: '19:00',
    venueName: 'Sport Arena Vienna North',
    venueShortName: 'Sport Arena',
    venueStation: 'U9 Station',
    fieldsPlanned: 1,
    capacityMax: 20
};
const bare = { ...game, venueName: null, venueShortName: null, venueStation: null, fieldsPlanned: null, capacityMax: null };

const seed = Effect.fn('test.seed')(function* (slug: string, defaultLocale: StoredLocaleEnum, poll?: unknown) {
    const db = yield* DbService;
    const { communityId } = yield* seedCommunity(seedConfig(slug));
    yield* db
        .update(community)
        .set({ defaultLocale, settings: sql`${community.settings} || ${JSON.stringify({ poll })}::jsonb` })
        .where(eq(community.id, communityId));

    return communityId;
});

layer(CoreTestLayer, { timeout: 60_000 })('the poll in the style of the organizer', it => {
    it.effect('logs only a fixed code for an unreadable stored template', () =>
        Effect.gen(function* () {
            const templates = yield* PollTemplateService;
            const communityId = yield* seed('bad-poll-template', StoredLocaleEnum.UK, 'synthetic-value');
            const messages: unknown[] = [];
            const logger = Logger.make(({ message }) => messages.push(message));
            const failure = yield* templates
                .format(communityId, game, null)
                .pipe(Effect.flip, Effect.provideService(Logger.CurrentLoggers, new Set([logger])));

            expect(failure).toMatchObject({ failure: { code: 'poll_template_invalid' } });
            expect(messages.flat()).toEqual(['community_poll_invalid', { communityId }]);
        })
    );

    it.effect('fills the template of the community', () =>
        recordTelegram(function* () {
            const pollTemplateService = yield* PollTemplateService;

            const communityId = yield* seed('poll-ru-fc', StoredLocaleEnum.RU, template);
            const full = yield* pollTemplateService.format(communityId, game, '  Без телеграма:\n двое ');
            const noVenue = yield* pollTemplateService.format(communityId, { ...bare, fieldsPlanned: 2, capacityMax: 21 }, null);
            const noStation = yield* pollTemplateService.format(
                communityId,
                { ...game, venueShortName: null, venueStation: null, fieldsPlanned: null },
                null
            );
            const nothing = yield* pollTemplateService.format(communityId, bare, null);

            expect(full).toMatchObject({
                question: 'Пʼятниця, 20 листопада, 19.00 Sport Arena, U9 Station!\n\n1 поле, 20 місць\nБез телеграма:\nдвое',
                answers: ['👍', '👎']
            });
            expect(noVenue.question).toBe('Пʼятниця, 20 листопада, 19.00!\n\n2 поля, 21 місце');
            expect(noStation.question).toBe('Пʼятниця, 20 листопада, 19.00 Sport Arena Vienna North!\n\n20 місць');
            expect(nothing.question).toBe('Пʼятниця, 20 листопада, 19.00!');
        })
    );

    it.effect('has a generic default in the language of the group', () =>
        recordTelegram(function* () {
            const pollTemplateService = yield* PollTemplateService;

            const english = yield* seed('poll-default-en', StoredLocaleEnum.EN);
            const british = yield* pollTemplateService.format(english, game, null);
            expect(british.question).toContain('Friday, 20 November, 19:00');
            const communityId = yield* seed('poll-default-fc', StoredLocaleEnum.DE);
            const poll = yield* pollTemplateService.format(communityId, { ...game, fieldsPlanned: 5, capacityMax: 22 }, null);

            expect(poll).toMatchObject({
                question: '⚽ Freitag, 20. November 19:00 Sport Arena, U9 Station\n\n5 Spielfelder, 22 Plätze',
                answers: ['✅ Dabei', '❌ Nicht dabei']
            });
        })
    );

    it.effect('refuses a poll Telegram would not accept and a template it cannot read', () =>
        recordTelegram(function* () {
            const pollTemplateService = yield* PollTemplateService;

            const communityId = yield* seed('poll-long-fc', StoredLocaleEnum.RU, template);
            const badAnswers = yield* seed('poll-answers-fc', StoredLocaleEnum.RU, { ...template, answers: ['👍', 'н'.repeat(101)] });
            const badPlaceholder = yield* seed('poll-placeholder-fc', StoredLocaleEnum.RU, { ...template, question: '{weekday} {price}' });
            const threeAnswers = yield* seed('poll-three-fc', StoredLocaleEnum.RU, { ...template, answers: ['1', '2', '3'] });
            const emptyQuestion = yield* seed('poll-empty-fc', StoredLocaleEnum.RU, { ...template, question: '{station}' });
            const length = (yield* pollTemplateService.format(communityId, game, null)).question.length + 1;
            const fits = yield* pollTemplateService.format(communityId, game, 'x'.repeat(300 - length));
            const refused = yield* Effect.all(
                Array.from(
                    [
                        pollTemplateService.format(communityId, game, 'x'.repeat(301 - length)),
                        pollTemplateService.format(badAnswers, game, null),
                        pollTemplateService.format(badPlaceholder, game, null),
                        pollTemplateService.format(threeAnswers, game, null),
                        pollTemplateService.format(emptyQuestion, bare, null)
                    ],
                    poll => Effect.flip(poll)
                ),
                { concurrency: 1 }
            );

            expect(fits.question).toHaveLength(300);
            expect(refused.map(error => error._tag)).toEqual(Array.from({ length: 5 }, () => 'ActionFailedError'));
            expect(JSON.stringify(refused.at(-1))).toContain('poll_empty');
        })
    );

    it.effect('puts the place, its address and a route into the poll, with nothing empty', () =>
        recordTelegram(function* () {
            const pollTemplateService = yield* PollTemplateService;

            const communityId = yield* seed('poll-place-fc', StoredLocaleEnum.RU, template);
            const located = { ...game, venueAddress: 'Main Street 1 & Co', venueLat: 48.2, venueLng: 16.4, venueMapUrl: null };
            const linked = {
                ...game,
                venueStation: null,
                venueAddress: null,
                venueLat: null,
                venueLng: null,
                venueMapUrl: 'https://maps.app.goo.gl/abc'
            };
            const poll = yield* pollTemplateService.format(communityId, located, null);
            const onlyLink = yield* pollTemplateService.format(communityId, linked, null);
            const bareVenue = yield* pollTemplateService.format(communityId, { ...game, venueStation: null }, null);
            const none = yield* pollTemplateService.format(communityId, bare, null);
            const url = 'https://www.google.com/maps/search/?api=1&query=48.2,16.4';

            expect(poll.route).toEqual({ label: '🗺 Маршрут', url });
            expect(poll.place).toEqual({ name: game.venueName, address: located.venueAddress, station: game.venueStation, mapUrl: url });
            expect(poll.description).toBe(`📍 <a href="${url.replaceAll('&', '&amp;')}"><b>Main Street 1 &amp; Co</b></a>`);
            expect(previewOf(poll)).toBe(
                [
                    'Пʼятниця, 20 листопада, 19.00 Sport Arena, U9 Station!',
                    '',
                    '1 поле, 20 місць',
                    '',
                    '▫️ 👍',
                    '▫️ 👎',
                    '',
                    '📍 Main Street 1 & Co',
                    `🗺 Маршрут: ${url}`
                ].join('\n')
            );
            expect(onlyLink.description).toBeNull();
            expect(bareVenue.description).toBeNull();
            expect(onlyLink.place).toMatchObject({ name: game.venueName, address: null, station: null });
            expect(onlyLink.route?.url).toBe('https://maps.app.goo.gl/abc');
            expect(bareVenue.place).toMatchObject({ name: game.venueName, address: null, station: null });
            expect(bareVenue.route).toBeNull();
            expect(none.place).toBeNull();
            expect(previewOf(none)).toBe('Пʼятниця, 20 листопада, 19.00!\n\n▫️ 👍\n▫️ 👎');
        })
    );

    it.effect('shows the admin the poll of a new game, with the venue as it is displayed', () =>
        recordTelegram(function* () {
            const actionSummaryService = yield* ActionSummaryService;

            const venueService = yield* VenueService;
            const db = yield* DbService;
            const communityId = yield* seed('poll-preview-fc', StoredLocaleEnum.RU, template);
            const [park] = yield* db.select().from(venue).where(eq(venue.communityId, communityId)).orderBy(venue.name).offset(1);
            const venueId = requiredId(park?.id);
            yield* venueService.update({ communityId, venueId, patch: { shortName: 'Park', station: 'U9 Park' }, actorPersonId: null });
            const create: typeof ActionSchema.Type = {
                _tag: 'create_session',
                localDate: '2026-11-20',
                localTime: '19:00',
                venueId,
                capacityMax: 20,
                fieldsPlanned: 1,
                title: null,
                note: 'Мячи есть',
                announce: true
            };
            const summary = yield* actionSummaryService.describe(create, LocaleEnum.UK, communityId);
            const silent = yield* actionSummaryService.describe({ ...create, announce: false }, LocaleEnum.UK, communityId);
            const change = yield* actionSummaryService.describe(
                { _tag: 'update_venue', venueId, shortName: 'Park', station: 'U9' },
                LocaleEnum.UK,
                communityId
            );

            expect(summary).toBe(
                [
                    '➕ Нова гра: Пт 20.11 19:00 · Park Field, 1 поле, 20 місць і опублікувати опитування в групі:',
                    '',
                    'Пʼятниця, 20 листопада, 19.00 Park, U9 Park!',
                    '',
                    '1 поле, 20 місць',
                    'Мячи есть',
                    '',
                    '▫️ 👍',
                    '▫️ 👎'
                ].join('\n')
            );
            expect(silent).toBe('➕ Нова гра: Пт 20.11 19:00 · Park Field, 1 поле, 20 місць');
            expect(change).toBe('📍 Змінити поле: Park Field → Park, U9');
        })
    );
});
