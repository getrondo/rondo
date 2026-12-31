import type { TelegramUpdateType } from './telegram-update.type.ts';

export type ChatMemberUpdatedType = Extract<TelegramUpdateType, { readonly chat_member: unknown }>['chat_member'];
