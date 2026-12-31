import { ImportedPollKindEnum } from '../enum/imported-poll-kind.enum.ts';

import { comms } from './comms.constant.ts';

export const importedPollKindEnum = comms.enum('imported_poll_kind', ImportedPollKindEnum);
