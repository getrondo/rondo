import { RecordSourceEnum } from '../enum/record-source.enum.ts';

import { identity } from './identity.constant.ts';

export const recordSourceEnum = identity.enum('record_source', RecordSourceEnum);
