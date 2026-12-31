import type { SessionStatusEnum } from '@rondo/contracts';

export const closedStatuses = ['played', 'cancelled', 'moved'] as const satisfies readonly `${SessionStatusEnum}`[];
