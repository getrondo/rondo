import { IngestSourceEnum } from '../enum/ingest-source.enum.ts';

import { ingest } from './ingest.constant.ts';

export const ingestSourceEnum = ingest.enum('ingest_source', IngestSourceEnum);
