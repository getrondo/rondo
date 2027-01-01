import { text, jsonb } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { ingestSourceEnum } from '../constant/ingest-source-enum.constant.ts';
import { ingest } from '../constant/ingest.constant.ts';

import type { IngestRunIdType } from '@rondo/contracts';

export const ingestRun = ingest.table('run', {
    id: id().$type<IngestRunIdType>(),
    communityId: requiredRef('community_id', () => community.id),
    source: enumColumn(ingestSourceEnum, 'source').notNull(),
    fileSha256: text('file_sha256').notNull(),
    parserVersion: text('parser_version').notNull(),
    startedAt: instant('started_at').notNull().defaultNow(),
    finishedAt: instant('finished_at'),
    stats: jsonb('stats').notNull().default({})
});
