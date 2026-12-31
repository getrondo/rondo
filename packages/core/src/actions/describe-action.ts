import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { DbService, person, personAlias, telegramAccount, telegramChat, venue } from '@rondo/db';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';

import { ActionFailedError } from '../@generic/error/action-failed.error.ts';
import { cancelReasonText } from '../@generic/util/cancel-reason-text.util.ts';
import { countOf } from '../@generic/util/count-of.util.ts';
import { formatSessionLabel } from '../@generic/util/format-session-label.util.ts';
import { plainText } from '../@generic/util/plain-text.util.ts';
import { PollPostService } from '../post/service/poll-post.service.ts';
import { SessionService } from '../session/service/session.service.ts';
import { PollTemplateService } from '../signup/service/poll-template.service.ts';
import { previewOf } from '../signup/util/preview-of.util.ts';

import type { ActionSchema, LocaleEnum } from '@rondo/contracts';

const nameOfPerson = Effect.fn('Core.nameOfPerson')(function* (personId: string) {
    const db = yield* DbService;
    const [row] = yield* db
        .select({ name: person.displayName, username: telegramAccount.username })
        .from(person)
        .leftJoin(telegramAccount, eq(telegramAccount.personId, person.id))
        .where(eq(person.id, personId));

    return isDefined(row?.username) ? `${row.name} (@${row.username})` : (row?.name ?? personId);
});

const nickname = Effect.fn('Core.nickname')(function* (aliasId: string) {
    const db = yield* DbService;
    const [row] = yield* db.select({ alias: personAlias.alias }).from(personAlias).where(eq(personAlias.id, aliasId));

    return row?.alias ?? aliasId;
});

const noVenue = {
    venueName: null,
    venueShortName: null,
    venueStation: null,
    venueAddress: null,
    venueLat: null,
    venueLng: null,
    venueMapUrl: null
};

export const displayOfVenue = Effect.fn('Core.displayOfVenue')(function* (venueId: string | null | undefined, communityId: string) {
    const db = yield* DbService;

    if (!isDefined(venueId)) {
        return noVenue;
    }

    const [row] = yield* db
        .select({
            venueName: venue.name,
            venueShortName: venue.shortName,
            venueStation: venue.station,
            venueAddress: venue.address,
            venueLat: venue.lat,
            venueLng: venue.lng,
            venueMapUrl: venue.mapUrl
        })
        .from(venue)
        .where(and(eq(venue.id, venueId), eq(venue.communityId, communityId)));

    return row ?? noVenue;
});

const requireDisplay = Effect.fn('Core.requireDisplay')(function* (venueId: string | null | undefined, communityId: string) {
    const display = yield* displayOfVenue(venueId, communityId);

    return isDefined(venueId) && !isDefined(display.venueName)
        ? yield* ActionFailedError.make({ failure: { code: 'place_gone' } })
        : display;
});

const sessionLabel = Effect.fn('Core.sessionLabel')(function* (locale: `${LocaleEnum}`, sessionId: string) {
    const sessionService = yield* SessionService;

    const found = yield* sessionService.get(sessionId);

    return Option.match(found, { onNone: () => sessionId, onSome: value => formatSessionLabel(locale, value) });
});

const words = {
    uk: {
        create: '➕ Нова гра',
        announce: 'і опублікувати опитування в групі',
        update: '✏️ Змінити гру',
        cancel: '❌ Скасувати гру',
        notify: 'з повідомленням у групі',
        publishPoll: '📣 Опублікувати опитування',
        forward: '📣 Відкрити опитування для',
        remove: '🗑 Видалити гру',
        closesAfter: 'закріплю й закрию після гри',
        list: 'оновлюватиму список гравців під опитуванням',
        closes: 'Опитування закриється і в пересланих копіях',
        staysOpen: 'Опитування лишиться відкритим',
        closePoll: '🔒 Закрити опитування',
        self: 'тобі в особисті',
        teams: '👥 Опублікувати склади',
        sendTo: 'Надішлю',
        inGroup: 'в «{title}»',
        toYou: 'тобі',
        and: ' і ',
        clears: '⚠️ Склади змінилися після результату: результат вечора скинеться.',
        merge: '🔗 Обʼєднати гравців',
        link: '🔗 Привʼязати прізвисько',
        unlink: '✂️ Відвʼязати прізвисько',
        rename: '✏️ Перейменувати',
        admin: '🛡 Зробити адміністратором',
        rating: '⭐ Рівень гравця',
        person: '👤 Новий гравець',
        venue: '📍 Нове поле',
        venueChange: '📍 Змінити поле',
        venueOff: 'більше не використовувати',
        venueOn: 'знову використовувати',
        alias: 'також'
    },
    ru: {
        create: '➕ Новая игра',
        announce: 'и опубликовать опрос в группе',
        update: '✏️ Изменить игру',
        cancel: '❌ Отменить игру',
        notify: 'с уведомлением в группе',
        publishPoll: '📣 Опубликовать опрос',
        forward: '📣 Открыть опрос для',
        remove: '🗑 Удалить игру',
        closesAfter: 'закреплю и закрою после игры',
        list: 'буду обновлять список игроков под опросом',
        closes: 'Опрос закроется и в пересланных копиях',
        staysOpen: 'Опрос останется открытым',
        closePoll: '🔒 Закрыть опрос',
        self: 'тебе в личку',
        teams: '👥 Опубликовать составы',
        sendTo: 'Отправлю',
        inGroup: 'в «{title}»',
        toYou: 'тебе',
        and: ' и ',
        clears: '⚠️ Составы изменились после результата: результат вечера сбросится.',
        merge: '🔗 Объединить игроков',
        link: '🔗 Привязать прозвище',
        unlink: '✂️ Отвязать прозвище',
        rename: '✏️ Переименовать',
        admin: '🛡 Сделать администратором',
        rating: '⭐ Уровень игрока',
        person: '👤 Новый игрок',
        venue: '📍 Новое поле',
        venueChange: '📍 Изменить поле',
        venueOff: 'больше не использовать',
        venueOn: 'снова использовать',
        alias: 'также'
    }
} as const;

const chatTitle = Effect.fn('Core.chatTitle')(function* (chatId: string, locale: `${LocaleEnum}`) {
    const db = yield* DbService;

    if (/^\d+$/u.test(chatId)) {
        return words[locale].self;
    }

    const [row] = /^-?\d+$/u.test(chatId)
        ? yield* db
              .select({ title: telegramChat.title })
              .from(telegramChat)
              .where(eq(telegramChat.chatId, BigInt(chatId)))
        : [];

    return row?.title ?? chatId;
});

// A topic has no name the bot could know, its number tells two topics apart
const placeOfPoll = Effect.fn('Core.placeOfPoll')(function* (
    { chatId, topicId }: { readonly chatId?: string | undefined; readonly topicId?: number | null | undefined },
    locale: `${LocaleEnum}`,
    original = true
) {
    const topic = isDefined(topicId) ? ` 🧵 ${topicId}` : '';

    const list = original ? `, ${words[locale].list}` : '';
    const closes = chatId?.startsWith('-') === true ? `, ${words[locale].closesAfter}${list}` : '';

    return isDefined(chatId) ? ` «${yield* chatTitle(chatId, locale)}»${topic}${closes}` : '';
});

type GameSize = Pick<typeof ActionSchema.cases.update_session.Type, 'capacityMin' | 'capacityMax' | 'fieldsPlanned'>;

const sizeOf = (locale: `${LocaleEnum}`, { fieldsPlanned, capacityMin, capacityMax }: GameSize): string[] => [
    ...(isDefined(fieldsPlanned) ? [countOf(locale, 'field', fieldsPlanned)] : []),
    ...(isDefined(capacityMin) ? [`${locale === 'uk' ? 'мінімум' : 'минимум'} ${countOf(locale, 'place', capacityMin)}`] : []),
    ...(isDefined(capacityMax) ? [countOf(locale, 'place', capacityMax)] : [])
];

const describeCreate = Effect.fn('Core.describeCreate')(function* (
    action: typeof ActionSchema.cases.create_session.Type,
    locale: `${LocaleEnum}`,
    communityId: string
) {
    const pollTemplateService = yield* PollTemplateService;

    const word = words[locale];
    const display = yield* requireDisplay(action.venueId, communityId);
    const summary = `${word.create}: ${[formatSessionLabel(locale, { ...action, ...display }), ...sizeOf(locale, action)].join(', ')}`;

    if (!action.announce) {
        return summary;
    }

    const game = { ...action, ...display, fieldsPlanned: action.fieldsPlanned ?? null };
    const poll = yield* pollTemplateService.format(communityId, game, action.note);

    return `${summary} ${word.announce}${yield* placeOfPoll(action, locale)}:\n\n${previewOf(poll)}`;
});

type ClosingAction = Extract<typeof ActionSchema.Type, { _tag: 'cancel_session' | 'delete_session' | 'close_poll' }>;

const closureText = Effect.fn('Core.closureText')(function* (action: ClosingAction, locale: `${LocaleEnum}`) {
    const pollPostService = yield* PollPostService;

    const { hasPoll, isBlocked, where } = yield* pollPostService.closureOutlook(action.closes);
    const isForced = action._tag === 'close_poll' || (action._tag === 'delete_session' && action.isClosure === true);

    return hasPoll
        ? `. ${words[locale][isBlocked && !isForced ? 'staysOpen' : 'closes']}${isNotEmptyString(where) ? `: ${where}` : ''}`
        : '';
});

const noticeText = (action: Extract<typeof ActionSchema.Type, { _tag: 'update_session' | 'cancel_session' }>, word: string): string => {
    const shown = isDefined(action.preview) ? `:\n\n${plainText(action.preview.html)}` : '';

    return action.notify ? ` (${word})${shown}` : '';
};

export const describeAction = Effect.fn('Core.describeAction')(function* (
    action: typeof ActionSchema.Type,
    locale: `${LocaleEnum}`,
    communityId: string
) {
    const pollTemplateService = yield* PollTemplateService;
    const sessionService = yield* SessionService;

    const word = words[locale];

    switch (action._tag) {
        case 'create_session': {
            return yield* describeCreate(action, locale, communityId);
        }
        case 'update_session': {
            const before = yield* sessionService.get(action.sessionId);
            const venueName = Predicate.isUndefined(action.venueId)
                ? before.pipe(
                      Option.map(value => value.venueName),
                      Option.getOrNull
                  )
                : (yield* requireDisplay(action.venueId, communityId)).venueName;
            const after = before.pipe(
                Option.map(value =>
                    formatSessionLabel(locale, {
                        localDate: action.localDate ?? value.localDate,
                        localTime: action.localTime ?? value.localTime,
                        venueName
                    })
                )
            );
            const changes = [Option.getOrElse(after, () => '?'), ...sizeOf(locale, action)].join(', ');

            return `${word.update}: ${yield* sessionLabel(locale, action.sessionId)} → ${changes}${noticeText(action, word.notify)}`;
        }
        case 'cancel_session': {
            return `${word.cancel}: ${yield* sessionLabel(locale, action.sessionId)} — ${cancelReasonText(locale, action.reason)}${yield* closureText(action, locale)}${noticeText(action, word.notify)}`;
        }
        case 'announce_session': {
            const target = yield* sessionService.require(communityId, action.sessionId);
            const poll = yield* pollTemplateService.format(communityId, target, action.note);

            return `${word.publishPoll}${yield* placeOfPoll(action, locale)}: ${formatSessionLabel(locale, target)}\n\n${previewOf(poll)}`;
        }
        case 'delete_session': {
            return `${word.remove}: ${yield* sessionLabel(locale, action.sessionId)}${yield* closureText(action, locale)}`;
        }
        case 'close_poll': {
            return `${word.closePoll}: ${yield* sessionLabel(locale, action.sessionId)}${yield* closureText(action, locale)}`;
        }
        case 'forward_poll': {
            return `${word.forward}${yield* placeOfPoll({ chatId: action.chatId }, locale, false)}: ${yield* sessionLabel(locale, action.sessionId)}`;
        }
        case 'publish_teams': {
            const to = action.preview.to
                .map(title => (isDefined(title) ? word.inGroup.replace('{title}', title) : word.toYou))
                .join(word.and);

            return [
                `${word.teams}: ${yield* sessionLabel(locale, action.sessionId)}`,
                `${word.sendTo} ${to}:`,
                '',
                action.preview.text,
                ...(action.preview.clearsResult ? ['', word.clears] : [])
            ].join('\n');
        }
        case 'merge_people': {
            return `${word.merge}: «${yield* nameOfPerson(action.fromPersonId)}» → «${yield* nameOfPerson(action.intoPersonId)}»`;
        }
        case 'link_alias': {
            return `${word.link}: «${yield* nickname(action.aliasId)}» → «${yield* nameOfPerson(action.personId)}»`;
        }
        case 'unlink_alias': {
            return `${word.unlink}: «${yield* nickname(action.aliasId)}»`;
        }
        case 'rename_person': {
            return `${word.rename}: «${yield* nameOfPerson(action.personId)}» → «${action.displayName}»`;
        }
        case 'grant_admin': {
            return `${word.admin}: ${yield* nameOfPerson(action.personId)}`;
        }
        case 'set_rating': {
            return `${word.rating}: ${yield* nameOfPerson(action.personId)} = ${action.level}/10`;
        }
        case 'create_person': {
            return `${word.person}: ${action.displayName}`;
        }
        case 'create_venue': {
            const game = isDefined(action.sessionId) ? ` → ${yield* sessionLabel(locale, action.sessionId)}` : '';

            return `${word.venue}: ${[action.name, action.shortName, action.station, action.address].filter(part => isNotEmptyString(part)).join(', ')}${game}`;
        }
        case 'update_venue': {
            const { venueName } = yield* displayOfVenue(action.venueId, communityId);
            const active = isDefined(action.active) ? [action.active ? word.venueOn : word.venueOff] : [];
            const alias = isDefined(action.alias) ? [`${word.alias} «${action.alias}»`] : [];
            const details = [action.name, action.shortName, action.station, action.address, action.district, action.indoor].filter(part =>
                isDefined(part)
            );

            return `${word.venueChange}: ${venueName} → ${[...details, ...alias, ...active].join(', ')}`;
        }
        default: {
            return '';
        }
    }
});
