import * as Schema from 'effect/Schema';

import { EntryBodySchema } from '../record/entry-body.model';
import { drawRules } from '../record/interface/game-rules.interface';

export const mostEntriesAtOnce = 200;

export const BoardViewSchema = Schema.Struct({
    title: Schema.String,
    me: Schema.String,
    isAdmin: Schema.Boolean,
    teams: Schema.Array(Schema.Struct({ ordinal: Schema.Int, badge: Schema.String, name: Schema.String })),
    players: Schema.Array(Schema.Struct({ personId: Schema.String, name: Schema.String, team: Schema.NullOr(Schema.Int) })),
    rules: Schema.Struct({
        minutes: Schema.Int,
        goalLimit: Schema.NullOr(Schema.Int),
        drawRule: Schema.Literals(drawRules),
        fieldCount: Schema.Int
    }),
    entries: Schema.Array(Schema.Struct({ id: Schema.String, by: Schema.String, isAdmin: Schema.Boolean, body: EntryBodySchema }))
});

export type BoardView = typeof BoardViewSchema.Type;

export const PhoneEntrySchema = Schema.Struct({
    id: Schema.String.check(Schema.isUUID()),
    happenedAt: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 8_000_000_000_000 })),
    body: EntryBodySchema
});

export type PhoneEntry = typeof PhoneEntrySchema.Type;

export const BoardRequestSchema = Schema.Struct({
    initData: Schema.String.check(Schema.isMaxLength(8192)),
    gameId: Schema.String.check(Schema.isMaxLength(64)),
    // What the phone already shows, so that an unchanged board is not sent over a weak network
    mark: Schema.NullOr(Schema.String),
    entries: Schema.Array(PhoneEntrySchema).check(Schema.isMaxLength(mostEntriesAtOnce))
});

export const BoardAnswerSchema = Schema.Struct({ mark: Schema.String, board: Schema.NullOr(BoardViewSchema) });

export type BoardAnswer = typeof BoardAnswerSchema.Type;
