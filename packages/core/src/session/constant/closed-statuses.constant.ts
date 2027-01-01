import { SessionStatusEnum } from '@rondo/contracts';

export const closedStatuses = [SessionStatusEnum.PLAYED, SessionStatusEnum.CANCELLED, SessionStatusEnum.MOVED] as const;
