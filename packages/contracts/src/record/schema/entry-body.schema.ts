import * as Schema from 'effect/Schema';

const team = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 12 }));
const goals = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 99 }));
const uuid = Schema.String.check(Schema.isUUID());
const match = { matchId: uuid, teams: Schema.Tuple([team, team]) };
const field = Schema.Literals([1, 2]);

// Team zero represents a draw
export const EntryBodySchema = Schema.Union([
    Schema.Struct({ kind: Schema.Literal('winner'), team }),
    Schema.Struct({ kind: Schema.Literal('total'), playerId: uuid, goals }),
    Schema.Struct({ kind: Schema.Literal('goal'), ...match, side: Schema.Literals([0, 1]), field }),
    Schema.Struct({ kind: Schema.Literal('credit'), goalId: uuid, scorerId: Schema.NullOr(uuid), assistId: Schema.NullOr(uuid) }),
    Schema.Struct({ kind: Schema.Literal('score'), ...match, goals: Schema.Tuple([goals, goals]), field }),
    Schema.Struct({ kind: Schema.Literal('reopen'), matchId: uuid }),
    Schema.Struct({ kind: Schema.Literal('leaves'), matchId: uuid, team }),
    Schema.Struct({ kind: Schema.Literal('remove'), targetId: uuid }),
    Schema.Struct({ kind: Schema.Literal('decline'), entryId: uuid })
]).pipe(Schema.toTaggedUnion('kind'));
