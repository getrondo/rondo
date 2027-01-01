import { expect, it } from '@effect/vitest';
import { BadgeColourEnum, DraftStateSchema, PasteSchema } from '@rondo/contracts';
import { testId } from '@rondo/contracts/testing';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { teamBadges } from '../../src/@generic/constant/team-badges.constant.ts';
import { toggleKeeper } from '../../src/team/util/toggle-keeper.util.ts';
import { undo } from '../../src/team/util/undo.util.ts';
import { withChange } from '../../src/team/util/with-change.util.ts';
import { exchangeFixture } from '../@generic/util/exchange-fixture.util.ts';

it.effect('retains the editor history and drafts saved before manual keeper edits', () =>
    Effect.gen(function* () {
        const original = yield* Schema.decodeEffect(DraftStateSchema)({
            teams: [['a'], ['b']],
            colours: ['red', 'blue'],
            locks: [],
            keepers: [],
            pending: [],
            variants: [[['a'], ['b']]],
            reasons: [],
            variant: 0,
            history: [],
            joined: [],
            left: [],
            lastTap: null
        });
        const edited = withChange(toggleKeeper(original, testId.person('a')), { pending: [testId.person('c')] });
        for (const draft of [original, edited]) {
            const result = yield* exchangeFixture(DraftStateSchema, draft);
            expect(result.value).toStrictEqual(draft);
            expect(result.wire).toStrictEqual(draft);
        }
        const wire = yield* Schema.encodeEffect(DraftStateSchema)(edited);
        const restored = yield* Schema.decodeEffect(DraftStateSchema)(wire);
        expect(undo(restored).pending).toStrictEqual([]);
        expect(Object.values(BadgeColourEnum)).toStrictEqual(teamBadges.map(badge => badge.colour));
        expect(Schema.is(DraftStateSchema)({ ...edited, history: [null] })).toBe(false);
    })
);

it.effect('retains an unresolved guest and the candidate list in pasted teams', () =>
    Effect.gen(function* () {
        const member = {
            name: 'A',
            personId: null,
            candidates: [{ personId: testId.person('p'), label: 'P' }],
            guests: 1,
            hostName: null,
            isGk: false,
            isGuest: true
        };
        const paste = { revision: 1, teams: [{ colour: null, members: [member] }] };
        const result = yield* exchangeFixture(PasteSchema, paste);
        expect(result.value).toStrictEqual(paste);
        expect(result.wire).toStrictEqual(paste);
        expect(Schema.is(PasteSchema)({ revision: 1, teams: [{ colour: null, members: [{}] }] })).toBe(false);
    })
);
