import type { TelegramUpdateType } from './telegram-update.type.ts';

export type MessageType = Extract<TelegramUpdateType, { readonly message: unknown }>['message'];
