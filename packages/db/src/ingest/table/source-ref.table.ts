import { sql } from 'drizzle-orm';
import { bigint, uniqueIndex } from 'drizzle-orm/pg-core';

import { enumColumn } from '../../@generic/util/enum-column.util.ts';
import { id } from '../../@generic/util/id.util.ts';
import { instant } from '../../@generic/util/instant.util.ts';
import { requiredRef } from '../../@generic/util/required-ref.util.ts';
import { community } from '../../community/table/community.table.ts';
import { ingest } from '../constant/ingest.constant.ts';
import { sourceRefKindEnum } from '../constant/source-ref-kind-enum.constant.ts';

import { ingestRun } from './ingest-run.table.ts';

import type { SourceRefIdType } from '@rondo/contracts';

export const sourceRef = ingest.table(
    'source_ref',
    {
        id: id().$type<SourceRefIdType>(),
        runId: requiredRef('run_id', () => ingestRun.id),
        communityId: requiredRef('community_id', () => community.id),
        chatId: bigint('chat_id', { mode: 'number' }),
        messageId: bigint('message_id', { mode: 'number' }).notNull(),
        sentAt: instant('sent_at').notNull(),
        kind: enumColumn(sourceRefKindEnum, 'kind').notNull()
    },
    t => [uniqueIndex('source_ref_message_kind_uq').on(t.communityId, sql`coalesce(${t.chatId}, 0)`, t.messageId, t.kind)]
);
