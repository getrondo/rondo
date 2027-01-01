import { smallint, text, doublePrecision, uniqueIndex } from 'drizzle-orm/pg-core';

import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { session } from '../../session/table/session.table.ts';
import { play } from '../constant/play.constant.ts';

import { teamColor } from './team-color.table.ts';

import type { TeamIdType } from '@rondo/contracts';

export const team = play.table(
    'team',
    {
        id: id().$type<TeamIdType>(),
        sessionId: requiredRef('session_id', () => session.id),
        colorId: ref('color_id', () => teamColor.id),
        ordinal: smallint('ordinal').notNull(),
        label: text('label'),
        predictedStrength: doublePrecision('predicted_strength'),
        publishedAt: instant('published_at'),
        rank: smallint('rank')
    },
    t => [uniqueIndex('team_session_ordinal_uq').on(t.sessionId, t.ordinal)]
);
