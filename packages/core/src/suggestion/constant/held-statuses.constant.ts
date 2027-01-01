import { SessionStatusEnum } from '@rondo/contracts';

export const heldStatuses = new Set([SessionStatusEnum.OPEN, SessionStatusEnum.FULL, SessionStatusEnum.LOCKED, SessionStatusEnum.PLAYED]);
