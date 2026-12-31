import { isDefined } from '@rnw-community/shared';
import * as Option from 'effect/Option';

import { postIdOf } from './post-id-of.util.ts';

import type { ChatContentInterface } from '../../export/interface/chat-content.interface.ts';
import type { TelegramMessageType, TelegramSnapshotInterface } from '@rondo/core';

const numberedMap = <Value>(map: ReadonlyMap<number, Value>, place: number): Map<number, Value> =>
    new Map([...map].map(([messageId, value]) => [postIdOf(place, messageId), value]));

const numberedPost = (place: number, message: TelegramMessageType): TelegramMessageType => ({
    ...message,
    id: postIdOf(place, message.id),
    ...(isDefined(message.replyTo) ? { replyTo: postIdOf(place, message.replyTo) } : {})
});

const numberedSnapshot = (place: number, snapshot: TelegramSnapshotInterface): TelegramSnapshotInterface => ({
    ...snapshot,
    pollIdByMessage: numberedMap(snapshot.pollIdByMessage, place)
});

export const numberPosts = (place: number, { messages, snapshot }: ChatContentInterface): ChatContentInterface => ({
    messages: messages.map(message => numberedPost(place, message)),
    snapshot: snapshot.pipe(Option.map(content => numberedSnapshot(place, content)))
});
