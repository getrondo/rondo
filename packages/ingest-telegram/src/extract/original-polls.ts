import { isDefined } from '@rnw-community/shared';
import { chatRules } from '@rondo/core/extract/chat-rules';
import { extractPoll, makeVenueMatcher } from '@rondo/core/extract/extract-poll';
import * as Option from 'effect/Option';

import type { ChatContent } from '../interface/chat-content.interface';
import type { CommunitySettingsSchema } from '@rondo/contracts';
import type { PollFact } from '@rondo/core/extract/fact.model';

interface OriginalPoll {
    readonly place: number;
    readonly fact: Option.Option<PollFact>;
}

// Polls first posted in another chat: its post and rules decide the day and whether it is a game, also for later copies
export const originalPolls = (
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
    chats: readonly ChatContent[]
): ReadonlyMap<string, OriginalPoll> => {
    const venueOf = makeVenueMatcher(config);
    const posts = chats.flatMap(({ messages, snapshot }, place) =>
        messages.flatMap(message => {
            const pollId = snapshot.pipe(Option.flatMapNullishOr(({ pollIdByMessage }) => pollIdByMessage.get(message.id)));

            return Option.isSome(pollId) && isDefined(message.poll) && isDefined(message.sentAt)
                ? [{ pollId: pollId.value, message, place, sentAt: message.sentAt.getTime() }]
                : [];
        })
    );
    const first = new Map(
        posts.toSorted((left, right) => right.sentAt - left.sentAt || right.place - left.place).map(post => [post.pollId, post])
    );

    return new Map(
        [...first].flatMap(([pollId, { place, message }]) => {
            const chat = config.otherChats?.[place - 1];

            return isDefined(chat)
                ? [
                      [
                          pollId,
                          {
                              place,
                              fact: Option.fromNullishOr(extractPoll(message, config, venueOf)).pipe(
                                  Option.filter(fact => chatRules(config, chat).kindOf(fact) === 'regular')
                              )
                          }
                      ] as const
                  ]
                : [];
        })
    );
};
