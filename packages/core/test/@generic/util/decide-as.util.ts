import { answerAs } from './answer-as.util.ts';

export const decideAs = (actionId: string, tgUserId: bigint, now?: Date) => answerAs(actionId, tgUserId, { confirm: true, now });
