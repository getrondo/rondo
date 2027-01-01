import { isDefined, isEmptyString, isNotEmptyString } from '@rnw-community/shared';
import { escapeHtml, mentionHtml } from '@rondo/telegram';

import { cancelReasonText } from '../../@generic/util/cancel-reason-text.util.ts';
import { fitHtml } from '../../@generic/util/fit-html.util.ts';
import { fitNames } from '../../@generic/util/fit-names.util.ts';
import { formatSessionLabel } from '../../@generic/util/format-session-label.util.ts';
import { plainText } from '../../@generic/util/plain-text.util.ts';
import { text } from '../../@generic/util/text.util.ts';
import { minimumLine } from '../../session/util/minimum-line.util.ts';
import { minimumOf } from '../../session/util/minimum-of.util.ts';
import { addressHtml } from '../../signup/util/address-html.util.ts';
import { placeOf } from '../../signup/util/place-of.util.ts';

import type { MessageKeyType } from '../../@generic/type/message-key.type.ts';
import type { SessionViewInterface } from '../../session/interface/session-view.interface.ts';
import type { LocaleEnum, CancelReasonEnum } from '@rondo/contracts';

const dayOf = (locale: LocaleEnum, game: SessionViewInterface): string =>
    formatSessionLabel(locale, { localDate: game.localDate, localTime: '' }).trim();

const changeLine = (
    locale: LocaleEnum,
    { icon, word }: { readonly icon: string; readonly word: MessageKeyType },
    [before, after]: readonly [string, string]
): string[] => (before === after ? [] : [`${icon} ${text(locale, word)}: ${escapeHtml(before)} → ${escapeHtml(after)}`]);

type SessionNotice = {
    readonly locale: LocaleEnum;
} & (
    | { readonly before: SessionViewInterface; readonly after: SessionViewInterface }
    | { readonly target: SessionViewInterface; readonly minimum: true }
    | { readonly target: SessionViewInterface; readonly reason: CancelReasonEnum }
);

const noticeBody = (input: SessionNotice, signed: number): string => {
    if ('minimum' in input) {
        const { target, locale } = input;
        const missing = minimumOf(target.capacityMin, target.capacityMax, target.fieldsPlanned) - signed;
        const needed = missing > 0 ? ` · ${text(locale, 'missingPlayers').replace('{count}', String(missing))}` : '';
        return `<b>${escapeHtml(formatSessionLabel(locale, target))}</b>\n${minimumLine(locale, target)}${needed}`;
    }
    if ('target' in input) {
        return [
            `<b>${text(input.locale, 'cancelled')}: ${escapeHtml(formatSessionLabel(input.locale, input.target))}</b>`,
            `${text(input.locale, 'reason')}: ${escapeHtml(cancelReasonText(input.locale, input.reason))}`
        ].join('\n');
    }

    const { before, after, locale } = input;
    const moved = before.venueName !== after.venueName;
    const game = moved
        ? formatSessionLabel(locale, { localDate: before.localDate, localTime: before.localTime })
        : [dayOf(locale, before), ...(isDefined(before.venueName) ? [before.venueName] : [])].join(' · ');
    const address = addressHtml(placeOf(after));

    return [
        `<b>${text(locale, 'changed')}</b>`,
        `<b>${escapeHtml(game)}</b>`,
        ...changeLine(locale, { icon: '🕐', word: 'timeWord' }, [before.localTime, after.localTime]),
        ...changeLine(locale, { icon: '📅', word: 'dayWord' }, [dayOf(locale, before), dayOf(locale, after)]),
        ...(moved
            ? [`📍 ${text(locale, 'placeWord')}: ${escapeHtml(before.venueName ?? '—')} → <b>${escapeHtml(after.venueName ?? '—')}</b>`]
            : []),
        ...changeLine(locale, { icon: '🏁', word: 'minimumWord' }, [
            String(minimumOf(before.capacityMin, before.capacityMax, before.fieldsPlanned)),
            String(minimumOf(after.capacityMin, after.capacityMax, after.fieldsPlanned))
        ]),
        ...changeLine(locale, { icon: '👥', word: 'placesWord' }, [String(before.capacityMax ?? '♾'), String(after.capacityMax ?? '♾')]),
        ...(isEmptyString(address) ? [] : [address])
    ].join('\n');
};

export const sessionNoticeHtml = (
    input: SessionNotice | { readonly locale: LocaleEnum; readonly promotion: SessionViewInterface; readonly expanded: boolean },
    rows: readonly { readonly tgUserId: bigint | null; readonly displayName: string }[],
    signed = 0
): string => {
    const { locale } = input;
    const names = (limit: number) =>
        fitNames(rows, limit, row =>
            isDefined(row.tgUserId) ? mentionHtml(row.tgUserId, row.displayName) : escapeHtml(row.displayName)
        ).join(', ');
    if ('promotion' in input) {
        const reason = input.expanded ? 'added' : 'promoted';
        const key = rows.length === 1 ? reason : (`${reason}Many` as const);
        const game = fitHtml(escapeHtml(formatSessionLabel(locale, input.promotion)), 500);
        return `🎉 ${names(3000)}, ${text(locale, key)} ${game}`;
    }
    // Leave room for the audience and closure notes on the approval screen
    const body = fitHtml(noticeBody(input, signed), 3000);
    const prefix = 'minimum' in input ? `${text(locale, 'signedUp')}: ` : '';
    const mentions = names(3200 - plainText(body).length - prefix.length);
    return isNotEmptyString(mentions) ? `${body}\n${prefix}${mentions}` : body;
};
