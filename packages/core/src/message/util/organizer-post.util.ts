import * as Option from 'effect/Option';

import type { TelegramMessageType } from '../type/telegram-message.type.ts';

interface OrganizerPost {
    readonly text: string;
    readonly sentAt: Date;
}

export const organizerPost = (message: TelegramMessageType, organizers: ReadonlySet<string>): Option.Option<OrganizerPost> =>
    Option.all({
        text: Option.fromNullishOr(message.text),
        sentAt: Option.fromNullishOr(message.sentAt),
        author: Option.fromNullishOr(message.author)
    }).pipe(
        Option.filter(({ author }) => organizers.has(author)),
        Option.map(({ text, sentAt }) => ({ text, sentAt }))
    );
