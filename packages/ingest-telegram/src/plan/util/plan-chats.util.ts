import { isDefined, isNotEmptyArray } from '@rnw-community/shared';
import { type CommunitySettingsSchema, SessionStatusEnum } from '@rondo/contracts';
import {
    chatRules,
    separateGamesMinutes,
    type AccountFactInterface,
    type TelegramSnapshotInterface,
    type ExtractedFactsInterface,
    type PollFactInterface
} from '@rondo/core';
import * as Option from 'effect/Option';

import { mergeUsers } from '../../export/util/merge-users.util.ts';

import { assemblePlan } from './assemble-plan.util.ts';
import { extractAll } from './extract-all.util.ts';
import { originalPolls } from './original-polls.util.ts';
import { sourceOf } from './source-of.util.ts';

import type { ChatContentInterface } from '../../export/interface/chat-content.interface.ts';
import type { ImportPlanInterface } from '../interface/import-plan.interface.ts';
import type { PlannedSessionInterface } from '../interface/planned-session.interface.ts';

interface ForwardedGame {
    readonly key: string;
    readonly isReserve: boolean;
}

const minutesOf = (time: string): number => {
    const [hour = 0, minute = 0] = time.split(':').map(Number);

    return hour * 60 + minute;
};

type Timed = Pick<PlannedSessionInterface, 'statedTimes'>;

const isOtherGame = (main: Timed, other: Timed): boolean =>
    isNotEmptyArray(main.statedTimes) &&
    isNotEmptyArray(other.statedTimes) &&
    main.statedTimes.every(left => other.statedTimes.every(right => Math.abs(minutesOf(left) - minutesOf(right)) >= separateGamesMinutes));

interface OtherChat {
    readonly chat: NonNullable<Chats['config']['otherChats']>[number];
    readonly pollIdByMessage: ReadonlyMap<number, string>;
    readonly gameOfPoll: ReadonlyMap<string, ForwardedGame | null>;
}

const extractOtherChat = (
    messages: ChatContentInterface['messages'],
    config: Chats['config'],
    { chat, pollIdByMessage, gameOfPoll }: OtherChat
) => {
    const { kindOf } = chatRules(config, chat);
    const { polls, ...facts } = extractAll(messages, config, { pollIdByMessage });
    const own = polls.filter(({ messageId }) => !gameOfPoll.has(pollIdByMessage.get(messageId) ?? ''));
    const forwarded = facts.pollPosts.flatMap(({ messageId }) => {
        const game = gameOfPoll.get(pollIdByMessage.get(messageId) ?? '');

        return isDefined(game) ? [{ ...game, messageId }] : [];
    });
    const regular = own.filter(poll => kindOf(poll) === 'regular');
    const lineups = facts.lineups.filter(lineup => kindOf(lineup) === 'regular');
    const ownDates = new Set(
        [...regular.filter(({ isGame, isDateChoice }) => isGame && !isDateChoice), ...lineups].map(({ localDate }) => localDate)
    );

    return {
        facts: {
            ...facts,
            polls: regular.map(poll =>
                Object.assign(poll, {
                    isGame: poll.isGame && !poll.isDateChoice,
                    joinDates: poll.joinDates.filter(date => ownDates.has(date))
                })
            ),
            lineups,
            cancellations: facts.cancellations.filter(cancellation => kindOf(cancellation) === 'regular'),
            prices: [],
            fixtures: [],
            authors: []
        } satisfies ExtractedFactsInterface,
        forwarded,
        review: [...own.filter(({ isGame }) => isGame), ...facts.lineups]
            .filter(fact => kindOf(fact) === 'unclear')
            .map(({ messageId, localDate }) => ({ messageId, localDate }))
    };
};

const withOtherChat = (main: PlannedSessionInterface, other: PlannedSessionInterface): PlannedSessionInterface => ({
    ...main,
    ...(isDefined(main.lineup) || !isDefined(other.lineup) || main.status === SessionStatusEnum.CANCELLED
        ? {}
        : { lineup: other.lineup, status: SessionStatusEnum.PLAYED as const }),
    statedTimes: [...main.statedTimes, ...other.statedTimes],
    pollMessageIds: [...main.pollMessageIds, ...other.pollMessageIds],
    reservePollMessageIds: [...main.reservePollMessageIds, ...other.reservePollMessageIds]
});

const mergeAccounts = (accounts: readonly AccountFactInterface[]): AccountFactInterface[] => {
    const merged = new Map<number, AccountFactInterface>();

    for (const account of accounts) {
        const known = merged.get(account.userId) ?? account;
        merged.set(account.userId, {
            ...known,
            firstSeenAt: new Date(Math.min(known.firstSeenAt.getTime(), account.firstSeenAt.getTime())),
            lastSeenAt: new Date(Math.max(known.lastSeenAt.getTime(), account.lastSeenAt.getTime()))
        });
    }

    return [...merged.values()];
};

interface OtherPlan {
    readonly forwarded: ReturnType<typeof extractOtherChat>['forwarded'];
    readonly plan: ImportPlanInterface;
    readonly ownGameDates: readonly string[];
}

const withForwards = (planned: PlannedSessionInterface, forwarded: OtherPlan['forwarded']): PlannedSessionInterface => {
    const ofGame = forwarded.filter(({ key }) => key === planned.key);
    const idsOf = (isReserve: boolean): number[] => ofGame.filter(post => post.isReserve === isReserve).map(({ messageId }) => messageId);

    return {
        ...planned,
        pollMessageIds: [...planned.pollMessageIds, ...idsOf(false)],
        reservePollMessageIds: [...planned.reservePollMessageIds, ...idsOf(true)]
    };
};

// One day and time is one game, and the main chat describes it. A squad without a poll in its chat stays out of a main game
const mergePlans = (main: ImportPlanInterface, { plan: other, forwarded, ownGameDates }: OtherPlan) => {
    const sessions = new Map(main.sessions.map(planned => [planned.key, withForwards(planned, forwarded)]));
    const unattached: PlannedSessionInterface[] = [];

    for (const planned of other.sessions) {
        const sameDay = main.sessions.filter(({ localDate, sport }) => localDate === planned.localDate && sport === planned.sport);
        const isPolled = isNotEmptyArray(planned.pollMessageIds);
        const game = sameDay.find(
            candidate =>
                !isOtherGame(candidate, planned) &&
                !(isPolled && ownGameDates.includes(planned.localDate) && candidate.localTime !== planned.localTime) &&
                (isPolled || forwarded.some(({ key }) => key === candidate.key))
        );

        if (isDefined(game)) {
            sessions.set(game.key, withOtherChat(sessions.get(game.key) ?? game, planned));
        } else if (isPolled || !isNotEmptyArray(sameDay)) {
            const key = isNotEmptyArray(sameDay) ? `${planned.key}|${planned.localTime}` : planned.key;
            sessions.set(key, { ...planned, key });
        } else {
            unattached.push(planned);
        }
    }

    const merged = [...sessions.values()].toSorted((left, right) => (left.key < right.key ? -1 : 1));
    const usedPosts = new Set(merged.flatMap(planned => [...planned.pollMessageIds, ...planned.reservePollMessageIds]));

    return {
        ...main,
        sessions: merged,
        unattached,
        facts: {
            ...main.facts,
            polls: [...main.facts.polls, ...other.facts.polls],
            lineups: [...main.facts.lineups, ...other.facts.lineups],
            cancellations: [...main.facts.cancellations, ...other.facts.cancellations],
            accounts: mergeAccounts([...main.facts.accounts, ...other.facts.accounts]),
            guestRequests: [...main.facts.guestRequests, ...other.facts.guestRequests],
            pollPosts: [...main.facts.pollPosts, ...other.facts.pollPosts.filter(({ messageId }) => usedPosts.has(messageId))]
        }
    };
};

// A forward belongs to the game of its first post, whatever the forwarded text would mean on its own day
const gameOfPolls = (
    pollIdByMessage: ReadonlyMap<number, string>,
    { sessions }: ImportPlanInterface,
    isOriginalHere: (pollId: string) => boolean
): ReadonlyMap<string, ForwardedGame | null> => {
    const games = new Map<string, ForwardedGame | null>(
        [...pollIdByMessage.values()].filter(pollId => !isOriginalHere(pollId)).map(pollId => [pollId, null])
    );

    for (const { key, pollMessageIds, reservePollMessageIds } of sessions) {
        for (const messageId of [...reservePollMessageIds, ...pollMessageIds]) {
            const pollId = pollIdByMessage.get(messageId);

            if (isDefined(pollId)) {
                games.set(pollId, { key, isReserve: reservePollMessageIds.includes(messageId) });
            }
        }
    }

    return games;
};

interface Chats {
    readonly config: typeof CommunitySettingsSchema.fields.ingest.schema.Type;
    readonly main: ChatContentInterface;
    readonly others: readonly ChatContentInterface[];
    readonly asOf: string;
}

const mergeSnapshots = (
    main: TelegramSnapshotInterface,
    other: TelegramSnapshotInterface,
    isOriginal: (pollId: string) => boolean
): TelegramSnapshotInterface => {
    const voted = new Set(main.votes.map(({ pollId }) => pollId));
    const known = new Set([...main.pollIdByMessage.values()].filter(pollId => voted.has(pollId) || !isOriginal(pollId)));

    return {
        ...main,
        users: mergeUsers([...main.users.values(), ...other.users.values()]),
        pollIdByMessage: new Map([...main.pollIdByMessage, ...other.pollIdByMessage]),
        votes: [...main.votes, ...other.votes.filter(({ pollId }) => !known.has(pollId))]
    };
};

// A copy in the main chat of a game separateGamesMinutes from the main one only refers to it
const separateCopies = (facts: ExtractedFactsInterface, asOf: string, isCopy: (poll: PollFactInterface) => boolean) => {
    const own = assemblePlan({ ...facts, polls: facts.polls.filter(poll => !isCopy(poll)) }, asOf);
    const apart = facts.polls.filter(poll => {
        const times = { statedTimes: [poll.localTime].filter(time => isDefined(time)) };

        return isCopy(poll) && own.sessions.some(game => game.key === `${poll.localDate}|${poll.sport}` && isOtherGame(game, times));
    });

    return { facts: { ...facts, polls: facts.polls.filter(poll => !apart.includes(poll)) }, apart };
};

const withCopies = (
    planned: PlannedSessionInterface,
    copies: readonly PollFactInterface[],
    pollIdOf: (messageId: number) => string | undefined
) => {
    const pollIds = new Set(planned.pollMessageIds.map(messageId => pollIdOf(messageId)));
    const ids = copies.map(({ messageId }) => messageId).filter(messageId => pollIds.has(pollIdOf(messageId)));

    return { ...planned, pollMessageIds: [...planned.pollMessageIds, ...ids] };
};

export const planChats = ({ config, main, others, asOf }: Chats) => {
    const originals = originalPolls(config, [main, ...others]);
    const review: (ReturnType<typeof sourceOf> & { readonly localDate: string })[] = [];
    let merged = main.snapshot;
    const pollIdOf = (messageId: number) => Option.getOrUndefined(merged)?.pollIdByMessage.get(messageId);
    const mainFacts = extractAll(main.messages, config, {
        originals,
        ...Option.match(main.snapshot, {
            onNone: () => ({}),
            onSome: ({ topicByMessage, pollIdByMessage }) => ({
                pollIdByMessage,
                isGamePost: (messageId: number) => topicByMessage?.get(messageId) === config.gamesTopicId
            })
        })
    });
    const { facts, apart } = separateCopies(mainFacts, asOf, ({ messageId }) => originals.has(pollIdOf(messageId) ?? ''));
    let plan = assemblePlan(facts, asOf);

    for (const [index, { messages, snapshot: content }] of others.entries()) {
        const chat = config.otherChats?.[index];

        if (isDefined(chat) && Option.isSome(content)) {
            const pollIds = merged.pipe(
                Option.map(({ pollIdByMessage }) => pollIdByMessage),
                Option.getOrElse((): ReadonlyMap<number, string> => new Map())
            );
            const isOriginal = (pollId: string): boolean => originals.get(pollId)?.place === index + 1;
            const extracted = extractOtherChat(messages, config, {
                chat,
                pollIdByMessage: content.value.pollIdByMessage,
                gameOfPoll: gameOfPolls(pollIds, plan, isOriginal)
            });
            const { unattached, ...next } = mergePlans(plan, {
                plan: assemblePlan(extracted.facts, asOf),
                forwarded: extracted.forwarded,
                ownGameDates: chat.ownGameDates ?? []
            });
            const left = unattached.map(({ localDate, lineup }) => ({ messageId: lineup?.messageId ?? 0, localDate }));
            plan = next;
            review.push(
                ...[...extracted.review, ...left].map(({ messageId, localDate }) =>
                    Object.assign(sourceOf(config.otherChats, messageId), { localDate })
                )
            );
            merged = Option.some(
                Option.match(merged, { onNone: () => content.value, onSome: known => mergeSnapshots(known, content.value, isOriginal) })
            );
        }
    }

    return { plan: { ...plan, sessions: plan.sessions.map(planned => withCopies(planned, apart, pollIdOf)) }, snapshot: merged, review };
};
