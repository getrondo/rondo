import { sql } from 'drizzle-orm';
import { smallint, index, check } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { community } from '../../community/table/community.table.ts';
import { person } from '../../person/table/person.table.ts';
import { session } from '../../session/table/session.table.ts';
import { drawRuleEnum } from '../constant/draw-rule-enum.constant.ts';
import { play } from '../constant/play.constant.ts';

export const gameRules = play.table(
    'game_rules',
    {
        sessionId: ref('session_id')
            .primaryKey()
            .references(() => session.id, { onDelete: 'cascade' }),
        communityId: requiredRef('community_id', () => community.id),
        teamCount: smallint('team_count').notNull(),
        fieldCount: smallint('field_count').notNull(),
        minutes: smallint('minutes').notNull(),
        goalLimit: smallint('goal_limit'),
        drawRule: enumColumn(drawRuleEnum, 'draw_rule').notNull(),
        updatedBy: ref('updated_by').references(() => person.id, { onDelete: 'set null' }),
        updatedAt: updatedAt()
    },
    t => [
        index('game_rules_like_idx').on(t.communityId, t.teamCount, t.fieldCount, t.updatedAt),
        check(
            'game_rules_range_ck',
            sql`${t.minutes} between 1 and 90 and ${t.goalLimit} between 1 and 20 and ${t.fieldCount} between 1 and 2`
        )
    ]
);
