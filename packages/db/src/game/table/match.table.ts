import { sql } from 'drizzle-orm';
import { integer, smallint, uniqueIndex, check } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { session } from '../../session/table/session.table.ts';
import { field } from '../../venue/table/field.table.ts';
import { matchStageEnum } from '../constant/match-stage-enum.constant.ts';
import { play } from '../constant/play.constant.ts';

import { team } from './team.table.ts';

import type { MatchIdType } from '@rondo/contracts';

export const match = play.table(
    'match',
    {
        id: id().$type<MatchIdType>(),
        sessionId: requiredRef('session_id', () => session.id),
        fieldId: ref('field_id', () => field.id),
        seq: integer('seq').notNull(),
        stage: enumColumn(matchStageEnum, 'stage').notNull().default('rotation'),
        teamAId: requiredRef('team_a_id', () => team.id),
        teamBId: requiredRef('team_b_id', () => team.id),
        scoreA: smallint('score_a'),
        scoreB: smallint('score_b'),
        startedAt: instant('started_at'),
        endedAt: instant('ended_at')
    },
    t => [uniqueIndex('match_session_seq_uq').on(t.sessionId, t.seq), check('match_distinct_teams_ck', sql`${t.teamAId} <> ${t.teamBId}`)]
);
