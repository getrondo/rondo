import { isDefined, isEmptyString, isNotEmptyArray } from '@rnw-community/shared';
import { person } from '@rondo/db/schema/identity.schema';
import { signup } from '@rondo/db/schema/scheduling.schema';
import { Db } from '@rondo/db/service/db.service';
import { escapeHtml, mentionHtml } from '@rondo/telegram/format/html';
import { and, eq, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';

import { cancelReasonText, formatSessionLabel, text, type MessageKey } from '../i18n/messages';
import { primaryAccount } from '../identity/primary-account';
import { minimumOf, type SessionView } from '../sessions/session.model';
import { addressHtml, placeOf } from '../signups/place-block';
import { writeToChat, type Approval } from '../telegram/write-to-chat';

import type { GroupTarget } from '../interface/group-target.interface';
import type { PromotedPlayer } from '../signups/signup.service';
import type { LocaleEnum } from '@rondo/contracts';

const mentionsOf = Effect.fn('Core.mentionsOf')(function* (sessionId: string) {
    const db = yield* Db;
    const account = primaryAccount(db, sessionId);
    const rows = yield* db
        .select({ tgUserId: account.tgUserId, name: person.displayName })
        .from(signup)
        .innerJoin(person, eq(person.id, signup.personId))
        .innerJoin(account, eq(account.personId, signup.personId))
        .where(and(eq(signup.sessionId, sessionId), inArray(signup.status, ['in', 'waitlisted'])));

    return rows.map(row => mentionHtml(row.tgUserId, row.name)).join(', ');
});

export const postHtml = (
    target: GroupTarget,
    html: string,
    { locale, approval }: { readonly locale: `${LocaleEnum}`; readonly approval: Approval }
) =>
    writeToChat({
        target,
        approval,
        content: {
            _tag: 'text',
            html: target.chatId > 0n ? `${html}\n\n${text(locale, 'forwardHint')}` : html,
            hasLinkPreview: true
        }
    });

const dayOf = (locale: `${LocaleEnum}`, game: SessionView): string =>
    formatSessionLabel(locale, { localDate: game.localDate, localTime: '' }).trim();

const changeLine = (locale: `${LocaleEnum}`, icon: string, word: MessageKey, [before, after]: readonly [string, string]): string[] =>
    before === after ? [] : [`${icon} ${text(locale, word)}: ${escapeHtml(before)} → ${escapeHtml(after)}`];

export const sessionChangedHtml = Effect.fn('Core.sessionChangedHtml')(function* (input: {
    readonly before: SessionView;
    readonly after: SessionView;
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
    readonly target: SessionView;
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
    readonly target: SessionView;
    readonly promoted: readonly PromotedPlayer[];
    readonly group: GroupTarget;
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
