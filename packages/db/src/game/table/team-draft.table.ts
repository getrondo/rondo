import { integer, jsonb, uuid } from 'drizzle-orm/pg-core';

import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { updatedAt } from '../../@generic/util/updated-at.util.ts';
import { community } from '../../community/table/community.table.ts';
import { person } from '../../person/table/person.table.ts';
import { session } from '../../session/table/session.table.ts';
import { play } from '../constant/play.constant.ts';

export const teamDraft = play.table('team_draft', {
    sessionId: requiredRef('session_id', () => session.id).primaryKey(),
    communityId: requiredRef('community_id', () => community.id),
    version: integer('version').notNull().default(1),
    state: jsonb('state').notNull(),
    proposedAt: instant('proposed_at'),
    changedAt: instant('changed_at'),
    notifiedAt: instant('notified_at'),
    publishedAt: instant('published_at'),
    publishToken: uuid('publish_token'),
    publishAt: instant('publish_at'),
    updatedBy: ref('updated_by', () => person.id),
    updatedAt: updatedAt()
});
