import { isDefined, isNotEmptyString } from '@rnw-community/shared';
import { DbService, person, personAlias, telegramAccount, telegramChat, venue } from '@rondo/db';
import { and, eq } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';

import { ActionFailedError } from '../../@generic/error/action-failed.error.ts';
import { cancelReasonText } from '../../@generic/util/cancel-reason-text.util.ts';
import { countOf } from '../../@generic/util/count-of.util.ts';
import { formatSessionLabel } from '../../@generic/util/format-session-label.util.ts';
import { quoted } from '../../@generic/util/quoted.util.ts';
import { PollPostService } from '../../post/service/poll-post.service.ts';
import { SessionService } from '../../session/service/session.service.ts';
import { gameRuleText } from '../../session/util/game-rule-text.util.ts';
import { PollTemplateService } from '../../signup/service/poll-template.service.ts';
import { previewOf } from '../../signup/util/preview-of.util.ts';
import { actionWords } from '../constant/action-words.constant.ts';
import { noticeText } from '../util/notice-text.util.ts';

import type { LocaleEnum, AliasIdType, VenueIdType, SessionIdType, CommunityIdType, PersonIdType, ActionSchema } from '@rondo/contracts';

const noVenue = {
    venueName: null,
    venueShortName: null,
    venueStation: null,
    venueAddress: null,
    venueLat: null,
    venueLng: null,
    venueMapUrl: null
};

type GameSize = Pick<typeof ActionSchema.cases.update_session.Type, 'capacityMin' | 'capacityMax' | 'fieldsPlanned'>;

const sizeOf = (locale: LocaleEnum, { fieldsPlanned, capacityMin, capacityMax }: GameSize): string[] => [
    ...(isDefined(fieldsPlanned) ? [countOf(locale, 'field', fieldsPlanned)] : []),
    ...(isDefined(capacityMin)
        ? [`${{ uk: 'мінімум', en: 'minimum', de: 'mindestens' }[locale]} ${countOf(locale, 'place', capacityMin)}`]
        : []),
    ...(isDefined(capacityMax) ? [countOf(locale, 'place', capacityMax)] : [])
];

type ClosingAction = Extract<typeof ActionSchema.Type, { _tag: 'cancel_session' | 'delete_session' | 'close_poll' }>;

export class ActionSummaryService extends Context.Service<ActionSummaryService>()('@rondo/core/ActionSummaryService', {
    make: Effect.gen(function* () {
        const db = yield* DbService;
        const sessionService = yield* SessionService;
        const pollTemplateService = yield* PollTemplateService;
        const pollPostService = yield* PollPostService;

        const nameOfPerson = Effect.fn('ActionSummaryService.nameOfPerson')(function* (personId: PersonIdType) {
            const [row] = yield* db
                .select({ name: person.displayName, username: telegramAccount.username })
                .from(person)
                .leftJoin(telegramAccount, eq(telegramAccount.personId, person.id))
                .where(eq(person.id, personId));

            return isDefined(row?.username) ? `${row.name} (@${row.username})` : (row?.name ?? personId);
        });

        const nickname = Effect.fn('ActionSummaryService.nickname')(function* (aliasId: AliasIdType) {
            const [row] = yield* db.select({ alias: personAlias.alias }).from(personAlias).where(eq(personAlias.id, aliasId));

            return row?.alias ?? aliasId;
        });

        const displayOfVenue = Effect.fn('ActionSummaryService.displayOfVenue')(function* (
            venueId: VenueIdType | null | undefined,
            communityId: CommunityIdType
        ) {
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

        const requireDisplay = Effect.fn('ActionSummaryService.requireDisplay')(function* (
            venueId: VenueIdType | null | undefined,
            communityId: CommunityIdType
        ) {
            const display = yield* displayOfVenue(venueId, communityId);

            return isDefined(venueId) && !isDefined(display.venueName)
                ? yield* ActionFailedError.make({ failure: { code: 'place_gone' } })
                : display;
        });

        const sessionLabel = Effect.fn('ActionSummaryService.sessionLabel')(function* (locale: LocaleEnum, sessionId: SessionIdType) {
            const found = yield* sessionService.get(sessionId);

            return Option.match(found, { onNone: () => sessionId, onSome: value => formatSessionLabel(locale, value) });
        });

        const chatTitle = Effect.fn('ActionSummaryService.chatTitle')(function* (chatId: string, locale: LocaleEnum) {
            if (/^\d+$/u.test(chatId)) {
                return actionWords[locale].self;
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
        const placeOfPoll = Effect.fn('ActionSummaryService.placeOfPoll')(function* (
            { chatId, topicId }: { readonly chatId?: string | undefined; readonly topicId?: number | null | undefined },
            locale: LocaleEnum,
            original = true
        ) {
            const topic = isDefined(topicId) ? ` 🧵 ${topicId}` : '';

            const list = original ? `, ${actionWords[locale].list}` : '';
            const closes = chatId?.startsWith('-') === true ? `, ${actionWords[locale].closesAfter}${list}` : '';

            if (!isDefined(chatId)) {
                return '';
            }
            const title = yield* chatTitle(chatId, locale);
            return ` ${quoted(locale, title)}${topic}${closes}`;
        });

        const describeCreate = Effect.fn('ActionSummaryService.describeCreate')(function* (
            action: typeof ActionSchema.cases.create_session.Type,
            locale: LocaleEnum,
            communityId: CommunityIdType
        ) {
            const word = actionWords[locale];
            const display = yield* requireDisplay(action.venueId, communityId);
            const { settings, fieldsPlanned } = action;
            const size = sizeOf(locale, isDefined(settings) ? { ...action, fieldsPlanned: null } : action);
            const summary = `${word.create}: ${[formatSessionLabel(locale, { ...action, ...display }), ...size].join(', ')}`;
            const details = isDefined(settings)
                ? [
                      gameRuleText.label(locale, settings),
                      ...(isDefined(fieldsPlanned) ? [countOf(locale, 'field', fieldsPlanned)] : []),
                      gameRuleText.rotation(locale, settings)
                  ].join(' · ')
                : '';

            if (!action.announce) {
                return [summary, details].filter(isNotEmptyString).join('\n');
            }

            const game = { ...action, ...display, fieldsPlanned: action.fieldsPlanned ?? null };
            const poll = yield* pollTemplateService.format(communityId, game, action.note);

            const heading = `${summary} ${word.announce}${yield* placeOfPoll(action, locale)}:`;
            return `${[heading, details].filter(isNotEmptyString).join('\n')}\n\n${previewOf(poll)}`;
        });

        const closureText = Effect.fn('ActionSummaryService.closureText')(function* (action: ClosingAction, locale: LocaleEnum) {
            const { hasPoll, isBlocked, where } = yield* pollPostService.closureOutlook(action.closes, locale);
            const isForced = action._tag === 'close_poll' || (action._tag === 'delete_session' && action.isClosure === true);

            return hasPoll
                ? `. ${actionWords[locale][isBlocked && !isForced ? 'staysOpen' : 'closes']}${isNotEmptyString(where) ? `: ${where}` : ''}`
                : '';
        });

        const describe = Effect.fn('ActionSummaryService.describe')(function* (
            action: typeof ActionSchema.Type,
            locale: LocaleEnum,
            communityId: CommunityIdType
        ) {
            const word = actionWords[locale];
            const quote = (value: string) => quoted(locale, value);
            switch (action._tag) {
                case 'create_session': {
                    return yield* describeCreate(action, locale, communityId);
                }
                case 'update_session': {
                    if (action.reminder === true) {
                        return noticeText(action, locale, word.notify);
                    }
                    const before = yield* sessionService.get(action.sessionId);
                    const display = 'venueId' in action ? yield* requireDisplay(action.venueId, communityId) : null;
                    const label = Option.match(before, {
                        onNone: () => action.sessionId,
                        onSome: value => formatSessionLabel(locale, value)
                    });
                    const after = before.pipe(
                        Option.map(value =>
                            formatSessionLabel(locale, {
                                localDate: action.localDate ?? value.localDate,
                                localTime: action.localTime ?? value.localTime,
                                venueName: isDefined(display) ? display.venueName : (action.newVenueName ?? value.venueName)
                            })
                        )
                    );
                    const changes = [Option.getOrElse(after, () => '?'), ...sizeOf(locale, action)].join(', ');

                    return `${word.update}: ${label} → ${changes}${noticeText(action, locale, word.notify)}`;
                }
                case 'cancel_session': {
                    return `${word.cancel}: ${yield* sessionLabel(locale, action.sessionId)} — ${cancelReasonText(locale, action.reason)}${yield* closureText(action, locale)}${noticeText(action, locale, word.notify)}`;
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
                    const to = new Intl.ListFormat(locale).format(
                        action.preview.to.map(title => (isDefined(title) ? word.inGroup.replace('{title}', title) : word.toYou))
                    );

                    return [
                        `${word.teams}: ${yield* sessionLabel(locale, action.sessionId)}`,
                        `${word.sendTo} ${to}:`,
                        '',
                        action.preview.text,
                        ...(action.preview.clearsResult ? ['', word.clears] : [])
                    ].join('\n');
                }
                case 'merge_people': {
                    return `${word.merge}: ${yield* nameOfPerson(action.fromPersonId).pipe(Effect.map(quote))} → ${yield* nameOfPerson(action.intoPersonId).pipe(Effect.map(quote))}`;
                }
                case 'link_alias': {
                    return `${word.link}: ${yield* nickname(action.aliasId).pipe(Effect.map(quote))} → ${yield* nameOfPerson(action.personId).pipe(Effect.map(quote))}`;
                }
                case 'unlink_alias': {
                    return `${word.unlink}: ${yield* nickname(action.aliasId).pipe(Effect.map(quote))}`;
                }
                case 'rename_person': {
                    return `${word.rename}: ${yield* nameOfPerson(action.personId).pipe(Effect.map(quote))} → ${quoted(locale, action.displayName)}`;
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
                    const alias = isDefined(action.alias) ? [`${word.alias} ${quoted(locale, action.alias)}`] : [];
                    const details = [action.name, action.shortName, action.station, action.address, action.district, action.indoor].filter(
                        part => isDefined(part)
                    );

                    return `${word.venueChange}: ${venueName} → ${[...details, ...alias, ...active].join(', ')}`;
                }
                default: {
                    return action satisfies never;
                }
            }
        });

        return { describe, displayOfVenue };
    })
}) {
    static readonly layer = Layer.effect(ActionSummaryService, ActionSummaryService.make);
}
