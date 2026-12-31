import { GroupsFileSchema } from '@rondo/contracts';

import type { KnownChatType } from '../type/known-chat.type.ts';

const weekdayNames = GroupsFileSchema.fields.chats.value.fields.weekdays.value.literals;

export const isUsualDay = ({ weekdays }: Pick<KnownChatType, 'weekdays'>, weekday: number): boolean =>
    weekdays.some(name => weekdayNames[weekday] === name);
