import * as Schema from 'effect/Schema';

const team = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 12 }));
const goals = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 99 }));
const uuid = Schema.String.check(Schema.isUUID());
const field = Schema.Literals([1, 2]);

// Team 0 means a draw. A match exists as soon as an entry names it
export const EntryBodySchema = Schema.Union([
    Schema.Struct({ kind: Schema.Literal('winner'), team }),
    Schema.Struct({ kind: Schema.Literal('total'), playerId: uuid, goals }),
    Schema.Struct({
        kind: Schema.Literal('goal'),
        matchId: uuid,
        teams: Schema.Tuple([team, team]),
        side: Schema.Literals([0, 1]),
        field
    }),
    Schema.Struct({ kind: Schema.Literal('credit'), goalId: uuid, scorerId: Schema.NullOr(uuid), assistId: Schema.NullOr(uuid) }),
    Schema.Struct({
        kind: Schema.Literal('score'),
        matchId: uuid,
        teams: Schema.Tuple([team, team]),
        goals: Schema.Tuple([goals, goals]),
        field
    }),
    Schema.Struct({ kind: Schema.Literal('reopen'), matchId: uuid }),
    Schema.Struct({ kind: Schema.Literal('leaves'), matchId: uuid, team }),
    Schema.Struct({ kind: Schema.Literal('remove'), targetId: uuid }),
    // Ends a change that waits: taken back by who asked, or declined by another player
    Schema.Struct({ kind: Schema.Literal('decline'), entryId: uuid })
]);
