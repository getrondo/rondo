import { uuid, text, numeric, index } from 'drizzle-orm/pg-core';

import { id } from '../../@generic/util/id.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { ingest } from '../constant/ingest.constant.ts';

import { sourceRef } from './source-ref.table.ts';

import type { SessionIdType } from '@rondo/contracts';

export const extraction = ingest.table(
    'extraction',
    {
        id: id(),
        sourceRefId: requiredRef('source_ref_id', () => sourceRef.id),
        entityType: text('entity_type').notNull(),
        entityId: uuid('entity_id').$type<SessionIdType>().notNull(),
        confidence: numeric('confidence', { precision: 3, scale: 2, mode: 'number' })
    },
    t => [index('extraction_entity_idx').on(t.entityType, t.entityId)]
);
