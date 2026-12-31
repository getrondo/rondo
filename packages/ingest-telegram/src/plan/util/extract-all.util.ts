import { isDefined } from '@rnw-community/shared';
import {
    type TelegramMessageType,
    type AuthorFactInterface,
    type AccountFactInterface,
    type GuestRequestFactInterface,
    type PollFactInterface,
    type PollPostFactInterface,
    isReservePoll,
    type ExtractedFactsInterface,
    makeVenueMatcher,
    makeFixtureExtractor,
    extractPoll,
    extractLineup,
    extractPrice,
    extractCancellation
} from '@rondo/core';
import * as Option from 'effect/Option';

import type { originalPolls } from './original-polls.util.ts';
import type { CommunitySettingsSchema } from '@rondo/contracts';

const collectAuthors = (messages: readonly TelegramMessageType[]): AuthorFactInterface[] => {
    const authors = new Map<string, AuthorFactInterface>();

    for (const { author, sentAt } of messages) {
        if (!isDefined(author) || !isDefined(sentAt)) {
            continue;
        }

        const current = authors.get(author);

        authors.set(
            author,
            isDefined(current)
                ? { ...current, messageCount: current.messageCount + 1, lastSeenAt: sentAt }
                : { displayName: author, messageCount: 1, firstSeenAt: sentAt, lastSeenAt: sentAt }
        );
    }

    return [...authors.values()];
};

const collectAccounts = (messages: readonly TelegramMessageType[]): AccountFactInterface[] => {
    const accounts = new Map<number, AccountFactInterface>();

    for (const { author, authorId, mentions, sentAt } of messages) {
        if (!isDefined(sentAt)) {
            continue;
        }

        const seen = [
            ...(isDefined(authorId) ? [{ userId: authorId, displayName: author ?? '' }] : []),
            ...(mentions ?? []).flatMap(({ userId, text }) => (isDefined(userId) ? [{ userId, displayName: text }] : []))
        ];

        for (const { userId, displayName } of seen) {
            const current = accounts.get(userId);
            accounts.set(
                userId,
                isDefined(current) ? { ...current, lastSeenAt: sentAt } : { userId, displayName, firstSeenAt: sentAt, lastSeenAt: sentAt }
            );
        }
    }

    return [...accounts.values()];
};

const guestRequest = /^\+ ?([1-9])(?!\d)/u;

const guestRequestMaxLength = 40;

const collectGuestRequests = (messages: readonly TelegramMessageType[]): GuestRequestFactInterface[] =>
    messages.flatMap(({ id, authorId, text, replyTo }) => {
        const trimmed = (text ?? '').trim();
        const guests = Number(guestRequest.exec(trimmed)?.[1] ?? 0);

        return guests === 0 || trimmed.length > guestRequestMaxLength || !isDefined(authorId)
            ? []
            : [{ messageId: id, userId: authorId, replyTo, guests }];
    });

interface ExtractOptions {
    readonly isGamePost?: (messageId: number) => boolean;
    readonly pollIdByMessage?: ReadonlyMap<number, string>;
    readonly originals?: ReturnType<typeof originalPolls>;
}

const asFirstPost = (
    polls: readonly PollFactInterface[],
    pollIdByMessage: ReadonlyMap<number, string>,
    originals: ReturnType<typeof originalPolls>
): PollFactInterface[] => {
    const firstById = new Map<string, PollFactInterface>();

    return polls.flatMap(poll => {
        const pollId = pollIdByMessage.get(poll.messageId) ?? `message ${poll.messageId}`;
        const first = firstById.get(pollId) ?? poll;
        const original = originals.get(pollId)?.fact ?? Option.fromNullishOr(first);
        firstById.set(pollId, first);

        return Option.match(original, {
            onNone: () => [],
            onSome: fact => [{ ...fact, messageId: poll.messageId, yesVoters: poll.yesVoters, postedAt: first.postedAt }]
        });
    });
};

const pollPostOf = ({ id, poll, sentAt }: TelegramMessageType): PollPostFactInterface[] =>
    isDefined(poll) && isDefined(sentAt)
        ? [{ messageId: id, postedAt: sentAt, answers: poll.answers.length, isReserve: isReservePoll(poll) }]
        : [];

export const extractAll = (
    messages: readonly TelegramMessageType[],
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
    { isGamePost, pollIdByMessage, originals }: ExtractOptions = {}
): ExtractedFactsInterface => {
    const organizers = new Set(config.organizers);
    const venueOf = makeVenueMatcher(config);
    const fixtureOf = makeFixtureExtractor(config, organizers);
    const own = messages.filter(message => message.kind === 'message');
    const gamePosts = own.filter(message => isGamePost?.(message.id) !== false);
    const polls = gamePosts.map(message => extractPoll(message, config, venueOf)).filter(fact => isDefined(fact));

    return {
        polls: asFirstPost(polls, pollIdByMessage ?? new Map(), originals ?? new Map()),
        lineups: gamePosts.map(message => extractLineup(message, config, venueOf)).filter(fact => isDefined(fact)),
        prices: own.map(message => extractPrice(message, config, { organizers, venueOf })).filter(fact => isDefined(fact)),
        cancellations: gamePosts
            .map(message => extractCancellation(message, config, { organizers, venueOf }))
            .filter(fact => isDefined(fact)),
        fixtures: own.flatMap(message => fixtureOf(message)),
        authors: collectAuthors(own),
        accounts: collectAccounts(own),
        guestRequests: collectGuestRequests(gamePosts),
        pollPosts: own.flatMap(message => pollPostOf(message))
    };
};
