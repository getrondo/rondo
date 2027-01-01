import { isDefined, isEmptyString } from '@rnw-community/shared';
import { escapeHtml } from '@rondo/telegram';

import { cancelReasonText } from '../../@generic/util/cancel-reason-text.util.ts';
import { formatSessionLabel } from '../../@generic/util/format-session-label.util.ts';
import { text } from '../../@generic/util/text.util.ts';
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
    | { readonly target: SessionViewInterface; readonly reason: CancelReasonEnum }
);

export const sessionNoticeHtml = (input: SessionNotice, mentions: string): string => {
    if ('target' in input) {
        return [
            `<b>${text(input.locale, 'cancelled')}: ${escapeHtml(formatSessionLabel(input.locale, input.target))}</b>`,
            `${text(input.locale, 'reason')}: ${escapeHtml(cancelReasonText(input.locale, input.reason))}`,
            ...(isEmptyString(mentions) ? [] : [mentions])
        ].join('\n');
    }

    const { before, after, locale } = input;
    const game = [dayOf(locale, before), ...(isDefined(before.venueName) ? [before.venueName] : [])].join(' · ');
    const address = addressHtml(placeOf(after));

    return [
        `<b>${text(locale, 'changed')}</b>`,
        `<b>${escapeHtml(game)}</b>`,
        ...changeLine(locale, { icon: '🕐', word: 'timeWord' }, [before.localTime, after.localTime]),
        ...changeLine(locale, { icon: '📅', word: 'dayWord' }, [dayOf(locale, before), dayOf(locale, after)]),
        ...changeLine(locale, { icon: '📍', word: 'placeWord' }, [before.venueName ?? '—', after.venueName ?? '—']),
        ...changeLine(locale, { icon: '🏁', word: 'playFrom' }, [
            String(minimumOf(before.capacityMin, before.capacityMax, before.fieldsPlanned)),
            String(minimumOf(after.capacityMin, after.capacityMax, after.fieldsPlanned))
        ]),
        ...changeLine(locale, { icon: '👥', word: 'placesWord' }, [String(before.capacityMax ?? '♾'), String(after.capacityMax ?? '♾')]),
        ...(isEmptyString(address) ? [] : [address]),
        ...(isEmptyString(mentions) ? [] : [mentions])
    ].join('\n');
};
