import { WinRuleEnum } from '@rondo/contracts';
import { sql } from 'drizzle-orm';
import { smallint, index, check } from 'drizzle-orm/pg-core';

import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { community } from '../../community/table/community.table.ts';
import { person } from '../../person/table/person.table.ts';
import { session } from '../../session/table/session.table.ts';
import { drawRuleEnum } from '../constant/draw-rule-enum.constant.ts';
import { play } from '../constant/play.constant.ts';
import { winRuleEnum } from '../constant/win-rule-enum.constant.ts';

export const gameRules = play.table(
    'game_rules',
    {
        sessionId: requiredRef('session_id', () => session.id).primaryKey(),
        communityId: requiredRef('community_id', () => community.id),
        teamCount: smallint('team_count'),
        fieldCount: smallint('field_count').notNull(),
        minutes: smallint('minutes').notNull(),
        goalLimit: smallint('goal_limit'),
        twoMinutes: smallint('two_minutes'),
        twoGoalLimit: smallint('two_goal_limit'),
        winRule: winRuleEnum('win_rule').notNull().default(WinRuleEnum.WINNER_STAYS),
        drawRule: drawRuleEnum('draw_rule').notNull(),
        updatedBy: ref('updated_by', () => person.id),
        updatedAt: updatedAt()
    },
    t => [
        index('game_rules_like_idx').on(t.communityId, t.teamCount, t.fieldCount, t.updatedAt),
        check(
            'game_rules_range_ck',
            sql`${t.minutes} between 1 and 600 and ${t.twoMinutes} between 1 and 600 and ${t.twoGoalLimit} between 1 and 20 and ${t.goalLimit} between 1 and 20 and ${t.fieldCount} between 1 and 2`
        )
    ]
);
