import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';

import { LocaleEnum } from '../../@generic/enum/locale.enum.ts';
import { PersonIdSchema } from '../../person/schema/person.id-schema.ts';
import { EntryBodySchema } from '../../record/schema/entry-body.schema.ts';
import { EntryIdSchema } from '../../record/schema/entry.id-schema.ts';
import { DrawRuleEnum } from '../../session/enum/draw-rule.enum.ts';
import { WinRuleEnum } from '../../session/enum/win-rule.enum.ts';

const happenedAt = Schema.optionalKey(Schema.Int);
const entry = Schema.Struct({ id: EntryIdSchema, by: PersonIdSchema, isAdmin: Schema.Boolean, happenedAt, body: EntryBodySchema });

export const BoardViewSchema = Schema.Struct({
    locale: Schema.optionalKey(Schema.Enum(LocaleEnum)),
    title: Schema.String,
    me: PersonIdSchema,
    isAdmin: Schema.Boolean,
    teams: Schema.Array(Schema.Struct({ ordinal: Schema.Int, badge: Schema.String, name: Schema.String })),
    players: Schema.Array(Schema.Struct({ personId: PersonIdSchema, name: Schema.String, team: Schema.NullOr(Schema.Int) })),
    rules: Schema.Struct({
        minutes: Schema.Int,
        goalLimit: Schema.NullOr(Schema.Int),
        drawRule: Schema.Enum(DrawRuleEnum),
        winRule: Schema.Enum(WinRuleEnum).pipe(Schema.withDecodingDefaultKey(Effect.succeed(WinRuleEnum.WINNER_STAYS))),
        fieldCount: Schema.Int
    }),
    entries: Schema.Array(entry)
});
