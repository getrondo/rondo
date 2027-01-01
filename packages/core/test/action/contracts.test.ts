import { expect, it } from '@effect/vitest';
import {
    ActionFailureSchema,
    ActionResultSchema,
    ActionSchema,
    BoardRefusalSchema,
    ClosesSchema,
    VenueDetailsSchema
} from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { ActionFailedError } from '../../src/@generic/error/action-failed.error.ts';
import { exchangeFixture } from '../@generic/util/exchange-fixture.util.ts';

const sessionId = testId.session('game');
const personId = testId.person('player');
const closes = { pollIds: ['poll'], chatIds: ['-1'] };
const preview = { html: 'update', targets: [{ chatId: '-1', topicId: null }] };
const details = { shortName: 'A', station: 'S', address: '', district: 23, indoor: false };
const actions = [
    {
        _tag: 'create_session',
        localDate: '2026-03-01',
        localTime: '12:30',
        venueId: null,
        capacityMax: null,
        fieldsPlanned: null,
        title: null,
        note: null,
        announce: true,
        chatId: '-1',
        topicId: null
    },
    {
        _tag: 'update_session',
        sessionId,
        localTime: '13:45',
        venueId: null,
        capacityMax: null,
        fieldsPlanned: 9,
        notify: true,
        preview
    },
    { _tag: 'cancel_session', sessionId, reason: 'weather', notify: true, preview, closes },
    { _tag: 'announce_session', sessionId, note: null, topicId: 7 },
    { _tag: 'forward_poll', sessionId, chatId: '-2', topicId: null, resend: 'retry', pollId: 'poll' },
    { _tag: 'delete_session', sessionId, isClosure: true, closes },
    { _tag: 'close_poll', sessionId, closes },
    {
        _tag: 'publish_teams',
        sessionId,
        teams: [{ ordinal: 1, players: [{ personId, displayName: 'A', strength: 4.5, isGk: true }] }],
        version: 2,
        fingerprint: 'v',
        preview: { text: 'lineup', to: [null], chatIds: ['-1'], clearsResult: false }
    },
    { _tag: 'merge_people', fromPersonId: testId.person('before'), intoPersonId: personId },
    { _tag: 'link_alias', aliasId: testId.alias('alias'), personId },
    { _tag: 'unlink_alias', aliasId: testId.alias('alias') },
    { _tag: 'rename_person', personId, displayName: 'B' },
    { _tag: 'grant_admin', personId },
    { _tag: 'set_rating', personId, level: 2.5 },
    { _tag: 'create_person', displayName: 'C' },
    { _tag: 'create_venue', name: 'Field', sessionId: null, ...details },
    { _tag: 'update_venue', venueId: testId.venue('field'), alias: 'A', active: false, ...details }
];

it.effect.each(actions)('preserves pending $_tag proposals byte for byte', action =>
    Effect.gen(function* () {
        const result = yield* exchangeFixture(ActionSchema, action);
        expect(result.value).toStrictEqual(action);
        expect(JSON.stringify(result.wire)).toBe(JSON.stringify(action));
    })
);

it.effect('keeps new limits optional on old proposals', () =>
    Effect.gen(function* () {
        const updated = { _tag: 'update_session', sessionId, capacityMin: 1, seen: { capacityMin: null, capacityMax: 10 }, notify: false };
        const proposal = yield* exchangeFixture(ActionSchema, updated);
        expect(proposal.wire).toStrictEqual(updated);
        const older = yield* Schema.decodeUnknownEffect(ActionSchema)({ _tag: 'update_session', sessionId, notify: false, extra: true });
        expect(older).toStrictEqual({ _tag: 'update_session', sessionId, notify: false });
    })
);

it.effect('reads closure evidence without accepting a stripped cancellation or erased proposal', () =>
    Effect.gen(function* () {
        const stripped = { _tag: 'cancel_session', sessionId, closes };
        const evidence = yield* exchangeFixture(ClosesSchema, stripped.closes);
        expect(evidence.value).toStrictEqual(closes);
        expect(evidence.wire).toStrictEqual(closes);
        for (const invalid of [
            stripped,
            {},
            { _tag: 'set_rating', personId, level: 11 },
            { _tag: 'update_session', sessionId, notify: true, fieldsPlanned: 0 },
            { _tag: 'cancel_session', sessionId, notify: true, reason: 'unknown' }
        ]) {
            expect(Option.isNone(Schema.decodeUnknownOption(ActionSchema)(invalid))).toBe(true);
        }
        expect(Schema.is(ClosesSchema)({ pollIds: [1], chatIds: [] })).toBe(false);
        expect(Schema.is(VenueDetailsSchema)({ district: 24 })).toBe(false);
    })
);

const failures = [
    ...(
        [
            'approver_merge',
            'approver_unreachable',
            'chat_not_linked',
            'entry_not_found',
            'entry_not_linked',
            'forward_uncertain',
            'game_not_started',
            'game_over',
            'group_off',
            'host_not_playing',
            'lineup_changed',
            'lock_timeout',
            'message_gone',
            'name_empty',
            'nickname_not_found',
            'nickname_periods',
            'nickname_rejected',
            'nickname_shared',
            'no_group',
            'no_open_poll',
            'no_such_time',
            'no_teams',
            'no_approver',
            'not_a_player',
            'not_admin',
            'not_approved',
            'not_deletable',
            'other_period',
            'person_not_found',
            'place_gone',
            'poll_already_in_chat',
            'poll_empty',
            'poll_not_closed',
            'poll_left_open',
            'poll_open',
            'poll_template_invalid',
            'poll_unsaved_closed',
            'poll_unsaved_open',
            'preview_changed',
            'publish_busy',
            'record_closed',
            'record_full',
            'records_conflict',
            'result_recorded',
            'result_uncertain',
            'same_lineup',
            'session_not_found',
            'squad_changed',
            'team_not_found',
            'teams_unsaved',
            'telegram_refused',
            'time_passed',
            'unexpected',
            'venue_exists',
            'venue_not_found',
            'venue_unused',
            'votes_uncounted',
            'votes_unseen'
        ] as const
    ).map(code => ({ code })),
    { code: 'draft_unreadable', sessionId, version: 12 },
    { code: 'game_exists', sessionId },
    { code: 'notice_missed', chats: 'A', sent: 'B' },
    { code: 'poll_too_long', count: 301, limit: 300 },
    { code: 'answer_too_long', limit: 100 }
] satisfies readonly (typeof ActionFailureSchema.Type)[];

it.effect.each(failures)('preserves the parameters of $code in the stored failure', failure =>
    Effect.gen(function* () {
        const result = yield* exchangeFixture(ActionFailureSchema, failure);
        const refusal = yield* Schema.decodeEffect(BoardRefusalSchema)(failure);
        expect(refusal).toStrictEqual({ code: failure.code });
        expect(result.value).toStrictEqual(failure);
        expect(result.wire).toStrictEqual(failure);
        expect(JSON.stringify(result.wire)).toBe(ActionFailedError.make({ failure }).message);
    })
);

it.effect('keeps publication receipts, refresh chains and unsuccessful decisions distinct', () =>
    Effect.gen(function* () {
        // The released result column is untyped JSON. These are the objects handed to settle and the expiry and failure updates
        const rows = [
            { sessionId },
            { sessionId, openIn: 'A' },
            { sessionId, messageId: 4 },
            { sessionId, messageId: 5, pollId: 'poll' },
            { personId },
            { aliasId: testId.alias('alias') },
            { venueId: testId.venue('field') },
            { told: true },
            { told: true, fresh: 'new-request' },
            ...failures.map(failure => ({ failure }))
        ];
        for (const row of rows) {
            const decoded = yield* Schema.decodeUnknownEffect(ActionResultSchema)(row);
            expect(decoded).toStrictEqual(row);
            const wire = yield* Schema.encodeEffect(ActionResultSchema)(decoded);
            expect(wire).toStrictEqual(row);
        }
        for (const invalid of [
            {},
            { told: false },
            { sessionId, messageId: 'bad' },
            { sessionId, pollId: 'orphan' },
            { failure: { code: 'game_exists' } },
            { failure: { code: 'unknown' } }
        ]) {
            expect(Schema.is(ActionResultSchema)(invalid)).toBe(false);
        }
    })
);
