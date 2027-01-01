import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { type CommunityIdType, CommunitySettingsSchema, resolveLocale, LocaleEnum } from '@rondo/contracts';
import { DbService, community } from '@rondo/db';
import { eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { countOf } from '../../@generic/util/count-of.util.ts';
import { text } from '../../@generic/util/text.util.ts';
import { descriptionHtml } from '../util/description-html.util.ts';
import { descriptionText } from '../util/description-text.util.ts';
import { placeOf } from '../util/place-of.util.ts';
import { routeOf } from '../util/route-of.util.ts';

import type { PollTextInterface } from '../../chat/interface/poll-text.interface.ts';
import type { PollGameType } from '../type/poll-game.type.ts';

const questionLimit = 300;

const answerLimit = 100;

const decodeSettings = Schema.decodeUnknownEffect(CommunitySettingsSchema.mapFields(Struct.pick(['poll'])));

const defaultTemplate = (locale: LocaleEnum): NonNullable<(typeof CommunitySettingsSchema.Type)['poll']> => ({
    question: `⚽ {weekday}, {date}${locale === LocaleEnum.DE ? '' : ','} {time} {place}, {station}\n\n{fields}, {places}`,
    answers: [text(locale, 'pollIn'), text(locale, 'pollOut')]
});

const inWords = (locale: LocaleEnum, localDate: string, options: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat(locale === LocaleEnum.EN ? 'en-GB' : locale, { timeZone: 'UTC', ...options }).format(
        new Date(`${localDate}T12:00:00Z`)
    );

const valuesOf = (locale: LocaleEnum, game: PollGameType): Readonly<Record<string, string | null>> => {
    const weekday = inWords(locale, game.localDate, { weekday: 'long' });

    return {
        weekday: `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}`,
        date: inWords(locale, game.localDate, { day: 'numeric', month: 'long' }),
        time: locale === LocaleEnum.UK ? game.localTime.replace(':', '.') : game.localTime,
        place: game.venueShortName ?? game.venueName,
        station: game.venueStation,
        fields: isDefined(game.fieldsPlanned) ? countOf(locale, 'field', game.fieldsPlanned) : null,
        places: isDefined(game.capacityMax) ? countOf(locale, 'place', game.capacityMax) : null
    };
};

// An unknown value disappears together with the separator beside it
const fillQuestion = (question: string, values: Readonly<Record<string, string | null>>): string =>
    question
        .replaceAll(/\{(\w+)\}/gu, (placeholder, name: string) => values[name] ?? placeholder)
        .replaceAll(/^\{\w+\}[ ,·–—-]{0,5}|[ ,·–—-]{0,5}\{\w+\}/gmu, '')
        .replaceAll(/\n{3,}/gu, '\n\n')
        .trim();

export class PollTemplateService extends Context.Service<PollTemplateService>()('@rondo/core/PollTemplateService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;

        const format = Effect.fn('PollTemplateService.format')(function* (
            communityId: CommunityIdType,
            game: PollGameType,
            note: string | null | undefined
        ) {
            const [row] = yield* db
                .select({ settings: community.settings, defaultLocale: community.defaultLocale })
                .from(community)
                .where(eq(community.id, communityId));
            const locale = resolveLocale(row?.defaultLocale);
            const settings = yield* decodeSettings(row?.settings).pipe(
                Effect.tapError(() => Effect.logWarning('community_poll_invalid', { communityId })),
                Effect.mapError(() => ActionFailedError.make({ failure: { code: 'poll_template_invalid' } }))
            );
            const template = settings.poll ?? defaultTemplate(locale);
            const lastLine = note
                ?.split('\n')
                .map(line => line.trim().replaceAll(/\s+/gu, ' '))
                .filter(line => isNotEmptyString(line))
                .join('\n');
            const question = [fillQuestion(template.question, valuesOf(locale, game)), lastLine]
                .filter(part => isNotEmptyString(part))
                .join('\n');

            if (!isNotEmptyString(question)) {
                return yield* ActionFailedError.make({ failure: { code: 'poll_empty' } });
            }

            if (question.length > questionLimit) {
                return yield* ActionFailedError.make({
                    failure: { code: 'poll_too_long', count: question.length, limit: questionLimit }
                });
            }

            if (template.answers.some(answer => answer.length > answerLimit)) {
                return yield* ActionFailedError.make({ failure: { code: 'answer_too_long', limit: answerLimit } });
            }

            const place = placeOf(game);

            return {
                question,
                answers: template.answers,
                place,
                route: routeOf(place, locale),
                description: descriptionHtml(place, question),
                descriptionText: descriptionText(place, question)
            } satisfies PollTextInterface;
        });

        return { format };
    })
}) {
    static readonly layer = Layer.effect(PollTemplateService, PollTemplateService.make);
}
