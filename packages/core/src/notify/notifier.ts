import { isDefined, isEmptyString, isNotEmptyArray } from '@rnw-community/shared';
import { DbService, person, signup } from '@rondo/db';
import { escapeHtml, mentionHtml } from '@rondo/telegram';
import { and, eq, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { cancelReasonText } from '../@generic/util/cancel-reason-text.util.ts';
import { formatSessionLabel } from '../@generic/util/format-session-label.util.ts';
import { text } from '../@generic/util/text.util.ts';
import { ChatService } from '../chat/service/chat.service.ts';
import { primaryAccount } from '../person/util/primary-account.util.ts';
import { minimumOf } from '../session/util/minimum-of.util.ts';
import { addressHtml } from '../signup/util/address-html.util.ts';
import { placeOf } from '../signup/util/place-of.util.ts';

import type { GroupTargetInterface } from '../@generic/interface/group-target.interface.ts';
import type { MessageKeyType } from '../@generic/type/message-key.type.ts';
import type { ApprovalType } from '../chat/type/approval.type.ts';
import type { SessionViewInterface } from '../session/interface/session-view.interface.ts';
import type { PromotedPlayerInterface } from '../signup/interface/promoted-player.interface.ts';
import type { LocaleEnum } from '@rondo/contracts';

const mentionsOf = Effect.fn('Core.mentionsOf')(function* (sessionId: string) {
    const db = yield* DbService;
    const account = primaryAccount(db, sessionId);
    const rows = yield* db
        .select({ tgUserId: account.tgUserId, name: person.displayName })
        .from(signup)
        .innerJoin(person, eq(person.id, signup.personId))
        .innerJoin(account, eq(account.personId, signup.personId))
        .where(and(eq(signup.sessionId, sessionId), inArray(signup.status, ['in', 'waitlisted'])));

    return rows.map(row => mentionHtml(row.tgUserId, row.name)).join(', ');
});

export const postHtml = Effect.fn('Core.postHtml')(function* (
    target: GroupTargetInterface,
    html: string,
    { locale, approval }: { readonly locale: `${LocaleEnum}`; readonly approval: ApprovalType }
) {
    const chatService = yield* ChatService;
    return yield* chatService.write({
        target,
        approval,
        content: {
            _tag: 'text',
            html: target.chatId > 0n ? `${html}\n\n${text(locale, 'forwardHint')}` : html,
            hasLinkPreview: true
        }
    });
});

const dayOf = (locale: `${LocaleEnum}`, game: SessionViewInterface): string =>
    formatSessionLabel(locale, { localDate: game.localDate, localTime: '' }).trim();

const changeLine = (locale: `${LocaleEnum}`, icon: string, word: MessageKeyType, [before, after]: readonly [string, string]): string[] =>
    before === after ? [] : [`${icon} ${text(locale, word)}: ${escapeHtml(before)} → ${escapeHtml(after)}`];

export const sessionChangedHtml = Effect.fn('Core.sessionChangedHtml')(function* (input: {
    readonly before: SessionViewInterface;
    readonly after: SessionViewInterface;
    readonly locale: `${LocaleEnum}`;
}) {
    const { before, after, locale } = input;
    const mentions = yield* mentionsOf(after.id);
    const game = [dayOf(locale, before), ...(isDefined(before.venueName) ? [before.venueName] : [])].join(' · ');
    const address = addressHtml(placeOf(after));

    return [
        `<b>${text(locale, 'changed')}</b>`,
        `<b>${escapeHtml(game)}</b>`,
        ...changeLine(locale, '🕐', 'timeWord', [before.localTime, after.localTime]),
        ...changeLine(locale, '📅', 'dayWord', [dayOf(locale, before), dayOf(locale, after)]),
        ...changeLine(locale, '📍', 'placeWord', [before.venueName ?? '—', after.venueName ?? '—']),
        ...changeLine(locale, '🏁', 'playFrom', [
            String(minimumOf(before.capacityMin, before.capacityMax, before.fieldsPlanned)),
            String(minimumOf(after.capacityMin, after.capacityMax, after.fieldsPlanned))
        ]),
        ...changeLine(locale, '👥', 'placesWord', [String(before.capacityMax ?? '♾'), String(after.capacityMax ?? '♾')]),
        ...(isEmptyString(address) ? [] : [address]),
        ...(isEmptyString(mentions) ? [] : [mentions])
    ].join('\n');
});

export const sessionCancelledHtml = Effect.fn('Core.sessionCancelledHtml')(function* (input: {
    readonly target: SessionViewInterface;
    readonly reason: string;
    readonly locale: `${LocaleEnum}`;
}) {
    const mentions = yield* mentionsOf(input.target.id);

    return [
        `<b>${text(input.locale, 'cancelled')}: ${escapeHtml(formatSessionLabel(input.locale, input.target))}</b>`,
        `${text(input.locale, 'reason')}: ${escapeHtml(cancelReasonText(input.locale, input.reason))}`,
        ...(isEmptyString(mentions) ? [] : [mentions])
    ].join('\n');
});

export const notifyPromoted = Effect.fn('Core.notifyPromoted')(function* (input: {
    readonly target: SessionViewInterface;
    readonly promoted: readonly PromotedPlayerInterface[];
    readonly group: GroupTargetInterface;
    readonly locale: `${LocaleEnum}`;
}) {
    if (!isNotEmptyArray(input.promoted)) {
        return;
    }

    const names = input.promoted
        .map(player => (isDefined(player.tgUserId) ? mentionHtml(player.tgUserId, player.displayName) : escapeHtml(player.displayName)))
        .join(', ');

    yield* postHtml(
        input.group,
        `🎉 ${names}, ${text(input.locale, 'promoted')} ${escapeHtml(formatSessionLabel(input.locale, input.target))}`,
        { locale: input.locale, approval: { _tag: 'mention' } }
    );
});
