import { expect, it, layer } from '@effect/vitest';
import {
    CommunityIdSchema,
    CommunitySettingsSchema,
    GroupsFileSchema,
    PersonIdSchema,
    SessionIdSchema,
    VenueIdSchema
} from '@rondo/contracts';
import { DbService, community } from '@rondo/db';
import { recordTelegram } from '@rondo/telegram/testing';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';

import { CommunityService } from '../../src/community/service/community.service.ts';
import { GroupSettingsService } from '../../src/community/service/group-settings.service.ts';
import { PollTemplateService } from '../../src/signup/service/poll-template.service.ts';
import { TeamPreferenceService } from '../../src/team/service/team-preference.service.ts';
import { CoreTestLayer } from '../../src/testing.ts';
import { seedCommunity } from '../../src/testing/util/seed-community.util.ts';
import { exchangeFixture } from '../@generic/util/exchange-fixture.util.ts';

const chat = { chatId: -7, title: 'Synthetic', purpose: 'main', weekdays: ['sun'], topicId: 5 };
const groups = { slug: 'fixture', approverTgUserId: 7, chats: [chat] };
const other = { chatId: -2, exportDir: 'one', matchPatterns: [], matchDates: ['2026-02-01'] };
const ingest = {
    slug: 'fixture',
    name: 'Test',
    timeZone: 'UTC',
    organizers: [],
    selfAliases: [],
    venues: [{ key: 'a', name: 'A', kind: 'training', patterns: [] }],
    teamColors: [{ emoji: 'A', name: 'A' }],
    squads: [],
    otherChats: [other],
    guestPatterns: [],
    gamesTopicId: 1
} as const;
const teams = { leadMinutes: 45, showHandles: true };
const poll = { question: '{date} {time}', answers: ['yes', 'no'] };
const readPoll = Schema.decodeUnknownEffect(CommunitySettingsSchema.mapFields(Struct.pick(['poll'])));

it.effect('accepts operator files both ways and keeps filesystem checks out of the stored schema', () =>
    Effect.gen(function* () {
        const file = CommunitySettingsSchema.fields.ingest.schema;
        const config = yield* exchangeFixture(file, ingest);
        expect(config.value).toStrictEqual(ingest);
        expect(config.wire).toStrictEqual(ingest);
        const linked = yield* exchangeFixture(GroupsFileSchema, groups);
        expect(linked.value).toStrictEqual(groups);
        expect(linked.wire).toStrictEqual(groups);
        const sameFolder = { ...ingest, otherChats: [other, { ...other, chatId: -3, exportDir: './one' }] };
        expect(Schema.is(file)(sameFolder)).toBe(true);
        expect(Schema.is(file)({ ...ingest, otherChats: [other, { ...other, exportDir: 'two' }] })).toBe(false);
        expect(Schema.is(GroupsFileSchema)({ ...groups, chats: [chat, { ...chat, chatId: -9 }] })).toBe(false);
        expect(Schema.is(GroupsFileSchema)({ ...groups, chats: [chat, { ...chat, purpose: 'other' }] })).toBe(false);
    })
);

it.effect('keeps identifiers opaque until branding and rejects non-string references', () =>
    Effect.gen(function* () {
        for (const schema of [CommunityIdSchema, PersonIdSchema, SessionIdSchema, VenueIdSchema]) {
            const result = yield* exchangeFixture(schema, 'synthetic-id');
            expect(result.value).toBe('synthetic-id');
            expect(result.wire).toBe('synthetic-id');
            expect(Schema.is(schema)(5)).toBe(false);
        }
    })
);

layer(CoreTestLayer, { timeout: 60_000 })('community settings compatibility', suite => {
    suite.effect('each section survives a bad neighbour and only malformed templates fail', () =>
        recordTelegram(function* () {
            const teamPreferenceService = yield* TeamPreferenceService;
            const pollTemplateService = yield* PollTemplateService;
            const groupSettingsService = yield* GroupSettingsService;
            const communityService = yield* CommunityService;
            const db = yield* DbService;
            const config = yield* Schema.decodeUnknownEffect(CommunitySettingsSchema.fields.ingest.schema)(ingest);
            const { communityId } = yield* seedCommunity(config);
            const game = {
                localDate: '2026-02-01',
                localTime: '15:30',
                venueName: null,
                venueShortName: null,
                venueStation: null,
                fieldsPlanned: null,
                capacityMax: null
            };
            const save = (settings: unknown) => db.update(community).set({ settings }).where(eq(community.id, communityId));
            const section = { ingest, groups: { chats: groups.chats }, teams };
            const settings = { ...section, poll };
            const stored = yield* Schema.encodeUnknownEffect(CommunitySettingsSchema)(settings);
            yield* save(stored);
            const restored = yield* Schema.decodeEffect(CommunitySettingsSchema)(stored);
            expect(restored).toStrictEqual(settings);
            expect((yield* pollTemplateService.format(communityId, game, null)).answers).toStrictEqual(poll.answers);
            yield* save(section);
            const standard = yield* pollTemplateService.format(communityId, game, null);
            expect((yield* readPoll(section)).poll).toBeUndefined();
            yield* save({ ...section, poll: null });
            const withNull = yield* pollTemplateService.format(communityId, game, null);
            expect(withNull).toStrictEqual(standard);
            expect((yield* readPoll({ poll: null })).poll).toBeNull();
            const broken = { ...section, poll: { ...poll, question: '{unknown}' } };
            yield* save(broken);
            const failure = yield* Effect.flip(pollTemplateService.format(communityId, game, null));
            expect(failure).toMatchObject({ failure: { code: 'poll_template_invalid' } });
            const rejected = yield* Effect.isFailure(readPoll(broken));
            expect(rejected).toBe(true);
            const picked = CommunitySettingsSchema.mapFields(Struct.pick(['ingest', 'groups', 'teams']));
            const decoded = yield* Schema.decodeUnknownEffect(picked)(broken);
            const chats = yield* groupSettingsService.knownChatsOf(communityId);
            expect(decoded.groups?.chats).toStrictEqual(chats);
            const preferences = yield* teamPreferenceService.settings(communityId);
            expect(decoded.teams).toStrictEqual(preferences);
            expect(decoded.ingest).toStrictEqual(
                (yield* communityService.profile(communityId)).pipe(
                    Option.flatMap(profile => profile.config),
                    Option.getOrNull
                )
            );
            const isolated = yield* readPoll({ ingest: false, teams: null, groups: 1, poll });
            expect(isolated).toStrictEqual({ poll });
        })
    );
});
