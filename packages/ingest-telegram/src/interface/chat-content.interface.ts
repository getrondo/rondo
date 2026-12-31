import type { TelegramMessageType, TelegramSnapshotInterface } from '@rondo/core';
import type * as Option from 'effect/Option';

export interface ChatContent {
    readonly messages: readonly TelegramMessageType[];
    readonly snapshot: Option.Option<TelegramSnapshotInterface>;
}
