import { DraftSchema } from '@rondo/contracts';
import * as Schema from 'effect/Schema';

export const decodeTeamsDraft = Schema.decodeUnknownOption(DraftSchema.cases.teams);
