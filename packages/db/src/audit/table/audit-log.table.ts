import { text, jsonb, index } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { ref } from '../../@generic/util/ref.util.ts';
import { person } from '../../person/table/person.table.ts';
import { actorKindEnum } from '../constant/actor-kind-enum.constant.ts';
import { audit } from '../constant/audit.constant.ts';

export const auditLog = audit.table(
    'log',
    {
        id: id(),
        at: instant('at').notNull().defaultNow(),
        actorPersonId: ref('actor_person_id').references(() => person.id, { onDelete: 'set null' }),
        actorKind: enumColumn(actorKindEnum, 'actor_kind').notNull(),
        communityId: ref('community_id'),
        action: text('action').notNull(),
        entityType: text('entity_type').notNull(),
        entityId: text('entity_id').notNull(),
        diff: jsonb('diff')
    },
    t => [index('audit_log_entity_idx').on(t.entityType, t.entityId), index('audit_log_at_idx').on(t.at)]
);
