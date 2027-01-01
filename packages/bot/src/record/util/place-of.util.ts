import type { PostTargetType } from '../type/post-target.type.ts';

// The approval counts for the group and topic on the button
export const placeOf = ({ chatId, topicId }: PostTargetType): string => `${chatId}_${topicId ?? 0}`;
