import { isDefined } from '@rnw-community/shared';
import { type CommunitySettingsSchema, SportEnum, VoteChoiceEnum } from '@rondo/contracts';
import * as Option from 'effect/Option';

import { instantToLocalDate } from '../../@generic/util/instant-to-local-date.util.ts';
import { plusAnswer } from '../constant/plus-answer.constant.ts';
import { statedDateConfidence } from '../constant/stated-date-confidence.constant.ts';

import { answerChoice } from './answer-choice.util.ts';
import { findLocalTime } from './find-local-time.util.ts';
import { isReservePoll } from './is-reserve-poll.util.ts';
import { resolvePollDate } from './resolve-poll-date.util.ts';
import { withoutNumericDates } from './without-numeric-dates.util.ts';

import type { PollFactInterface } from '../interface/poll-fact.interface.ts';
import type { TelegramMessageType } from '../type/telegram-message.type.ts';

const sportPatterns: readonly (readonly [SportEnum, RegExp])[] = [
    [SportEnum.BASKETBALL, /баскет/iu],
    [SportEnum.BEACH_VOLLEYBALL, /пляж|beach/iu],
    [SportEnum.VOLLEYBALL, /волейб/iu],
    [SportEnum.TABLE_TENNIS, /теннис|теніс|пинг/iu],
    [SportEnum.BOXING, /бокс/iu],
    [SportEnum.FUTSAL, /футзал|школ|зал(?!ь)/iu]
];

const gameSignal = /[+✔✅➕]|буду|игр|гра[єюи]|поле|матч|футбол|чел|мест/iu;

const detectSport = (text: string): SportEnum => sportPatterns.find(([, regex]) => regex.test(text))?.[0] ?? SportEnum.FOOTBALL;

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

const buildPollFact = (
    { id, poll, sentAt }: { readonly id: number; readonly poll: NonNullable<TelegramMessageType['poll']>; readonly sentAt: Date },
    timeZone: string,
    venueOf: (text: string) => string | undefined
): PollFactInterface => {
    const title = poll.question;
    const postedDate = instantToLocalDate(sentAt, timeZone);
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
        messageId: id,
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
        joinDates: isPlusPoll || (poll.answers.length > 2 && choices.includes(VoteChoiceEnum.YES)) ? joinDates : [],
        yesVoters: choices.reduce((total, choice, index) => total + (choice === VoteChoiceEnum.YES ? (poll.voters?.[index] ?? 0) : 0), 0),
        title,
        confidence
    };
};

export const extractPoll = (
    message: TelegramMessageType,
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
    venueOf: (text: string) => string | undefined
): PollFactInterface | undefined =>
    Option.all({ poll: Option.fromNullishOr(message.poll), sentAt: Option.fromNullishOr(message.sentAt) }).pipe(
        Option.filter(({ poll }) => gameSignal.test(`${poll.question} ${poll.answers.join(' ')}`)),
        Option.map(input => buildPollFact({ id: message.id, ...input }, config.timeZone, venueOf)),
        Option.getOrUndefined
    );
