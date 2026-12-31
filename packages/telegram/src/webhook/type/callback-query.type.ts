import type { TelegramUpdateType } from './telegram-update.type.ts';

export type CallbackQueryType = Extract<TelegramUpdateType, { readonly callback_query: unknown }>['callback_query'];
