import type { TelegramMessageType } from '../type/telegram-message.type.ts';

export interface RosterContextInterface {
    readonly selfAliases: ReadonlySet<string>;
    readonly guestPatterns: readonly RegExp[];
    readonly mentions: NonNullable<TelegramMessageType['mentions']>;
}
