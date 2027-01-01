import { text, uniqueIndex } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { competitionKindEnum } from '../constant/competition-kind-enum.constant.ts';
import { league } from '../constant/league.constant.ts';

import type { CompetitionIdType } from '@rondo/contracts';

export const competition = league.table(
    'competition',
    {
        id: id().$type<CompetitionIdType>(),
        communityId: requiredRef('community_id', () => community.id),
        organizer: text('organizer'),
        name: text('name').notNull(),
        season: text('season'),
        kind: enumColumn(competitionKindEnum, 'kind').notNull(),
        level: text('level'),
        createdAt: createdAt()
    },
    t => [uniqueIndex('competition_name_season_uq').on(t.communityId, t.name, t.season)]
);
