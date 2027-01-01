import { isDefined } from '@rnw-community/shared';
import { SessionStatusEnum, SportEnum } from '@rondo/contracts';
import { PriceAppliesToEnum, SessionReviewEnum } from '@rondo/db';
import * as Option from 'effect/Option';

import type { ImportPlanInterface } from '../interface/import-plan.interface.ts';
import type { PlannedSessionInterface } from '../interface/planned-session.interface.ts';
import type {
    PollFactInterface,
    LineupFactInterface,
    CancellationFactInterface,
    PriceFactInterface,
    ExtractedFactsInterface
} from '@rondo/core';

const pollKey = (poll: PollFactInterface): string => `${poll.localDate}|${poll.sport}`;
const defaultTime = '19:00';

const minYesForReview = 10;

const latest = <T extends { readonly messageId: number }>(items: readonly T[]): T | undefined => {
    const [first] = items.toSorted((a, b) => b.messageId - a.messageId);

    return first;
};

const groupBy = <T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> => {
    const groups = new Map<string, T[]>();

    for (const item of items) {
        groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
    }

    return groups;
};

interface SessionInputs {
    readonly key: string;
    readonly polls: readonly PollFactInterface[];
    readonly reservePolls: readonly PollFactInterface[];
    readonly lineup?: LineupFactInterface | undefined;
    readonly cancellation?: CancellationFactInterface | undefined;
    readonly asOf: string;
}

const statusOf = ({ lineup, cancellation }: SessionInputs, localDate: string, asOf: string): PlannedSessionInterface['status'] => {
    if (isDefined(lineup)) {
        return SessionStatusEnum.PLAYED;
    }

    if (isDefined(cancellation)) {
        return SessionStatusEnum.CANCELLED;
    }

    return localDate > asOf ? SessionStatusEnum.OPEN : SessionStatusEnum.PLAYED;
};

const confidenceOf = ({ lineup, cancellation }: SessionInputs, poll: PollFactInterface | undefined): number => {
    if (isDefined(lineup)) {
        return 0.95;
    }

    return isDefined(cancellation) ? 0.75 : Math.min(poll?.confidence ?? 0.5, 0.6);
};

const buildSession = (inputs: SessionInputs): PlannedSessionInterface => {
    const { key, polls, reservePolls, lineup, cancellation, asOf } = inputs;
    const poll = latest(polls.filter(candidate => !candidate.isChoice)) ?? latest(polls);
    const [localDate = ''] = key.split('|');
    const appliedCancellation = isDefined(lineup) ? null : cancellation;
    const yesVoters = Math.max(0, ...polls.map(candidate => candidate.yesVoters));
    const isUnclear = isDefined(appliedCancellation) && !appliedCancellation.isExplicit && yesVoters >= minYesForReview;

    return {
        key,
        localDate,
        localTime: lineup?.localTime ?? poll?.localTime ?? defaultTime,
        statedTimes: [lineup, ...polls.filter(({ isDateChoice }) => !isDateChoice)]
            .map(fact => fact?.localTime)
            .filter(time => isDefined(time)),
        sport: poll?.sport ?? SportEnum.FOOTBALL,
        venueKey: lineup?.venueKey ?? poll?.venueKey,
        capacityMax: poll?.capacityMax,
        fieldsPlanned: poll?.fieldsPlanned,
        format: poll?.format,
        status: statusOf(inputs, localDate, asOf),
        ...(isUnclear ? { reviewReason: SessionReviewEnum.UNCLEAR_CANCELLATION } : { cancelReason: appliedCancellation?.reason }),
        confidence: confidenceOf(inputs, poll),
        title: poll?.title,
        pollMessageIds: polls.map(candidate => candidate.messageId).toSorted((left, right) => left - right),
        reservePollMessageIds: reservePolls.map(candidate => candidate.messageId),
        lineup,
        cancellationMessageId: appliedCancellation?.messageId
    };
};

const monthlyMode = (prices: readonly PriceFactInterface[]): { month: string; amountCents: number }[] =>
    [...groupBy(prices, price => price.localDate.slice(0, 7))]
        .map(([month, group]) => {
            const counts = [...groupBy(group, price => String(price.amountCents))].toSorted((a, b) => b[1].length - a[1].length);

            return { month, amountCents: Number(counts[0]?.[0] ?? 0) };
        })
        .toSorted((a, b) => a.month.localeCompare(b.month));

const planPrices = (prices: readonly PriceFactInterface[]): ImportPlanInterface['prices'] =>
    [...groupBy(prices, price => `${price.appliesTo}|${price.venueKey ?? ''}`)].flatMap(([, group]) => {
        const [first] = group;
        const months = monthlyMode(group);
        const changes = months.filter((month, index) => index === 0 || month.amountCents !== months[index - 1]?.amountCents);

        return changes.map((change, index) => ({
            appliesTo: first?.appliesTo ?? PriceAppliesToEnum.FIELD,
            venueKey: first?.venueKey,
            amountCents: change.amountCents,
            from: `${change.month}-01`,
            to: Option.fromNullishOr(changes[index + 1]).pipe(
                Option.map(next => `${next.month}-01`),
                Option.getOrUndefined
            )
        }));
    });

const lineupSport = (date: string, pollsByKey: ReadonlyMap<string, readonly PollFactInterface[]>): PollFactInterface['sport'] => {
    const sameDay = [...pollsByKey].filter(([key]) => key.startsWith(`${date}|`)).flatMap(([, polls]) => polls);

    return sameDay.some(poll => poll.sport === SportEnum.FOOTBALL) ? SportEnum.FOOTBALL : (latest(sameDay)?.sport ?? SportEnum.FOOTBALL);
};

const isCalledOff = (lineup: LineupFactInterface, cancellation: CancellationFactInterface | undefined): boolean =>
    lineup.postedDate < lineup.localDate && cancellation?.isExplicit === true && cancellation.messageId > lineup.messageId;

export const assemblePlan = (facts: ExtractedFactsInterface, asOf: string): ImportPlanInterface => {
    const gamePolls = facts.polls.filter(poll => !poll.isReserve);

    const ownPollsByKey = groupBy(
        gamePolls.filter(poll => poll.isGame && !poll.isDateChoice),
        pollKey
    );
    const cancellationsByDate = new Map(
        facts.cancellations
            .toSorted((left, right) => Number(left.isExplicit) - Number(right.isExplicit))
            .map(cancellation => [cancellation.localDate, cancellation])
    );
    const lineupsByKey = new Map<string, LineupFactInterface>(
        facts.lineups
            .filter(lineup => !isCalledOff(lineup, cancellationsByDate.get(lineup.localDate)))
            .map(lineup => [`${lineup.localDate}|${lineupSport(lineup.localDate, ownPollsByKey)}`, lineup])
    );
    const keys = new Set([...ownPollsByKey.keys(), ...lineupsByKey.keys()]);
    const joined = gamePolls.flatMap(poll => {
        const isOwn = poll.isGame && !poll.isDateChoice;
        const found = [...poll.joinDates].map(date => `${date}|${poll.sport}`).find(candidate => keys.has(candidate));
        const key = found ?? (poll.isGame ? pollKey(poll) : null);

        return !isOwn && isDefined(key) ? [{ key, poll }] : [];
    });

    const pollsByKey = new Map([...ownPollsByKey].map(([key, polls]) => [key, [...polls]]));

    for (const { key, poll } of joined) {
        pollsByKey.set(key, [...(pollsByKey.get(key) ?? []), poll]);
    }

    const sessions = [...new Set([...keys, ...pollsByKey.keys()])].toSorted().map(key =>
        buildSession({
            key,
            polls: pollsByKey.get(key) ?? [],
            reservePolls: facts.polls.filter(poll => poll.isReserve && pollKey(poll) === key),
            lineup: lineupsByKey.get(key),
            cancellation: cancellationsByDate.get(key.split('|')[0] ?? ''),
            asOf
        })
    );

    return {
        sessions,
        prices: planPrices(facts.prices),
        fixtures: facts.fixtures,
        facts
    };
};
