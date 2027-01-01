import { RecordSourceEnum } from '@rondo/contracts';

import { identity } from './identity.constant.ts';

export const recordSourceEnum = identity.enum('record_source', RecordSourceEnum);
