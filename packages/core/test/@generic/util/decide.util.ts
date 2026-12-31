import { decideAs } from './decide-as.util.ts';

export const decide = (actionId: string, tgUserId: bigint, now = new Date('2026-12-01T10:00:00Z')) => decideAs(actionId, tgUserId, now);
