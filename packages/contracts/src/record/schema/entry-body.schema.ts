import * as Schema from 'effect/Schema';

import { PersonIdSchema } from '../../person/schema/person.id-schema.ts';

import { EntryIdSchema } from './entry.id-schema.ts';
import { MatchIdSchema } from './match.id-schema.ts';

const team = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 12 }));
const goals = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 99 }));
const person = PersonIdSchema.check(Schema.isUUID());
const entry = EntryIdSchema.check(Schema.isUUID());
const matchId = MatchIdSchema.check(Schema.isUUID());
const match = { matchId, teams: Schema.Tuple([team, team]) };
const field = Schema.Literals([1, 2]);
const card = Schema.optionalKey(Schema.Literal(true));

// Team zero represents a draw
export const EntryBodySchema = Schema.Union([
    Schema.Struct({ kind: Schema.Literal('winner'), team }),
    Schema.Struct({ kind: Schema.Literal('total'), playerId: person, goals }),
    Schema.Struct({ kind: Schema.Literal('goal'), ...match, side: Schema.Literals([0, 1]), field }),
    Schema.Struct({ kind: Schema.Literal('credit'), goalId: entry, scorerId: Schema.NullOr(person), assistId: Schema.NullOr(person) }),
    Schema.Struct({ kind: Schema.Literal('score'), ...match, goals: Schema.Tuple([goals, goals]), field, card }),
    Schema.Struct({ kind: Schema.Literal('outcome'), ...match, winner: team, field }),
    Schema.Struct({ kind: Schema.Literal('reopen'), matchId }),
    Schema.Struct({ kind: Schema.Literal('leaves'), matchId, team }),
    Schema.Struct({ kind: Schema.Literal('remove'), targetId: Schema.Union([entry, matchId]) }),
    Schema.Struct({ kind: Schema.Literal('decline'), entryId: entry })
]).pipe(Schema.toTaggedUnion('kind'));
