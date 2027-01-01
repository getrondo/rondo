import { expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { CommunityIdSchema, PersonIdSchema, SessionIdSchema, VenueIdSchema } from '../../src/index.ts';

it.effect('ids preserve legacy strings but reject swapped or untyped arguments', () =>
    Effect.gen(function* () {
        type Arguments = [typeof CommunityIdSchema.Type, typeof SessionIdSchema.Type];
        type Swapped = [typeof SessionIdSchema.Type, typeof CommunityIdSchema.Type];
        const swapped: Swapped extends Arguments ? true : false = false;
        const plain: string extends Arguments[number] | typeof PersonIdSchema.Type | typeof VenueIdSchema.Type ? true : false = false;

        expect([swapped, plain]).toEqual([false, false]);
        const ids = Schema.Tuple([CommunityIdSchema, SessionIdSchema, PersonIdSchema, VenueIdSchema]);
        const legacy = ['club', 'game', '', 'place'];
        const decoded = yield* Schema.decodeUnknownEffect(ids)(legacy);

        const encoded = yield* Schema.encodeEffect(ids)(decoded);
        expect(encoded).toEqual(legacy);
    })
);
