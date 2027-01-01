import * as Schema from 'effect/Schema';

import { EntryBodySchema } from '../../record/schema/entry-body.schema.ts';
import { EntryIdSchema } from '../../record/schema/entry.id-schema.ts';
import { mostEntriesAtOnce } from '../constant/most-entries-at-once.constant.ts';

const tap = Schema.Struct({
    id: EntryIdSchema.check(Schema.isUUID()),
    happenedAt: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 8_000_000_000_000 })),
    body: EntryBodySchema
});

export const BoardRequestSchema = Schema.Struct({
    initData: Schema.String.check(Schema.isMaxLength(8192)),
    gameId: Schema.String.check(Schema.isMaxLength(64)),
    mark: Schema.NullOr(Schema.String),
    supportsOutcomes: Schema.optionalKey(Schema.Boolean),
    entries: Schema.Array(tap).check(Schema.isMaxLength(mostEntriesAtOnce))
});
