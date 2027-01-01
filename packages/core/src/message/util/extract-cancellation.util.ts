import { isNotEmptyArray } from '@rnw-community/shared';
import { type CommunitySettingsSchema, CancelReasonEnum } from '@rondo/contracts';
import * as Option from 'effect/Option';

import { instantToLocalDate } from '../../@generic/util/instant-to-local-date.util.ts';
import { maxMessageLength } from '../constant/max-message-length.constant.ts';
import { statedDateConfidence } from '../constant/stated-date-confidence.constant.ts';

import { organizerPost } from './organizer-post.util.ts';
import { resolveGameDate } from './resolve-game-date.util.ts';

import type { CancellationFactInterface } from '../interface/cancellation-fact.interface.ts';
import type { OrganizerContextInterface } from '../interface/organizer-context.interface.ts';
import type { TelegramMessageType } from '../type/telegram-message.type.ts';

const cancelSignal = /отмен|отбой|не играем|не будет футбол|футбола не будет|играть .*не будем|переносим|перенос на/iu;
const reasons: readonly (readonly [CancellationFactInterface['reason'], RegExp])[] = [
    [CancelReasonEnum.WEATHER, /дожд|снег|погод|гроз|ливень|мороз|жара|холод/iu],
    [CancelReasonEnum.LOW_TURNOUT, /мало люд|не набрал|недобор|мало плюс|мало народ/iu],
    [CancelReasonEnum.VENUE, /поле занято|закрыт|ремонт|занят|ключ/iu],
    [CancelReasonEnum.HOLIDAY, /праздник|выходной|пасх|рождеств|канікул|каникул/iu]
];

const day = /сегодня|сьогодні|завтра|понедельник|вторник|сред|четверг|пятниц|суббот|воскресень/iu;
const notACancellation =
    /[?⁉]|(?:^|\P{L})(?:если|якщо|чтобы|щоб)(?!\p{L})|не\s+(?:вздумай|отмен|скасов)|никто\s+не|кто(?:\s+то)?\s+отмен|как\s+(?:отмен|скасув)|за перенос/iu;
const cancelled = /(?:^|\P{L})(?:отмена(?!\s+(?:участия|платн))|отбой|отменяется|отменяем|отменили|скасовано)(?!\p{L})/iu;
const noGame = /(?:футбола?|игры?|гри) не будет|не будет (?:футбола?|игры?)|(?:^|\P{L})перенос(?:им|ится)(?!\p{L})|перенос на/iu;
const notPlaying = /не играем|играть (?:[^.!?]* )?не будем/iu;
const movedTo = /(?:переносим|переносится|перенос)[^.!?\n]*/iu;

const sentencesOf = (text: string): string[] => text.split(/(?<=[.!?\n])/u);

const maybe = /(?:^|\P{L})(?:возможно|наверно|может)(?!\p{L})/iu;

const isExplicitCancel = (sentence: string): boolean =>
    !maybe.test(sentence) && (cancelled.test(sentence) || noGame.test(sentence) || (notPlaying.test(sentence) && day.test(sentence)));

const cancelDate = (text: string, sentences: readonly string[], postedDate: string): string => {
    const dates = [...sentences, text].map(part => resolveGameDate(part.replace(movedTo, ''), postedDate));

    return dates.find(({ confidence }) => confidence >= statedDateConfidence)?.date ?? postedDate;
};

export const extractCancellation = (
    message: TelegramMessageType,
    config: typeof CommunitySettingsSchema.fields.ingest.schema.Type,
    { organizers, venueOf }: OrganizerContextInterface
): CancellationFactInterface | undefined =>
    organizerPost(message, organizers).pipe(
        Option.filter(({ text }) => text.length <= maxMessageLength),
        Option.flatMap(({ text, sentAt }) => {
            const candidates = sentencesOf(text).filter(
                sentence => (cancelSignal.test(sentence) || noGame.test(sentence)) && !notACancellation.test(sentence)
            );
            const explicit = candidates.filter(sentence => isExplicitCancel(sentence));

            return isNotEmptyArray(candidates)
                ? Option.some({
                      messageId: message.id,
                      postedAt: sentAt,
                      localDate: cancelDate(text, explicit, instantToLocalDate(sentAt, config.timeZone)),
                      reason: reasons.find(([, regex]) => regex.test(text))?.[0] ?? CancelReasonEnum.ORGANIZER,
                      isExplicit: isNotEmptyArray(explicit),
                      title: text,
                      venueKey: venueOf(text)
                  })
                : Option.none();
        }),
        Option.getOrUndefined
    );
