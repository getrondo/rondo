import type { GroupsFileSchema } from '@rondo/contracts';

export type KnownChatType = (typeof GroupsFileSchema.Type)['chats'][number];
