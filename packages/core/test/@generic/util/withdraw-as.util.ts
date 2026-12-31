import { answerAs } from './answer-as.util.ts';

export const withdrawAs = (actionId: string, tgUserId: bigint, now?: Date) => answerAs(actionId, tgUserId, { confirm: false, now });
