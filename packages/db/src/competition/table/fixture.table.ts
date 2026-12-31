import { text, boolean, smallint, index } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { recordSourceEnum } from '../../person/constant/record-source-enum.constant.ts';
import { venue } from '../../venue/table/venue.table.ts';
import { fixtureStatusEnum } from '../constant/fixture-status-enum.constant.ts';
import { league } from '../constant/league.constant.ts';

import { competition } from './competition.table.ts';
import { opponent } from './opponent.table.ts';
import { squad } from './squad.table.ts';

export const fixture = league.table(
    'fixture',
    {
        id: id(),
        competitionId: ref('competition_id').references(() => competition.id, { onDelete: 'set null' }),
        squadId: ref('squad_id').references(() => squad.id, { onDelete: 'set null' }),
        opponentId: requiredRef('opponent_id', () => opponent.id, 'restrict'),
        venueId: ref('venue_id').references(() => venue.id, { onDelete: 'set null' }),
        kickoffAt: instant('kickoff_at'),
        playedOn: text('played_on'),
        home: boolean('home'),
        stage: text('stage'),
        goalsFor: smallint('goals_for'),
        goalsAgainst: smallint('goals_against'),
        penaltiesFor: smallint('penalties_for'),
        penaltiesAgainst: smallint('penalties_against'),
        status: enumColumn(fixtureStatusEnum, 'status').notNull().default('scheduled'),
        source: enumColumn(recordSourceEnum, 'source').notNull().default('bot'),
        createdAt: createdAt()
    },
    t => [index('fixture_squad_idx').on(t.squadId, t.kickoffAt)]
);
