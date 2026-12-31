import { SourceRefKindEnum } from '../enum/source-ref-kind.enum.ts';

import { ingest } from './ingest.constant.ts';

export const sourceRefKindEnum = ingest.enum('source_ref_kind', SourceRefKindEnum);
