import { SessionKindEnum } from '../enum/session-kind.enum.ts';

import { scheduling } from './scheduling.constant.ts';

export const sessionKindEnum = scheduling.enum('session_kind', SessionKindEnum);
