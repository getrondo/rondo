import { isDefined } from '@rnw-community/shared';
import * as Option from 'effect/Option';

import { findLocalTime, withoutNumericDates, resolvePollDate, statedDateConfidence } from './game-date';
import { compile, matchesAny } from './normalize';
import { answerChoice, plusAnswer } from './poll-answers';
import { instantToLocalDate } from './zoned-time';

import type { TelegramMessage } from '../model/telegram-message.model';
import type { PollFact } from './fact.model';
import type { CommunitySettingsSchema, SportEnum } from '@rondo/contracts';

const sportPatterns: readonly (readonly [`${SportEnum}`, RegExp])[] = [
    ['basketball', /баскет/iu],
    ['beach_volleyball', /пляж|beach/iu],
    ['volleyball', /волейб/iu],
    ['table_tennis', /теннис|теніс|пинг/iu],
    ['boxing', /бокс/iu],
    ['futsal', /футзал|школ|зал(?!ь)/iu]
];

const gameSignal = /[+✔✅➕]|буду|игр|гра[єюи]|поле|матч|футбол|чел|мест/iu;

const detectSport = (text: string): `${SportEnum}` => sportPatterns.find(([, regex]) => regex.test(text))?.[0] ?? 'football';

export const makeVenueMatcher = (config: typeof CommunitySettingsSchema.fields.ingest.schema.Type) => {
    const compiled = config.venues.map(venue => ({ key: venue.key, regexes: compile(venue.patterns) }));

    return (text: string): string | undefined => compiled.find(candidate => matchesAny(text, candidate.regexes))?.key;
};

const capacityOf = (text: string): number | undefined => {
    const match = /(\d{2})\s*(?:чел|мест|осіб|людей)/iu.exec(text) ?? /максимум\s*(\d{2})|(\d{2})\s*максимум/iu.exec(text);

    return Option.fromNullishOr(match?.[1] ?? match?.[2]).pipe(
        Option.map(Number),
        Option.filter(value => Number.isFinite(value) && value >= 6 && value <= 60),
        Option.getOrUndefined
    );
};

const fieldsOf = (text: string): number | undefined =>
    Option.fromNullishOr(/(\d)\s*пол[еяю]/iu.exec(text)).pipe(
        Option.map(match => Number(match[1])),
        Option.getOrUndefined
    );

const formatOf = (text: string): string | undefined => /\b(\d{1,2})\s?[xхX×]\s?(\d{1,2})\b/u.exec(text)?.slice(1, 3).join('x');

const isDeadlineOnly = (title: string): boolean => /сегодня до|до сегодня/iu.test(title);

export const isReservePoll = (poll: NonNullable<TelegramMessage['poll']>): boolean =>
    /резерв/iu.test(poll.question) || /кто там/iu.test(poll.answers.join(' '));

const buildPollFact = (
    message: TelegramMessage,
    { poll, sentAt }: { poll: NonNullable<TelegramMessage['poll']>; sentAt: Date },
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
    venueOf: (text: string) => string | undefined
): PollFact => {
    const title = poll.question;
    const postedDate = instantToLocalDate(sentAt, config.timeZone);
    const { date, confidence } = resolvePollDate(title, postedDate);
    const everything = [title, ...poll.answers].join('\n');
    const isDated = confidence >= statedDateConfidence;
    const choices = poll.answers.map((_, index) => answerChoice(poll.answers, index));
    const answerDates = poll.answers
        .map(answer => resolvePollDate(withoutNumericDates(answer), postedDate))
        .flatMap(resolved => (resolved.confidence >= statedDateConfidence ? [resolved.date] : []));
    const isPlusPoll = plusAnswer.test((poll.answers[0] ?? '').trim());
    const offered = [...new Set(answerDates)];
    const isDateChoice = offered.length > 1;
    const joinDates = isDateChoice || !isDated ? offered : [date];

    return {
        messageId: message.id,
        postedAt: sentAt,
        localDate: date,
        localTime: findLocalTime(title),
        venueKey: venueOf(title),
        sport: detectSport(title),
        capacityMax: capacityOf(title),
        fieldsPlanned: fieldsOf(title),
        format: formatOf(title),
        isReserve: isReservePoll(poll),
        isChoice: poll.answers.length > 2,
        isGame:
            isDated && !(isDateChoice && isDeadlineOnly(title)) && (isDefined(venueOf(everything)) || isDefined(findLocalTime(everything))),
        isDateChoice,
        joinDates: isPlusPoll || (poll.answers.length > 2 && choices.includes('yes')) ? joinDates : [],
        yesVoters: choices.reduce((total, choice, index) => total + (choice === 'yes' ? (poll.voters?.[index] ?? 0) : 0), 0),
        title,
        confidence
    };
};

export const extractPoll = (
    message: TelegramMessage,
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
    venueOf: (text: string) => string | undefined
): PollFact | undefined =>
    Option.all({ poll: Option.fromNullishOr(message.poll), sentAt: Option.fromNullishOr(message.sentAt) }).pipe(
        Option.filter(({ poll }) => gameSignal.test(`${poll.question} ${poll.answers.join(' ')}`)),
        Option.map(input => buildPollFact(message, input, config, venueOf)),
        Option.getOrUndefined
    );
