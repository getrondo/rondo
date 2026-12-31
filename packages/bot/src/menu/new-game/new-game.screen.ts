import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';
import { ActionSummaryService, PollTemplateService, type PollTextInterface, refusedAsNone, minimumOf, SessionService } from '@rondo/core';
import { escapeHtml } from '@rondo/telegram';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { dayLabel } from '../../utils/day-label.util';
import { failureText } from '../failure-text';
import { isMenuKey, menuText, type MenuKey } from '../menu-text';

import { audienceOfDraft, destinationTitles, isSelfAudience, quotedTitles } from './audience';
import { draftMinimum } from './new-game.flow';
import { isLateToday, otherGameLabel, venueLabel } from './new-game.keyboard';

import type { MenuUser } from '../screen.interface';
import type { NewGameData } from './draft';
import type { ActionSchema, DraftSchema } from '@rondo/contracts';

const prompts: Partial<Record<(typeof DraftSchema.cases.new.Type)['view'], MenuKey>> = {
    day: 'pickDay',
    place: 'pickPlace',
    venues: 'allPlaces',
    venue_name: 'newPlaceName',
    time: 'pickTime',
    size: 'pickSize',
    note: 'pickNote',
    dest: 'whereAsk'
};

export const actionOf = (draft: typeof DraftSchema.cases.new.Type, announce: boolean, data: NewGameData): typeof ActionSchema.Type => {
    const [first] = draft.targets;
    const chatId = first?.id ?? audienceOfDraft(draft, data)[0] ?? data.selfChatId;
    const target = chatId === data.selfChatId ? { chatId } : { chatId, topicId: first?.topicId ?? null };

    return isDefined(draft.sessionId)
        ? { _tag: 'announce_session', sessionId: draft.sessionId, ...target }
        : {
              _tag: 'create_session',
              localDate: draft.localDate ?? '',
              localTime: draft.localTime ?? '',
              venueId: draft.venueId,
              capacityMin: draftMinimum(draft, data),
              capacityMax: draft.places,
              fieldsPlanned: draft.fields,
              title: null,
              note: draft.note,
              announce,
              ...(announce ? target : {})
          };
};

const pollOf = Effect.fn('Bot.pollOf')(function* (user: MenuUser, draft: typeof DraftSchema.cases.new.Type) {
    const actionSummaryService = yield* ActionSummaryService;

    const pollTemplateService = yield* PollTemplateService;
    const sessionService = yield* SessionService;

    if (isDefined(draft.sessionId)) {
        const target = yield* sessionService.require(user.communityId, draft.sessionId);

        return yield* pollTemplateService.format(user.communityId, target, null);
    }

    const display = yield* actionSummaryService.displayOfVenue(draft.venueId, user.communityId);
    const game = {
        localDate: draft.localDate ?? '',
        localTime: draft.localTime ?? '',
        fieldsPlanned: draft.fields,
        capacityMax: draft.places
    };

    return yield* pollTemplateService.format(user.communityId, { ...game, ...display }, draft.note);
});

export const pollHtml = (poll: PollTextInterface): string => {
    const answers = poll.answers.map(answer => `▫️ ${escapeHtml(answer)}`).join('\n');

    return `<blockquote>${[escapeHtml(poll.question), ...(isDefined(poll.description) ? [poll.description] : []), answers].join('\n\n')}</blockquote>`;
};

export const withSummary = Effect.fn('Bot.withSummary')(function* (
    user: MenuUser,
    draft: typeof DraftSchema.cases.new.Type,
    data: NewGameData
) {
    const actionSummaryService = yield* ActionSummaryService;

    if (draft.view !== 'main') {
        return draft;
    }

    return yield* actionSummaryService.describe(actionOf(draft, true, data), user.locale, user.communityId).pipe(
        Effect.map(summary => ({ ...draft, summary })),
        Effect.catchTag('ActionFailedError', error =>
            Effect.succeed({
                ...draft,
                summary: null,
                notice: failureText(user.locale, error.failure).text
            })
        )
    );
});

const noticeText = (user: MenuUser, notice: string | null): string[] =>
    isNotEmptyString(notice) ? [isMenuKey(notice) ? menuText(user.locale, notice) : notice] : [];

const selection = (user: MenuUser, draft: typeof DraftSchema.cases.new.Type, data: NewGameData): string =>
    [
        ...(isDefined(draft.localDate) ? [dayLabel(user.locale, draft.localDate)] : []),
        ...(isDefined(draft.localTime) ? [draft.localTime] : []),
        ...(isDefined(draft.venueId) ? [venueLabel(data, draft.venueId)] : []),
        ...(draft.sized ? [`👥 ${draft.places ?? '♾'}`] : [])
    ].join(' · ');

const destinationLine = (user: MenuUser, draft: typeof DraftSchema.cases.new.Type, data: NewGameData, minimum: number): string =>
    isSelfAudience(draft, data)
        ? menuText(user.locale, 'selfLine')
        : `${menuText(user.locale, 'destLine', { where: escapeHtml(quotedTitles(destinationTitles(draft, data), user.locale)) })}\n${menuText(user.locale, 'closesAfter')}\n${menuText(user.locale, 'listUnderPoll', { count: String(minimum) })}`;

const otherGameLine = (user: MenuUser, draft: typeof DraftSchema.cases.new.Type, data: NewGameData): string[] => {
    const other = otherGameLabel(data, draft, user.locale);

    return isDefined(other) && other.cut ? [menuText(user.locale, 'otherGameLine', { what: escapeHtml(other.full) })] : [];
};

const lastLines = (user: MenuUser, draft: typeof DraftSchema.cases.new.Type): string[] => {
    const lines = [...noticeText(user, draft.notice), ...(isDefined(draft.warning) ? [draft.warning] : [])];

    return isNotEmptyArray(lines) ? lines : [`<i>${menuText(user.locale, 'nothingSent')}</i>`];
};

const mainText = Effect.fn('Bot.newGameMainText')(function* (user: MenuUser, draft: typeof DraftSchema.cases.new.Type, data: NewGameData) {
    const sessionService = yield* SessionService;

    const poll = yield* pollOf(user, draft).pipe(refusedAsNone);
    const minimum = isDefined(draft.sessionId)
        ? yield* sessionService
              .require(user.communityId, draft.sessionId)
              .pipe(Effect.map(game => minimumOf(game.capacityMin, game.capacityMax, game.fieldsPlanned)))
        : draftMinimum(draft, data);
    const duplicate = data.planned.some(game => game.localDate === draft.localDate && game.sessionId !== draft.sessionId);

    return [
        menuText(user.locale, isDefined(draft.sessionId) ? 'ngAnnounce' : 'ngTitle'),
        ...Option.match(poll, { onNone: () => [], onSome: value => [pollHtml(value)] }),
        destinationLine(user, draft, data, minimum),
        ...(duplicate && isDefined(draft.localDate)
            ? [menuText(user.locale, 'duplicate', { label: dayLabel(user.locale, draft.localDate) })]
            : []),
        ...otherGameLine(user, draft, data),
        ...(data.typingHint && !isDefined(draft.sessionId) ? [menuText(user.locale, 'typingHint')] : []),
        ...lastLines(user, draft)
    ].join('\n');
});

export const newGameText = Effect.fn('Bot.newGameText')(function* (
    user: MenuUser,
    draft: typeof DraftSchema.cases.new.Type,
    data: NewGameData
) {
    if (draft.view === 'main') {
        return yield* mainText(user, draft, data);
    }

    const prompt = prompts[draft.view];
    const venueName = data.venues.find(entry => entry.id === draft.venueId)?.name ?? '';
    const ask = isDefined(prompt) ? menuText(user.locale, prompt) : menuText(user.locale, 'pin', { name: escapeHtml(venueName) });
    const chosen = selection(user, draft, data);
    const title = isNotEmptyString(chosen)
        ? `${menuText(user.locale, 'newGame')}: ${escapeHtml(chosen)}`
        : menuText(user.locale, 'newGame');
    const notice = noticeText(user, draft.notice);
    const heading = draft.notice === 'tooLittle' ? [] : [title];

    return [...heading, ...(isNotEmptyArray(notice) ? notice : [isLateToday(draft, data) ? menuText(user.locale, 'lateToday') : ask])].join(
        '\n'
    );
});
