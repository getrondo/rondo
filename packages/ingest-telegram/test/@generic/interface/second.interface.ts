import type { TelegramMessageType } from '@rondo/core';

export interface SecondInterface {
    readonly messages: readonly TelegramMessageType[];
    readonly pollIds: ReadonlyMap<number, string>;
    readonly votersOf?: (index: number) => readonly number[];
    readonly chatId?: number;
}
