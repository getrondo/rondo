import { type SessionIdType, RecordSourceEnum, SessionStatusEnum } from '@rondo/contracts';
import { sql } from 'drizzle-orm';
import { boolean, uuid, date, smallint, text, numeric, index, check } from 'drizzle-orm/pg-core';

import { createdAt } from '../../@generic/util/created-at.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { activity } from '../../community/table/activity.table.ts';
import { community } from '../../community/table/community.table.ts';
import { recordSourceEnum } from '../../person/constant/record-source-enum.constant.ts';
import { venue } from '../../venue/table/venue.table.ts';
import { cancelReasonEnum } from '../constant/cancel-reason-enum.constant.ts';
import { scheduling } from '../constant/scheduling.constant.ts';
import { sessionKindEnum } from '../constant/session-kind-enum.constant.ts';
import { sessionReviewEnum } from '../constant/session-review-enum.constant.ts';
import { sessionStatusEnum } from '../constant/session-status-enum.constant.ts';
import { SessionKindEnum } from '../enum/session-kind.enum.ts';

import { series } from './series.table.ts';

export const session = scheduling.table(
    'session',
    {
        id: id().$type<SessionIdType>(),
        communityId: requiredRef('community_id', () => community.id),
        activityId: requiredRef('activity_id', () => activity.id, 'restrict'),
        seriesId: ref('series_id', () => series.id),
        venueId: ref('venue_id', () => venue.id),
        kind: sessionKindEnum('kind').notNull().default(SessionKindEnum.CASUAL),
        localDate: date('local_date', { mode: 'string' }).notNull(),
        startsAt: instant('starts_at').notNull(),
        endsAt: instant('ends_at'),
        status: sessionStatusEnum('status').notNull().default(SessionStatusEnum.DRAFT),
        customCapacity: boolean('custom_capacity').notNull().default(false),
        capacityMin: smallint('capacity_min'),
        capacityMax: smallint('capacity_max'),
        gkSlots: smallint('gk_slots').notNull().default(0),
        fieldsPlanned: smallint('fields_planned'),
        format: text('format'),
        signupOpensAt: instant('signup_opens_at'),
        cancelCutoffAt: instant('cancel_cutoff_at'),
        cancelReason: cancelReasonEnum('cancel_reason'),
        reviewReason: sessionReviewEnum('review_reason'),
        movedToSessionId: uuid('moved_to_session_id').$type<SessionIdType>(),
        title: text('title'),
        source: recordSourceEnum('source').notNull().default(RecordSourceEnum.BOT),
        confidence: numeric('confidence', { precision: 3, scale: 2, mode: 'number' }),
        createdAt: createdAt(),
        updatedAt: updatedAt()
    },
    t => [
        index('session_community_date_idx').on(t.communityId, t.localDate),
        index('session_venue_idx').on(t.venueId),
        check('session_moved_ck', sql`(${t.movedToSessionId} is null) or (${t.status} = 'moved')`),
        check('session_capacity_ck', sql`${t.capacityMin} is null or ${t.capacityMax} is null or ${t.capacityMin} <= ${t.capacityMax}`),
        check('session_time_ck', sql`${t.endsAt} is null or ${t.endsAt} > ${t.startsAt}`)
    ]
);
