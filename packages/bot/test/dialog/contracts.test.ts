import { it, expect } from '@effect/vitest';
import { isDefined } from '@rnw-community/shared';
import { DraftSchema, PasteSchema, ActionSchema, AwaitingEnum } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Schema from 'effect/Schema';

import { awaitingOfView } from '../../src/game/constant/awaiting-of-view.constant.ts';
import { awaitingOf } from '../../src/game/util/awaiting-of.util.ts';
import { decodeGameDraft } from '../../src/game/util/decode-game-draft.util.ts';

const emptyDraft = {
    flow: 'new',
    view: 'main',
    manual: false,
    page: 0,
    localDate: null,
    localTime: null,
    venueId: null,
    fields: null,
    places: null,
    sized: false,
    custom: false,
    note: null,
    sessionId: null,
    summary: null,
    notice: null,
    audience: [],
    uncertain: false,
    warning: null,
    targets: [],
    restore: null
} as const;

const sessionId = testId.session('game');

it.effect('round trips open screens even when a nested paste is unreadable', () =>
    Effect.gen(function* () {
        const paste = { revision: 'future' };
        const target = { id: '-4', title: 'Group', topicId: null };
        const restore = {
            localDate: null,
            localTime: null,
            venueId: null,
            fields: null,
            minimum: null,
            places: null,
            sized: false,
            custom: true,
            note: null,
            sessionId
        };
        const teams = { flow: 'teams', sessionId, step: 'guest', host: null, paste };
        for (const fixture of [
            emptyDraft,
            { ...emptyDraft, view: 'dest', targets: [target], restore },
            { flow: 'done', sessionId, created: false, self: true, revision: '3' },
            teams,
            { ...teams, step: 'editor', paste: null }
        ] as const) {
            const decoded = yield* Schema.decodeUnknownEffect(DraftSchema)(fixture);
            const wire = yield* Schema.encodeEffect(DraftSchema, { onExcessProperty: 'error' })(decoded);
            expect(decoded).toStrictEqual(fixture);
            expect(JSON.stringify(wire)).toBe(JSON.stringify(fixture));
        }
        expect(Schema.is(PasteSchema)(paste)).toBe(false);
    })
);

it.effect('keeps a broken action on its game screen and a topic draft without a flow', () =>
    Effect.gen(function* () {
        const draft = {
            flow: 'game',
            view: 'confirm',
            page: 0,
            sessionId,
            action: { _tag: 'future' },
            summary: null
        } satisfies typeof DraftSchema.cases.game.Type;
        const decoded = yield* Schema.decodeEffect(Schema.fromJsonString(DraftSchema))(JSON.stringify(draft));
        const encoded = yield* Schema.encodeEffect(DraftSchema)(decoded);
        expect(decoded).toStrictEqual(draft);
        expect(Option.getOrNull(decodeGameDraft(encoded))).toStrictEqual(draft);
        expect(Schema.is(ActionSchema)(draft.action)).toBe(false);
        const topic = { chatId: -7 };
        const wire = yield* Schema.encodeUnknownEffect(DraftSchema)(topic);
        const decodedTopic = yield* Schema.decodeEffect(DraftSchema)(topic);
        expect(decodedTopic).toStrictEqual(topic);
        expect(wire).toStrictEqual(topic);
        for (const invalid of [{}, { ...topic, flow: 'other' }, { ...draft, view: 'other' }]) {
            const rejected = yield* Effect.isFailure(Schema.decodeUnknownEffect(DraftSchema)(invalid));
            expect(rejected).toBe(true);
        }
    })
);

it.effect('covers every released text prompt, including both size prompts', () =>
    Effect.sync(() => {
        expect(Schema.is(DraftSchema.cases.new)({ ...emptyDraft, rule: 'unknown' })).toBe(false);
        const prompts = new Set([
            'group_topic',
            'teams',
            awaitingOf({ ...emptyDraft, rule: 'l' }),
            awaitingOf({ ...emptyDraft, rule: 'm' }),
            ...Object.values(awaitingOfView)
        ]);
        for (const view of DraftSchema.cases.new.fields.view.literals) {
            const prompt = awaitingOf({ ...emptyDraft, view });
            if (isDefined(prompt)) {
                prompts.add(prompt);
            }
        }
        expect(new Set(Object.values(AwaitingEnum))).toStrictEqual(prompts);
    })
);
